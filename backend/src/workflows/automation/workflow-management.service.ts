import { ForbiddenException, Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { SupabaseService } from '../../supabase/supabase.service';
import { VisService } from '../../vis/integrations/vis.service';
import { parseNodeConfig } from '../engine/port/utils';
import { compileFilter, validateWorkflowFilter } from './workflow-filters';
import { filterNeedsContext, loadFilterIdentity } from './filter-identity';
import { describeSchedule, hasWorkflowSchedule, nextScheduleRun, validateSchedule, withoutWorkflowSchedule, WorkflowSchedule } from './workflow-schedule';
import { fetchAllRows } from './workflow-sql';
import { integrationAllowed, isProjectAdmin, canManageWorkflow, setWorkflowIntegrationService } from './trigger-action';
import { findScheduledStartNodes, runScheduledWorkflow, syncWorkflowSchedules } from './workflow-scheduler';
import {
  addJobHistory, check, chooseStart, getStartNodes, getWorkflow,
  isUuid, loadRecord, queueWorkflow, workflowFormId,
} from './workflow-runtime';

@Injectable()
export class WorkflowManagementService implements OnModuleInit {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private get db(): any { return this.supabaseService.getServiceClient(); }

  onModuleInit() {
    this.integrations();
  }

  private integrations(): any {
    try {
      const service = this.moduleRef.get(VisService, { strict: false });
      setWorkflowIntegrationService(service);
      return service;
    } catch {
      return null;
    }
  }

  private async projectAccess(userId: string, projectId: string) {
    if (!isUuid(userId) || !isUuid(projectId)) throw new ForbiddenException('Project access denied');
    const project = check(await this.db.from('projects').select('id, organization_id, created_by').eq('id', projectId).maybeSingle());
    const profile = check(await this.db.from('user_profiles').select('organization_id, role').eq('id', userId).maybeSingle());
    if (!project || !profile || profile.organization_id !== project.organization_id) {
      throw new ForbiddenException('Project access denied');
    }
    const admin = await isProjectAdmin(this.db, userId, projectId);
    if (!admin) {
      const member = check(await this.db.from('project_users').select('id').eq('project_id', projectId).eq('user_id', userId).maybeSingle());
      if (!member) throw new ForbiddenException('Project access denied');
    }
    return { project, admin };
  }

  private async workflowAccess(userId: string, workflowId: string, manage = true) {
    const workflow = await getWorkflow(this.db, workflowId);
    const access = await this.projectAccess(userId, workflow.project_id);
    if (manage && !(await canManageWorkflow(this.db, userId, workflow))) {
      throw new ForbiddenException('You do not have permission to manage this workflow');
    }
    return { workflow, ...access };
  }

  async handle(userId: string, body: any): Promise<any> {
    switch (body?.operation) {
      case 'catalog': return this.catalog(userId, body);
      case 'overview': return this.overview(userId, body);
      case 'records': return this.records(userId, body);
      case 'restart': return this.restart(userId, body);
      case 'detail': return this.detail(userId, body);
      case 'control': return this.control(userId, body);
      case 'history': return this.history(userId, body);
      case 'schedule': return this.schedule(userId, body);
      default: throw new Error('Unknown workflow operation');
    }
  }

  private async catalog(userId: string, body: any) {
    const workflow = body.workflowId ? (await this.workflowAccess(userId, body.workflowId, false)).workflow : null;
    const projectId = workflow?.project_id || body.projectId;
    const { project, admin } = await this.projectAccess(userId, projectId);
    const [workflows, feeds, forms, saved] = await Promise.all([
      fetchAllRows(() => this.db.from('workflows').select('id, name, status, form_id, project_id, created_by, organization_id').eq('project_id', projectId).order('name').order('id')),
      fetchAllRows(() => this.db.from('data_feeds').select('id, name, is_active').eq('project_id', projectId).order('name').order('id')),
      fetchAllRows(() => this.db.from('forms').select('id, name').eq('project_id', projectId).order('name').order('id')),
      admin ? this.db.from('saved_queries').select('id, name, query').eq('user_id', userId).order('name') : Promise.resolve({ data: [], error: null }),
    ]);

    const starts: any[] = [];
    for (let i = 0; i < workflows.length; i += 100) {
      const ids = workflows.slice(i, i + 100).map((w: any) => w.id);
      starts.push(...(check(await this.db.from('workflow_nodes').select('id, workflow_id, config').eq('node_type', 'start').in('workflow_id', ids)) || []));
    }
    const vis = this.integrations();
    const integrations: any[] = [];
    if (vis) {
      for (const integration of vis.listIntegrations()) {
        const raw = vis.store?.get?.('integrations', integration.id);
        if (await integrationAllowed(this.db, { ...raw, ...integration }, { project_id: projectId, organization_id: project.organization_id })) {
          integrations.push({ id: integration.id, name: integration.name, status: integration.status });
        }
      }
    }
    return {
      success: true,
      projectId,
      admin,
      workflows: workflows.map((w: any) => {
        const start = starts.find(s => s.workflow_id === w.id);
        return { id: w.id, name: w.name, status: w.status, formId: workflowFormId(w, start) };
      }),
      dataFeeds: feeds,
      forms,
      integrations,
      savedQueries: check(saved) || [],
    };
  }

  private async enrich(items: any[], key = 'submission_id') {
    const ids = [...new Set(items.map(i => i[key]).filter(isUuid))];
    const records = new Map<string, any>();
    for (let i = 0; i < ids.length; i += 100) {
      const rows = check(await this.db.from('form_submissions').select('id, submission_ref_id, form_id').in('id', ids.slice(i, i + 100))) || [];
      rows.forEach((r: any) => records.set(r.id, r));
    }
    return records;
  }

  private async overview(userId: string, body: any) {
    const { admin } = await this.projectAccess(userId, body.projectId);
    const page = Math.max(0, Number(body.page) || 0);
    const size = 50;
    let query = this.db.from('workflow_queue')
      .select('*, workflows:workflow_id(name)', { count: 'exact' })
      .eq('project_id', body.projectId);
    if (body.workflowId) query = query.eq('workflow_id', body.workflowId);
    if (body.status && body.status !== 'all') query = query.eq('status', body.status);
    if (body.source && body.source !== 'all') query = query.eq('trigger_source', body.source);
    if (body.search?.trim()) {
      const search = String(body.search).trim().replace(/[%_]/g, '');
      const forms = await fetchAllRows(() => this.db.from('forms').select('id').eq('project_id', body.projectId).order('id'));
      let recordIds: string[] = [];
      if (forms.length) {
        const rows = check(await this.db.from('form_submissions').select('id')
          .in('form_id', forms.map((f: any) => f.id))
          .ilike('submission_ref_id', `%${search}%`).limit(200)) || [];
        recordIds = rows.map((r: any) => r.id);
      }
      if (isUuid(search)) recordIds.push(search);
      if (!recordIds.length) {
        return { success: true, items: [], total: 0, ...(await this.overviewExtras(userId, body.projectId, admin)) };
      }
      query = query.in('submission_id', recordIds);
    }
    const result = await query.order('created_at', { ascending: false }).order('id').range(page * size, page * size + size - 1);
    const items = check(result) || [];
    const records = await this.enrich(items);
    const executionIds = items.map((i: any) => i.execution_id).filter(isUuid);
    const executions = executionIds.length
      ? check(await this.db.from('workflow_executions').select('id, status, error_message, current_node_id').in('id', executionIds)) || []
      : [];
    const exMap = new Map(executions.map((e: any) => [e.id, e]));
    return {
      success: true,
      total: result.count || 0,
      items: items.map((i: any) => ({
        ...i,
        record: records.get(i.submission_id) || null,
        execution: exMap.get(i.execution_id) || null,
      })),
      ...(await this.overviewExtras(userId, body.projectId, admin)),
    };
  }

  private async overviewExtras(userId: string, projectId: string, admin: boolean) {
    const workflows = await fetchAllRows(() => this.db.from('workflows')
      .select('id, name, status, form_id, project_id, created_by, organization_id')
      .eq('project_id', projectId).order('name').order('id'));
    const counts: Record<string, number> = {};
    await Promise.all(['pending', 'processing', 'completed', 'failed', 'cancelled'].map(async status => {
      const { count, error } = await this.db.from('workflow_queue').select('id', { count: 'exact', head: true })
        .eq('project_id', projectId).eq('status', status);
      if (error) throw new Error(error.message);
      counts[status] = count || 0;
    }));
    const schedules: any[] = [];
    const nodes: any[] = [];
    for (let i = 0; i < workflows.length; i += 100) {
      const ids = workflows.slice(i, i + 100).map((w: any) => w.id);
      schedules.push(...(check(await this.db.from('workflow_schedules').select('*').in('workflow_id', ids)) || []));
      nodes.push(...(await findScheduledStartNodes(this.db, ids)));
    }
    return {
      counts,
      admin,
      workflows: workflows.map((w: any) => ({ id: w.id, name: w.name, status: w.status, formId: w.form_id })),
      schedules: nodes.map(n => {
        const w = workflows.find((x: any) => x.id === n.workflow_id);
        const state = schedules.find(s => s.start_node_id === n.id);
        return {
          id: state?.id || null,
          workflow_id: n.workflow_id,
          workflow_name: w?.name,
          workflow_status: w?.status,
          start_node_id: n.id,
          schedule: parseNodeConfig(n.config).schedule,
          trigger_type: parseNodeConfig(n.config).triggerType || 'form_submission',
          next_run_at: state?.next_run_at || null,
          last_run_at: state?.last_run_at || null,
          last_status: state?.last_status || null,
          last_error: state?.last_error || null,
          paused: state?.paused || false,
        };
      }),
    };
  }

  private async matchingRecords(userId: string, body: any) {
    const { workflow } = await this.workflowAccess(userId, body.workflowId);
    const starts = await getStartNodes(this.db, workflow.id);
    const formId = body.formId || workflowFormId(workflow, starts[0]);
    if (!formId) throw new Error('This workflow has no form. Restart it without a record.');
    const form = check(await this.db.from('forms').select('id, name, project_id, created_by').eq('id', formId).maybeSingle());
    if (!form || form.project_id !== workflow.project_id) throw new Error('Form does not belong to this project');

    const fields = await fetchAllRows(() => this.db.from('form_fields')
      .select('id, label, field_type').eq('form_id', formId).order('field_order').order('id'));
    const records = await fetchAllRows(() => this.db.from('form_submissions')
      .select('id, form_id, submission_data, submitted_by, submitted_at, approval_status, submission_ref_id')
      .eq('form_id', formId).order('submitted_at', { ascending: false }).order('id'));

    const executions = await fetchAllRows(() => this.db.from('workflow_executions')
      .select('id, form_submission_id, trigger_submission_id, status, started_at')
      .eq('workflow_id', workflow.id).order('started_at', { ascending: false }).order('id'), 100000);
    const latest = new Map<string, any>();
    for (const e of executions) {
      const id = e.form_submission_id || e.trigger_submission_id;
      if (id && !latest.has(id)) latest.set(id, e);
    }
    const identity = filterNeedsContext(body.filter)
      ? await loadFilterIdentity(this.db, body.filter, { workflowId: workflow.id }, userId)
      : {};
    const match = compileFilter(body.filter, identity);
    const search = String(body.search || '').trim().toLowerCase();
    const filtered = records.map(r => ({
      ...r,
      __job_status: latest.get(r.id)?.status || 'never_run',
      __execution_id: latest.get(r.id)?.id || null,
    })).filter(r => {
      if (!match(r)) return false;
      if (!search) return true;
      return String(r.submission_ref_id || '').toLowerCase().includes(search)
        || JSON.stringify(r.submission_data || {}).toLowerCase().includes(search);
    });
    return { workflow, starts, form, fields, filtered };
  }

  private async records(userId: string, body: any) {
    const { workflow } = await this.workflowAccess(userId, body.workflowId);
    const starts = await getStartNodes(this.db, workflow.id);
    const nodes = check(await this.db.from('workflow_nodes').select('id, label, node_type, position_x, position_y, config').eq('workflow_id', workflow.id)) || [];
    const connections = check(await this.db.from('workflow_connections').select('source_node_id, target_node_id, condition_type, source_handle').eq('workflow_id', workflow.id)) || [];
    const formId = body.formId || workflowFormId(workflow, starts[0]);
    if (!formId) return { success: true, form: null, fields: [], records: [], total: 0, nodes: orderNodes(nodes, connections), connections };
    const data = await this.matchingRecords(userId, body);
    return {
      success: true,
      form: data.form,
      fields: data.fields,
      total: data.filtered.length,
      records: data.filtered.slice(0, 1000),
      nodes: orderNodes(nodes, connections),
      connections,
    };
  }

  private async graph(workflowId: string) {
    const [nodes, connections] = await Promise.all([
      this.db.from('workflow_nodes').select('*').eq('workflow_id', workflowId),
      this.db.from('workflow_connections').select('*').eq('workflow_id', workflowId),
    ]);
    return { nodes: check(nodes) || [], connections: check(connections) || [] };
  }

  private validateSkips(nodes: any[], skipNodeIds: any, skipBranches: any) {
    const skips: string[] = Array.isArray(skipNodeIds) ? [...new Set<string>(skipNodeIds)] : [];
    const branches: Record<string, string> = {};
    for (const id of skips) {
      const node = nodes.find(n => n.id === id);
      if (!node) throw new Error('A skipped node no longer exists in this workflow');
      if (node.node_type === 'start' || node.node_type === 'end') throw new Error('Start and End nodes cannot be skipped');
      if (node.node_type === 'condition') {
        const branch = skipBranches?.[id];
        if (branch !== 'true' && branch !== 'false') throw new Error(`Choose the branch to follow when skipping "${node.label}"`);
        branches[id] = branch;
      }
    }
    return { skipNodeIds: skips, skipBranches: branches };
  }

  private async restart(userId: string, body: any) {
    const { workflow } = await this.workflowAccess(userId, body.workflowId);
    if (workflow.status !== 'active') throw new Error(`Workflow is ${workflow.status}. Activate it before restarting.`);
    const starts = await getStartNodes(this.db, workflow.id);
    if (!starts.length) throw new Error('Workflow has no Start Node');
    const graph = await this.graph(workflow.id);
    const skips = this.validateSkips(graph.nodes, body.skipNodeIds, body.skipBranches);
    let selectedNode: any = null;
    if (body.nodeId) {
      selectedNode = graph.nodes.find((n: any) => n.id === body.nodeId);
      if (!selectedNode) throw new Error('Selected node does not belong to this workflow');
    }

    let targets: any[] = [];
    if (body.withoutRecord) {
      if (workflowFormId(workflow, starts[0])) throw new Error('Select at least one record for this workflow');
      targets = [null];
    } else {
      const data = await this.matchingRecords(userId, body);
      if (body.allMatching) {
        targets = data.filtered.map(record => ({ record, form: data.form }));
      } else {
        const ids = new Set<string>(Array.isArray(body.recordIds) ? body.recordIds : []);
        if (!ids.size) throw new Error('Select at least one record');
        targets = data.filtered.filter(r => ids.has(r.id)).map(record => ({ record, form: data.form }));
        if (targets.length !== ids.size) throw new Error('Some selected records no longer match the filters. Refresh the preview and try again.');
      }
    }
    if (!targets.length) throw new Error('No records match the selected filters');
    if (targets.length > 1000) throw new Error('Restart at most 1000 records at a time');

    const batchId = randomUUID();
    const queued: any[] = [];
    const skipped: any[] = [];
    const errors: any[] = [];
    const prepared = targets.map(t => ({ t, start: chooseStart(workflow, starts, t?.record) }));

    for (const { t, start } of prepared) {
      try {
        if (t?.record) {
          const active = check(await this.db.from('workflow_queue').select('id')
            .eq('workflow_id', workflow.id).eq('submission_id', t.record.id)
            .in('status', ['pending', 'processing']).limit(1)) || [];
          const running = check(await this.db.from('workflow_executions').select('id')
            .eq('workflow_id', workflow.id).eq('trigger_submission_id', t.record.id)
            .eq('status', 'running').limit(1)) || [];
          if (active.length || running.length) {
            skipped.push({ submissionId: t.record.id, reason: 'A job for this record is already pending or running' });
            continue;
          }
          await this.supersede(workflow, t.record.id, userId);
        }
        const queueId = await queueWorkflow(this.db, {
          workflow,
          start: selectedNode || start,
          record: t?.record,
          form: t?.form,
          source: 'restart',
          submitterId: userId,
          extra: {
            actorId: userId,
            workflowChain: [workflow.id],
            restartBatchId: batchId,
            originalExecutionId: t?.record?.__execution_id || null,
            ...skips,
          },
        });
        queued.push({ queueId, submissionId: t?.record?.id || null });
      } catch (e) {
        errors.push({ submissionId: t?.record?.id || null, error: e instanceof Error ? e.message : String(e) });
      }
    }
    await addJobHistory(this.db, workflow, 'manual_restart', {
      actorId: userId,
      status: errors.length ? 'failed' : 'completed',
      message: `Restart requested for ${targets.length} record(s): ${queued.length} queued, ${skipped.length} skipped, ${errors.length} failed`,
      batchId,
      nodeId: selectedNode?.id || null,
      filter: body.filter || null,
      skipNodeIds: skips.skipNodeIds,
      reason: body.reason || null,
    });
    return { success: errors.length === 0 || queued.length > 0, error: errors.length && !queued.length ? errors[0].error : undefined, queued, skipped, errors, batchId };
  }

  private async supersede(workflow: any, submissionId: string, userId: string) {
    const waiting = check(await this.db.from('workflow_executions').select('id')
      .eq('workflow_id', workflow.id).eq('trigger_submission_id', submissionId)
      .in('status', ['waiting', 'paused'])) || [];
    for (const e of waiting) {
      check(await this.db.from('workflow_executions').update({
        status: 'cancelled', completed_at: new Date().toISOString(),
        scheduled_resume_at: null, wait_node_id: null, wait_config: null,
        error_message: 'Superseded by a manual restart',
      }).eq('id', e.id).in('status', ['waiting', 'paused']));
    }
    // Stop automatic retries of earlier failed jobs for the same record.
    check(await this.db.from('workflow_queue').update({ next_retry_at: null })
      .eq('workflow_id', workflow.id).eq('submission_id', submissionId)
      .eq('status', 'failed').not('next_retry_at', 'is', null));
  }

  private async loadJob(userId: string, body: any, manage = false) {
    let queue: any = null;
    let execution: any = null;
    if (body.queueId) {
      if (!isUuid(body.queueId)) throw new Error('Invalid queue job');
      queue = check(await this.db.from('workflow_queue').select('*').eq('id', body.queueId).maybeSingle());
      if (!queue) throw new Error('Queue job not found');
      if (queue.execution_id) {
        execution = check(await this.db.from('workflow_executions').select('*').eq('id', queue.execution_id).maybeSingle());
      }
    } else if (body.executionId) {
      if (!isUuid(body.executionId)) throw new Error('Invalid execution');
      execution = check(await this.db.from('workflow_executions').select('*').eq('id', body.executionId).maybeSingle());
      if (!execution) throw new Error('Execution not found');
      queue = check(await this.db.from('workflow_queue').select('*').eq('execution_id', execution.id).limit(1).maybeSingle());
    } else {
      throw new Error('Select a workflow job');
    }
    const workflowId = queue?.workflow_id || execution?.workflow_id;
    const access = await this.workflowAccess(userId, workflowId, manage);
    return { queue, execution, ...access };
  }

  private async detail(userId: string, body: any) {
    const { queue, execution, workflow } = await this.loadJob(userId, body);
    const graph = await this.graph(workflow.id);
    const logs = execution ? await fetchAllRows(() => this.db.from('workflow_instance_logs')
      .select('id, node_id, node_type, node_label, status, started_at, completed_at, duration_ms, error_message, output_data, created_at')
      .eq('execution_id', execution.id).order('created_at').order('id')) : [];
    const submissionId = queue?.submission_id || execution?.form_submission_id || execution?.trigger_submission_id || null;
    let record = null;
    if (submissionId) {
      record = check(await this.db.from('form_submissions').select('id, submission_ref_id, form_id').eq('id', submissionId).maybeSingle());
    }

    const related: any[] = [];
    const trigger = parseNodeConfig(execution?.trigger_data || queue?.trigger_data);
    if (execution || queue) {
      const clauses: string[] = [];
      if (execution) {
        clauses.push(`execution_id.eq.${execution.id}`);
      }
      if (queue) clauses.push(`queue_id.eq.${queue.id}`);
      if (clauses.length) {
        related.push(...(check(await this.db.from('workflow_job_history').select('*')
          .eq('workflow_id', workflow.id).or(clauses.join(',')).order('id').limit(500)) || []));
      }
    }

    const children = execution ? check(await this.db.from('workflow_queue')
      .select('id, workflow_id, status, execution_id, submission_id, created_at, workflows:workflow_id(name)')
      .eq('project_id', workflow.project_id)
      .eq('trigger_data->>parentExecutionId', execution.id)
      .order('created_at').limit(200)) || [] : [];

    const relatedRuns: any[] = [];
    if (submissionId) {
      relatedRuns.push(...(check(await this.db.from('workflow_executions')
        .select('id, status, started_at, completed_at, error_message')
        .eq('workflow_id', workflow.id).eq('trigger_submission_id', submissionId)
        .order('started_at', { ascending: false }).limit(50)) || []));
    }

    return {
      success: true,
      queue,
      execution,
      workflow: { id: workflow.id, name: workflow.name, status: workflow.status },
      record,
      nodes: orderNodes(graph.nodes, graph.connections).map((n: any) => ({
        id: n.id, label: n.label, node_type: n.node_type,
        actionType: parseNodeConfig(n.config).actionType || null,
      })),
      connections: graph.connections.map((c: any) => ({
        source_node_id: c.source_node_id, target_node_id: c.target_node_id,
        condition_type: c.condition_type, source_handle: c.source_handle,
      })),
      logs,
      history: related,
      children,
      relatedRuns,
      currentNodeId: currentNode(execution, logs, trigger),
      canManage: await canManageWorkflow(this.db, userId, workflow),
    };
  }

  private async control(userId: string, body: any) {
    const { queue, execution, workflow } = await this.loadJob(userId, body, true);
    const action = body.action;
    if (queue?.status === 'processing' || execution?.status === 'running') {
      throw new Error('This job is currently running. Wait for it to finish or pause before changing it.');
    }

    if (action === 'cancel') {
      if (queue && !['pending', 'failed'].includes(queue.status) && !['waiting', 'paused'].includes(execution?.status)) {
        throw new Error('Only pending, waiting, or failed jobs can be cancelled');
      }
      if (!queue && !['waiting', 'paused', 'failed'].includes(execution?.status)) {
        throw new Error('This job cannot be cancelled');
      }
      if (queue) {
        const updated = check(await this.db.from('workflow_queue').update({
          status: 'cancelled', next_retry_at: null, completed_at: new Date().toISOString(),
        }).eq('id', queue.id).eq('status', queue.status).select('id').maybeSingle());
        if (!updated) throw new Error('The job changed. Refresh and try again.');
      }
      if (execution && ['waiting', 'paused', 'failed'].includes(execution.status)) {
        check(await this.db.from('workflow_executions').update({
          status: 'cancelled', completed_at: new Date().toISOString(),
          scheduled_resume_at: null, wait_node_id: null, wait_config: null,
        }).eq('id', execution.id));
      }
      await addJobHistory(this.db, workflow, 'cancelled_by_user', {
        queueId: queue?.id, executionId: execution?.id,
        submissionId: queue?.submission_id || execution?.form_submission_id,
        actorId: userId, status: 'cancelled', message: body.reason || 'Cancelled by user',
      });
      return { success: true };
    }

    if (action === 'retry') {
      if (!queue || !['failed', 'cancelled'].includes(queue.status)) throw new Error('Only failed or cancelled jobs can be retried');
      // Retry creates a new job below, preserving the previous attempt.
    } else if (!['move', 'skip', 'restart'].includes(action)) {
      throw new Error('Unknown job action');
    }

    if (workflow.status !== 'active') throw new Error(`Workflow is ${workflow.status}. Activate it before continuing.`);
    const graph = await this.graph(workflow.id);
    const starts = await getStartNodes(this.db, workflow.id);
    const submissionId = queue?.submission_id || execution?.form_submission_id || execution?.trigger_submission_id;
    const loaded = submissionId ? await loadRecord(this.db, submissionId, workflow.project_id) : null;
    const start = chooseStart(workflow, starts, loaded?.record);
    const previous = parseNodeConfig(execution?.trigger_data || queue?.trigger_data);
    const logs = execution ? await fetchAllRows(() => this.db.from('workflow_instance_logs')
      .select('id, node_id, status, created_at').eq('execution_id', execution.id).order('created_at').order('id')) : [];
    const current = currentNode(execution, logs, previous);

    let targetId: string;
    let skipIds: string[] = Array.isArray(body.skipNodeIds) ? [...body.skipNodeIds]
      : Array.isArray(previous.skipNodeIds) ? [...previous.skipNodeIds] : [];
    const branches = { ...(previous.skipBranches || {}), ...(body.skipBranches || {}) };

    if (action === 'move') {
      targetId = body.nodeId;
      // Returning to a node explicitly runs that node.
      skipIds = skipIds.filter(id => id !== targetId);
    } else if (action === 'skip') {
      if (!body.nodeId) throw new Error('Select a node to skip');
      if (!skipIds.includes(body.nodeId)) skipIds.push(body.nodeId);

      // Marking a future node as skipped on a pending or waiting job preserves that job.
      if (body.nodeId !== current && (queue?.status === 'pending' || execution?.status === 'waiting')) {
        const skips = this.validateSkips(graph.nodes, skipIds, branches);
        if (queue?.status === 'pending') {
          const updated = check(await this.db.from('workflow_queue').update({
            trigger_data: { ...parseNodeConfig(queue.trigger_data), ...skips },
          }).eq('id', queue.id).eq('status', 'pending').select('id').maybeSingle());
          if (!updated) throw new Error('The job changed. Refresh and try again.');
        } else {
          const updated = check(await this.db.from('workflow_executions').update({
            trigger_data: { ...parseNodeConfig(execution.trigger_data), ...skips },
          }).eq('id', execution.id).eq('status', 'waiting').select('id').maybeSingle());
          if (!updated) throw new Error('The job changed. Refresh and try again.');
        }
        await addJobHistory(this.db, workflow, 'node_marked_skipped', {
          queueId: queue?.id, executionId: execution?.id, submissionId,
          actorId: userId, message: `Marked "${graph.nodes.find((n: any) => n.id === body.nodeId)?.label}" to be skipped`,
          nodeId: body.nodeId, reason: body.reason || null,
        });
        return { success: true, updated: true };
      }

      if (body.nodeId === current) {
        targetId = current;
      } else if (execution && ['failed', 'cancelled'].includes(execution.status) && current) {
        targetId = current;
      } else {
        // Start a new run at the selected node and continue past it.
        targetId = body.nodeId;
      }
    } else if (action === 'retry') {
      targetId = execution?.status === 'failed' && current ? current : (previous.startNodeId || start.id);
    } else {
      targetId = start.id;
      skipIds = Array.isArray(body.skipNodeIds) ? body.skipNodeIds : [];
    }

    const target = graph.nodes.find((n: any) => n.id === targetId);
    if (!target) throw new Error('The selected node no longer exists in this workflow');
    const skips = this.validateSkips(graph.nodes, skipIds, branches);

    if (submissionId) {
      const active = check(await this.db.from('workflow_queue').select('id, status')
        .eq('workflow_id', workflow.id).eq('submission_id', submissionId)
        .in('status', ['pending', 'processing'])) || [];
      if (active.some((a: any) => a.id !== queue?.id || a.status === 'processing')) {
        throw new Error('Another job for this record is already pending or running');
      }
    }

    // Claim the original job to prevent duplicate interventions.
    if (queue) {
      const claimStatus = queue.status === 'completed' ? 'completed' : 'cancelled';
      const updated = check(await this.db.from('workflow_queue').update({
        status: claimStatus,
        next_retry_at: null,
        completed_at: queue.completed_at || new Date().toISOString(),
        trigger_data: { ...parseNodeConfig(queue.trigger_data), supersededByIntervention: true },
      }).eq('id', queue.id).eq('status', queue.status)
        .is('trigger_data->>supersededByIntervention', null)
        .select('id').maybeSingle());
      if (!updated) throw new Error('This job was already changed. Open the latest job to continue.');
    }

    if (execution && ['waiting', 'paused'].includes(execution.status)) {
      const updated = check(await this.db.from('workflow_executions').update({
        status: 'cancelled', completed_at: new Date().toISOString(),
        scheduled_resume_at: null, wait_node_id: null, wait_config: null,
        error_message: 'Superseded by a manual workflow change',
      }).eq('id', execution.id).in('status', ['waiting', 'paused']).select('id').maybeSingle());
      if (!updated) throw new Error('The waiting job changed. Refresh and try again.');
    }

    const queueId = await queueWorkflow(this.db, {
      workflow,
      start: target,
      record: loaded?.record,
      form: loaded?.form,
      source: action === 'move' ? 'node_change' : action === 'skip' ? 'node_skip' : 'restart',
      submitterId: previous.submitterId || userId,
      extra: {
        actorId: userId,
        workflowChain: previous.workflowChain || [workflow.id],
        parentWorkflowId: previous.parentWorkflowId,
        parentExecutionId: previous.parentExecutionId,
        originalExecutionId: execution?.id || previous.originalExecutionId || null,
        originalQueueId: queue?.id || null,
        ...skips,
      },
    });

    await addJobHistory(this.db, workflow, action === 'move' ? 'moved_to_node' : action === 'skip' ? 'node_skipped_by_user' : 'job_restarted', {
      queueId: queue?.id,
      executionId: execution?.id,
      submissionId,
      actorId: userId,
      status: 'pending',
      message: action === 'skip'
        ? `Skipped "${graph.nodes.find((n: any) => n.id === body.nodeId)?.label}" and continued`
        : `Started a new job from "${target.label}"`,
      nodeId: target.id,
      newQueueId: queueId,
      reason: body.reason || null,
    });
    return { success: true, queueId };
  }

  private async history(userId: string, body: any) {
    await this.projectAccess(userId, body.projectId);
    const page = Math.max(0, Number(body.page) || 0);
    const size = 50;
    let q = this.db.from('workflow_job_history').select('*, workflows:workflow_id(name)', { count: 'exact' })
      .eq('project_id', body.projectId);
    if (body.workflowId) q = q.eq('workflow_id', body.workflowId);
    if (body.event && body.event !== 'all') q = q.eq('event', body.event);
    if (body.status && body.status !== 'all') q = q.eq('status', body.status);
    if (body.from) q = q.gte('created_at', body.from);
    if (body.to) q = q.lte('created_at', body.to);
    if (body.search?.trim()) {
      const search = String(body.search).trim().replace(/[%_]/g, '');
      const forms = await fetchAllRows(() => this.db.from('forms').select('id').eq('project_id', body.projectId).order('id'));
      let ids: string[] = [];
      if (forms.length) {
        const rows = check(await this.db.from('form_submissions').select('id')
          .in('form_id', forms.map((f: any) => f.id)).ilike('submission_ref_id', `%${search}%`).limit(200)) || [];
        ids = rows.map((r: any) => r.id);
      }
      if (isUuid(search)) ids.push(search);
      if (!ids.length) return { success: true, items: [], total: 0 };
      q = q.in('submission_id', ids);
    }
    const result = await q.order('id', { ascending: false }).range(page * size, page * size + size - 1);
    const items = check(result) || [];
    const records = await this.enrich(items);
    const actorIds = [...new Set(items.map((i: any) => i.actor_id).filter(isUuid))];
    const actors = actorIds.length
      ? check(await this.db.from('user_profiles').select('id, email').in('id', actorIds)) || []
      : [];
    return {
      success: true,
      total: result.count || 0,
      items: items.map((i: any) => ({
        ...i,
        record: records.get(i.submission_id) || null,
        actor: actors.find((a: any) => a.id === i.actor_id)?.email || null,
      })),
    };
  }

  private async schedule(userId: string, body: any) {
    const { workflow } = await this.workflowAccess(userId, body.workflowId);
    if (['get', 'save', 'remove'].includes(body.action)) return this.configureSchedule(userId, workflow, body);
    const schedules = await syncWorkflowSchedules(this.db, workflow.id);
    const state = schedules.find(s => s.start_node_id === body.startNodeId);
    if (!state) throw new Error('Schedule not found. Save the workflow first.');
    if (body.action === 'pause' || body.action === 'resume') {
      const paused = body.action === 'pause';
      const values: any = { paused, updated_at: new Date().toISOString() };
      if (!paused) {
        values.next_run_at = workflow.status === 'active'
          ? nextScheduleRun(state.node.config.schedule)?.toISOString() || null : null;
      }
      check(await this.db.from('workflow_schedules').update(values).eq('id', state.id));
      await addJobHistory(this.db, workflow, paused ? 'schedule_paused' : 'schedule_resumed', {
        actorId: userId, message: paused ? 'Schedule paused' : 'Schedule resumed',
      });
      return { success: true };
    }
    if (body.action === 'run') {
      if (workflow.status !== 'active') throw new Error('Activate the workflow before running it');
      const result = await runScheduledWorkflow(this.db, workflow, state.node, new Date().toISOString(), 'manual', userId);
      return { success: true, ...result };
    }
    throw new Error('Unknown schedule action');
  }

  private async configureSchedule(userId: string, workflow: any, body: any) {
    const starts = await getStartNodes(this.db, workflow.id);
    if (!starts.length) throw new Error('This workflow has no Start Node. Add one in the workflow designer first.');
    const start = body.startNodeId
      ? starts.find((n: any) => n.id === body.startNodeId)
      : starts.find((n: any) => hasWorkflowSchedule(n.config)) || starts[0];
    if (!start) throw new Error('The Start Node changed. Refresh and try again.');
    const config = start.config;
    const existing = hasWorkflowSchedule(config);
    const triggerType = config.triggerType || 'form_submission';
    const boundFormId = workflowFormId(workflow, start);
    const formLocked = triggerType !== 'schedule' && Boolean(boundFormId);

    if (body.action === 'get') {
      const form = boundFormId
        ? check(await this.db.from('forms').select('id, name').eq('id', boundFormId).maybeSingle())
        : null;
      return {
        success: true,
        startNodeId: start.id,
        existing,
        triggerType,
        formLocked,
        workflowStatus: workflow.status,
        config: {
          triggerFormId: boundFormId || '',
          triggerFormName: form?.name || config.triggerFormName || '',
          schedule: existing ? config.schedule : undefined,
          scheduleRunMode: existing ? config.scheduleRunMode : undefined,
          scheduleFilter: existing ? config.scheduleFilter : undefined,
        },
      };
    }

    let next: any;
    if (body.action === 'remove') {
      if (!existing) throw new Error('Schedule not found');
      next = withoutWorkflowSchedule(config);
    } else {
      const input = body.config || {};
      const schedule = {} as WorkflowSchedule;
      for (const key of ['frequency', 'interval', 'time', 'minute', 'dayOfMonth', 'month', 'quarterMonth', 'date', 'timezone', 'startDate', 'endDate'] as const) {
        if (input.schedule?.[key] !== undefined && input.schedule[key] !== null && input.schedule[key] !== '') {
          (schedule as any)[key] = input.schedule[key];
        }
      }
      validateSchedule(schedule);
      if (!nextScheduleRun(schedule)) throw new Error('This schedule has no upcoming runs. Choose a future date.');
      const mode = input.scheduleRunMode;
      if (mode !== 'records' && mode !== 'once') throw new Error('Select how the scheduled workflow should run');

      next = { ...config, schedule, scheduleRunMode: mode };
      if (triggerType !== 'schedule') next.scheduleEnabled = true;
      if (mode === 'records') {
        const formId = formLocked ? boundFormId : input.triggerFormId;
        if (!isUuid(formId)) throw new Error('Select a form, or choose to run the workflow once without a record');
        const form = check(await this.db.from('forms').select('id, name, project_id').eq('id', formId).maybeSingle());
        if (!form || form.project_id !== workflow.project_id) throw new Error('Scheduled form does not belong to this project');
        const filter = input.scheduleFilter || { conditions: [], logic: '' };
        validateWorkflowFilter(filter);
        next.scheduleFilter = filter;
        if (!formLocked || !(config.triggerFormId || config.formId || config.sourceFormId)) {
          Object.assign(next, { triggerFormId: form.id, formId: form.id, sourceFormId: form.id, triggerFormName: form.name });
        }
      } else {
        delete next.scheduleFilter;
      }
    }

    const updated = check(await this.db.from('workflow_nodes').update({ config: next })
      .eq('id', start.id).eq('workflow_id', workflow.id).select('id').maybeSingle());
    if (!updated) throw new Error('The workflow changed. Refresh and try again.');
    await syncWorkflowSchedules(this.db, workflow.id);
    const removed = body.action === 'remove';
    await addJobHistory(this.db, workflow, removed ? 'schedule_removed' : existing ? 'schedule_updated' : 'schedule_created', {
      actorId: userId,
      message: removed ? 'Schedule removed' : describeSchedule(next.schedule),
    });
    return { success: true, startNodeId: start.id };
  }
}

function currentNode(execution: any, logs: any[], trigger: any): string | null {
  if (!execution) return trigger?.startNodeId || null;
  if (execution.status === 'waiting' && execution.wait_node_id) return execution.wait_node_id;
  const relevant = logs.filter(l => l.status !== 'ignored');
  if (execution.status === 'failed') {
    const failed = [...relevant].reverse().find(l => l.status === 'failed');
    if (failed) return failed.node_id;
  }
  return relevant.length ? relevant[relevant.length - 1].node_id : (execution.current_node_id || null);
}

function orderNodes(nodes: any[], connections: any[]): any[] {
  const map = new Map(nodes.map(n => [n.id, n]));
  const ordered: any[] = [];
  const seen = new Set<string>();
  const queue = nodes.filter(n => n.node_type === 'start').map(n => n.id);
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id) || !map.has(id)) continue;
    seen.add(id);
    ordered.push(map.get(id));
    for (const c of connections.filter(c => c.source_node_id === id)) {
      if (!seen.has(c.target_node_id)) queue.push(c.target_node_id);
    }
  }
  for (const n of nodes) if (!seen.has(n.id)) ordered.push(n);
  return ordered;
}
