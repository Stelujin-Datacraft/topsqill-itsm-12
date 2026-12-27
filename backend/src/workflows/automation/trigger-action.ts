import { engineDb } from '../engine/port/workflow-db';
import { compileFilter } from './workflow-filters';
import { filterNeedsContext } from './filter-identity';
import { hasRecordFilter, prepareActionFilter } from './action-record-filters';
import { executeWorkflowSql, fetchAllRows } from './workflow-sql';
import {
  addJobHistory, check, chooseStart, enrollmentAllowed, getStartNodes,
  getWorkflow, isUuid, loadRecord, notifyAutomationFailure, queueWorkflow,
  referenceIds, workflowFormId,
} from './workflow-runtime';

let integrationService: any = null;
export function setWorkflowIntegrationService(service: any) {
  integrationService = service;
}

export async function integrationAllowed(db: any, integration: any, workflowOrProject: any): Promise<boolean> {
  if (!integration) return false;
  const org = workflowOrProject.organization_id;
  const integrationOrg = integration.organizationId || integration.organization_id;
  if (integrationOrg && integrationOrg !== org) return false;
  const projectId = workflowOrProject.project_id || workflowOrProject.id;
  if (integration.projectId && integration.projectId !== projectId) return false;
  const formIds = (integration.directions || []).map((d: any) => d?.selectedFormId).filter(isUuid);
  for (const id of formIds) {
    const form = check(await db.from('forms').select('project_id, organization_id').eq('id', id).maybeSingle());
    if (form && form.project_id !== projectId) return false;
  }
  return true;
}

export async function isProjectAdmin(db: any, userId: string, projectId: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const project = check(await db.from('projects').select('id, organization_id, created_by').eq('id', projectId).maybeSingle());
  if (!project) return false;
  const profile = check(await db.from('user_profiles').select('organization_id, role').eq('id', userId).maybeSingle());
  if (!profile || profile.organization_id !== project.organization_id) return false;
  if (profile.role === 'admin' || project.created_by === userId) return true;
  const member = check(await db.from('project_users').select('role').eq('project_id', projectId).eq('user_id', userId).maybeSingle());
  return member?.role === 'admin';
}

export async function canManageWorkflow(db: any, userId: string, workflow: any): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const project = check(await db.from('projects').select('organization_id').eq('id', workflow.project_id).maybeSingle());
  const profile = check(await db.from('user_profiles').select('organization_id, role').eq('id', userId).maybeSingle());
  if (!project || !profile || profile.organization_id !== project.organization_id) return false;
  if (await isProjectAdmin(db, userId, workflow.project_id)) return true;
  if (workflow.created_by === userId) return true;
  const result = await db.rpc('can_modify_workflow', { _workflow_id: workflow.id, _user_id: userId });
  return !result.error && result.data === true;
}

async function resolveRecords(db: any, workflow: any, context: any, target: any, starts: any[]) {
  const cfg = context.config;
  const mode = cfg.triggerRecordMode || 'current';
  let ids: string[] = [];

  if (mode === 'none') return [null];
  if (mode === 'current') {
    const id = context.submissionId || context.triggerData?.submissionId;
    if (!id) throw new Error('This workflow has no current record. Choose another record option.');
    ids = [id];
  } else if (mode === 'linked') {
    if (!cfg.triggerCrossReferenceFieldId) throw new Error('Select a cross-reference field');
    const id = context.submissionId || context.triggerData?.submissionId;
    if (!id) throw new Error('This workflow has no current record with linked records');
    const { record } = await loadRecord(db, id, workflow.project_id);
    ids = referenceIds(record.submission_data?.[cfg.triggerCrossReferenceFieldId]);
  } else if (mode === 'created') {
    const logs = await fetchAllRows(() => db.from('workflow_instance_logs')
      .select('id, node_id, status, output_data, created_at')
      .eq('execution_id', context.executionId).order('created_at').order('id'));
    for (const log of logs) {
      if (log.status !== 'completed') continue;
      if (cfg.triggerCreatedByNodeId && log.node_id !== cfg.triggerCreatedByNodeId) continue;
      const out = log.output_data || {};
      ids.push(...referenceIds(out.createdRecordIds), ...referenceIds(out.childRecords), ...referenceIds(out.createdRecords));
    }
    ids = [...new Set(ids)];
  } else if (mode === 'matching') {
    const formId = cfg.triggerTargetFormId || workflowFormId(target, starts[0]);
    if (!formId) throw new Error('Select the form containing the records to run');
    const form = check(await db.from('forms').select('id, project_id').eq('id', formId).maybeSingle());
    if (!form || form.project_id !== workflow.project_id) throw new Error('Selected form does not belong to this project');
    const match = (cfg.triggerFilter?.conditions || []).some((c: { valueType?: string }) => c.valueType === 'parent') || filterNeedsContext(cfg.triggerFilter)
      ? await prepareActionFilter(db, cfg.triggerFilter, formId, context)
      : compileFilter(cfg.triggerFilter);
    const rows = await fetchAllRows(() => db.from('form_submissions')
      .select('id, form_id, submission_data, submitted_by, submitted_at, approval_status, submission_ref_id')
      .eq('form_id', formId).order('id'));
    const selected = rows.filter(match);
    if (selected.length > 1000) throw new Error('A trigger action can start at most 1000 workflows at once');
    return selected.map(record => ({ record, form }));
  } else {
    throw new Error(`Unknown record option: ${mode}`);
  }

  const result: any[] = [];
  for (const id of [...new Set(ids)]) {
    let resolved = id;
    if (!isUuid(id)) {
      const rows = check(await db.from('form_submissions').select('id, form_id').eq('submission_ref_id', id).limit(20)) || [];
      let found: any = null;
      for (const row of rows) {
        const form = check(await db.from('forms').select('project_id').eq('id', row.form_id).maybeSingle());
        if (form?.project_id === workflow.project_id) { found = row; break; }
      }
      if (!found) throw new Error(`Linked record ${id} was not found`);
      resolved = found.id;
    }
    const loaded = await loadRecord(db, resolved, workflow.project_id);
    if (mode === 'created' && !cfg.triggerCreatedByNodeId) {
      const targetForms = starts.map(s => workflowFormId(target, s)).filter(Boolean);
      if (targetForms.length && !targetForms.includes(loaded.record.form_id)) continue;
    }
    result.push(loaded);
  }
  let selected = result;
  if ((mode === 'linked' || mode === 'created') && hasRecordFilter(cfg.triggerSelectionFilter)) {
    const formId = cfg.triggerSelectionFormId;
    if (!formId) throw new Error('Select the form containing the records to filter');
    const form = check(await db.from('forms').select('id, project_id').eq('id', formId).maybeSingle());
    if (!form || form.project_id !== workflow.project_id) throw new Error('Selected form does not belong to this project');
    const match = await prepareActionFilter(db, cfg.triggerSelectionFilter, formId, context);
    selected = result.filter(item => match(item.record));
  }
  if (selected.length > 1000) throw new Error('A trigger action can start at most 1000 workflows at once');
  return selected;
}

export async function executeTriggerAction(context: any): Promise<any> {
  const db: any = engineDb();
  const cfg = context.config || {};
  try {
    const workflow = await getWorkflow(db, context.workflowId);
    const type = cfg.triggerTarget || 'workflow';
    let output: any;

    if (type === 'workflow') {
      const target = await getWorkflow(db, cfg.targetWorkflowId);
      if (target.project_id !== workflow.project_id) throw new Error('The target workflow must be in the same project');
      if (target.status !== 'active') throw new Error(`Workflow "${target.name}" is ${target.status}`);
      const chain: string[] = Array.isArray(context.triggerData?.workflowChain)
        ? [...context.triggerData.workflowChain] : [];
      if (!chain.includes(workflow.id)) chain.push(workflow.id);
      if (chain.includes(target.id)) throw new Error(`Workflow loop prevented: "${target.name}" is already in this chain`);
      if (chain.length >= 10) throw new Error('Workflow chain limit of 10 workflows reached');

      const starts = await getStartNodes(db, target.id);
      const records = await resolveRecords(db, workflow, context, target, starts);
      // Validate every target before queuing any child workflow.
      const prepared = records.map((r: any) => ({ r, start: chooseStart(target, starts, r?.record) }));
      const queued: any[] = [];
      const skipped: any[] = [];
      for (const { r, start } of prepared) {
        const blocked = await enrollmentAllowed(db, target, r?.record?.id);
        if (blocked) {
          skipped.push({ submissionId: r?.record?.id, reason: blocked });
          continue;
        }
        const queueId = await queueWorkflow(db, {
          workflow: target,
          start,
          record: r?.record,
          form: r?.form,
          source: 'workflow',
          submitterId: context.submitterId,
          extra: {
            workflowChain: [...chain, target.id],
            parentWorkflowId: workflow.id,
            parentExecutionId: context.executionId,
            parentNodeId: context.nodeId,
            parentSubmissionId: context.submissionId || null,
          },
        });
        queued.push({ queueId, submissionId: r?.record?.id || null });
      }
      output = {
        triggerTarget: type,
        targetId: target.id,
        targetName: target.name,
        queuedCount: queued.length,
        queued,
        skipped,
        message: `Queued ${queued.length} run(s) of ${target.name}`,
      };
    } else if (type === 'data_feed') {
      if (!isUuid(cfg.targetDataFeedId)) throw new Error('Select a data feed');
      const feed = check(await db.from('data_feeds').select('id, name, project_id, is_active').eq('id', cfg.targetDataFeedId).maybeSingle());
      if (!feed || feed.project_id !== workflow.project_id) throw new Error('Data feed was not found in this project');
      if (!feed.is_active) throw new Error(`Data feed "${feed.name}" is inactive`);
      const { executeDataFeed } = await import('../../data-feeds/engines/execute-feed.engine');
      const result: any = await executeDataFeed(db, { feedId: feed.id, triggeredBy: 'workflow' }, {
        notifyFailure: body => notifyAutomationFailure(body),
      });
      if (!result?.success || result.status === 'failed') throw new Error(result?.error || `Data feed "${feed.name}" failed`);
      output = { triggerTarget: type, targetId: feed.id, targetName: feed.name, ...result };
    } else if (type === 'integration') {
      if (!cfg.targetIntegrationId) throw new Error('Select an integration');
      if (!integrationService) throw new Error('Integration service is unavailable');
      const integration = integrationService.getIntegration(cfg.targetIntegrationId);
      const raw = integrationService.store?.get?.('integrations', cfg.targetIntegrationId);
      if (!(await integrationAllowed(db, { ...raw, ...integration }, workflow))) {
        throw new Error('Integration does not belong to this project');
      }
      const opts: any = { awaitCompletion: true };
      if (cfg.integrationPassCurrentRecord) {
        const id = context.submissionId || context.triggerData?.submissionId;
        if (!id) throw new Error('This workflow has no current record to send to the integration');
        const { record } = await loadRecord(db, id, workflow.project_id);
        const fields = await fetchAllRows(() => db.from('form_fields').select('id, label').eq('form_id', record.form_id).order('id'));
        const source: Record<string, any> = { ...(record.submission_data || {}) };
        for (const field of fields) {
          const value = record.submission_data?.[field.id];
          if (value === undefined || !field.label) continue;
          const label = String(field.label);
          const normalized = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
          if (!(label in source)) source[label] = value;
          if (normalized && !(normalized in source)) source[normalized] = value;
        }
        opts.sourceRecords = [{ ...source, id: record.id, submission_ref_id: record.submission_ref_id }];
      }
      const result = await integrationService.createExecution(cfg.targetIntegrationId, opts);
      const status = String(result?.status || '').toUpperCase();
      if (['FAILED', 'CANCELLED', 'CANCELED', 'PARTIAL', 'PARTIALLY_FAILED'].includes(status)) {
        throw new Error(result?.errorMessage || `Integration "${integration.name}" finished with status ${status}`);
      }
      output = {
        triggerTarget: type,
        targetId: integration.id,
        targetName: integration.name,
        integrationExecutionId: result?.id,
        status: result?.status,
        recordsRead: result?.recordsRead,
        recordsCreated: result?.recordsCreated,
        recordsUpdated: result?.recordsUpdated,
        recordsFailed: result?.recordsFailed,
      };
    } else if (type === 'sql') {
      const actor = context.triggerData?.actorId;
      // SQL runs with the workflow creator's permissions; a manual restart must also be authorized.
      if (!(await isProjectAdmin(db, workflow.created_by, workflow.project_id))) {
        throw new Error('SQL workflow actions require the workflow creator to be an organization or project administrator');
      }
      if (actor && !(await isProjectAdmin(db, actor, workflow.project_id))) {
        throw new Error('Only an organization or project administrator can run SQL workflow actions');
      }
      let sql = cfg.sqlQuery || '';
      let savedName: string | undefined;
      if (cfg.sqlMode === 'saved') {
        if (!isUuid(cfg.savedQueryId)) throw new Error('Select a saved SQL query');
        const saved = check(await db.from('saved_queries').select('id, name, query, user_id').eq('id', cfg.savedQueryId).maybeSingle());
        if (!saved) throw new Error('Saved SQL query not found');
        if (!(await isProjectAdmin(db, saved.user_id, workflow.project_id))) {
          throw new Error('The saved SQL query owner is not an administrator of this project');
        }
        sql = saved.query;
        savedName = saved.name;
      }
      const id = context.submissionId || context.triggerData?.submissionId;
      const record = id ? (await loadRecord(db, id, workflow.project_id)).record : null;
      const result = await executeWorkflowSql(sql, { db, workflow, record, submitterId: context.submitterId });
      output = { triggerTarget: type, targetName: savedName || 'SQL query', ...result };
    } else {
      throw new Error(`Unknown trigger target: ${type}`);
    }

    await addJobHistory(db, workflow, 'triggered_' + type, {
      executionId: context.executionId,
      submissionId: context.submissionId,
      status: 'completed',
      message: output.message || `Triggered ${output.targetName}`,
      target: type,
      targetId: output.targetId || null,
      nodeId: context.nodeId,
      queued: output.queued,
      runId: output.runId || output.integrationExecutionId || null,
      rowCount: output.rowCount,
    });
    return { success: true, output };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}
