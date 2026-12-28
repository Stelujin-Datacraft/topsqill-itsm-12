import { parseNodeConfig } from '../engine/port/utils';
import { compileFilter } from './workflow-filters';
import { filterNeedsContext, loadFilterIdentity } from './filter-identity';
import { nextScheduleRun, validateSchedule, describeSchedule, hasWorkflowSchedule } from './workflow-schedule';
import { fetchAllRows } from './workflow-sql';
import { addJobHistory, check, enrollmentAllowed, getWorkflow, queueWorkflow, workflowFormId } from './workflow-runtime';

export function scheduleKey(config: any): string {
  return JSON.stringify(config?.schedule || null);
}

export async function findScheduledStartNodes(db: any, workflowIds?: string[]): Promise<any[]> {
  const nodes = new Map<string, any>();
  for (const [column, value] of [['config->>triggerType', 'schedule'], ['config->>scheduleEnabled', 'true']]) {
    const rows = await fetchAllRows(() => {
      let q = db.from('workflow_nodes').select('id, workflow_id, config').eq('node_type', 'start').eq(column, value);
      if (workflowIds) q = q.in('workflow_id', workflowIds);
      return q.order('id');
    });
    rows.forEach((n: any) => nodes.set(n.id, n));
  }
  return [...nodes.values()];
}

export async function syncWorkflowSchedules(db: any, workflowId?: string) {
  const nodes = await findScheduledStartNodes(db, workflowId ? [workflowId] : undefined);
  const existing = await fetchAllRows(() => {
    let q = db.from('workflow_schedules').select('*');
    if (workflowId) q = q.eq('workflow_id', workflowId);
    return q.order('id');
  });
  const byNode = new Map(existing.map((s: any) => [s.start_node_id, s]));
  const workflowIds = [...new Set(nodes.map((n: any) => n.workflow_id))];
  const workflows = new Map<string, any>();
  for (let i = 0; i < workflowIds.length; i += 100) {
    const rows = check(await db.from('workflows').select('*').in('id', workflowIds.slice(i, i + 100))) || [];
    rows.forEach((w: any) => workflows.set(w.id, w));
  }

  const activeNodes = new Set<string>();
  const result: any[] = [];
  for (const node of nodes) {
    const workflow = workflows.get(node.workflow_id);
    if (!workflow) continue;
    activeNodes.add(node.id);
    const config = parseNodeConfig(node.config);
    const key = scheduleKey(config) + '|' + workflow.status;
    let state: any = byNode.get(node.id);
    if (!state || state.schedule_key !== key) {
      let next: string | null = null;
      let error: string | null = null;
      try {
        validateSchedule(config.schedule);
        if (workflow.status === 'active') next = nextScheduleRun(config.schedule)?.toISOString() || null;
        if (workflow.status === 'active' && !next && config.schedule.frequency === 'once') {
          error = 'The scheduled date and time have already passed';
        }
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      const values = {
        workflow_id: workflow.id,
        start_node_id: node.id,
        schedule_key: key,
        next_run_at: next,
        last_error: error,
        updated_at: new Date().toISOString(),
      };
      state = check(await db.from('workflow_schedules').upsert(values, { onConflict: 'start_node_id' }).select('*').single());
      if (error) {
        await addJobHistory(db, workflow, 'schedule_error', { status: 'failed', message: error });
      }
    }
    result.push({ ...state, workflow, node: { ...node, config } });
  }
  for (const state of existing) {
    if (!activeNodes.has(state.start_node_id)) {
      // Saving a workflow temporarily removes all of its nodes before reinserting them.
      const remaining = check(await db.from('workflow_nodes').select('id, node_type, config')
        .eq('workflow_id', state.workflow_id)) || [];
      if (!remaining.length) continue;
      const node = remaining.find((n: any) => n.id === state.start_node_id);
      if (node && node.node_type === 'start' && hasWorkflowSchedule(parseNodeConfig(node.config))) continue;
      check(await db.from('workflow_schedules').delete().eq('id', state.id));
    }
  }
  return result;
}

export async function runScheduledWorkflow(db: any, workflow: any, node: any, scheduledAt: string, source = 'schedule', actorId?: string) {
  const config = parseNodeConfig(node.config);
  const queued: string[] = [];
  let skipped = 0;
  const mode = config.scheduleRunMode || (workflowFormId(workflow, node) ? 'records' : 'once');
  if (mode === 'once') {
    queued.push(await queueWorkflow(db, {
      workflow, start: node, source,
      extra: { scheduledAt, workflowChain: [workflow.id], ...(actorId ? { actorId } : {}) },
      triggerRef: `${source}:${node.id}:${scheduledAt}`,
    }));
  } else {
    const formId = workflowFormId(workflow, node);
    if (!formId) throw new Error('Select a form for this scheduled workflow');
    const form = check(await db.from('forms').select('id, name, project_id, created_by').eq('id', formId).maybeSingle());
    if (!form || form.project_id !== workflow.project_id) throw new Error('Scheduled form does not belong to this project');
    const identity = filterNeedsContext(config.scheduleFilter)
      ? await loadFilterIdentity(db, config.scheduleFilter, { workflowId: workflow.id }, actorId || workflow.created_by)
      : {};
    const match = compileFilter(config.scheduleFilter, identity);
    const records = await fetchAllRows(() => db.from('form_submissions')
      .select('id, form_id, submission_data, submitted_by, submitted_at, approval_status, submission_ref_id')
      .eq('form_id', formId).order('id'));
    for (const record of records.filter(match)) {
      if (await enrollmentAllowed(db, workflow, record.id)) { skipped++; continue; }
      queued.push(await queueWorkflow(db, {
        workflow, start: node, record, form, source,
        extra: { scheduledAt, workflowChain: [workflow.id], ...(actorId ? { actorId } : {}) },
        triggerRef: `${source}:${node.id}:${scheduledAt}:${record.id}`,
      }));
    }
  }
  await addJobHistory(db, workflow, source === 'schedule' ? 'schedule_triggered' : 'schedule_run_manually', {
    actorId,
    status: 'completed',
    message: `${describeSchedule(config.schedule)}: queued ${queued.length} job(s), skipped ${skipped}`,
    scheduledAt,
    queuedCount: queued.length,
    skipped,
  });
  return { queued: queued.length, skipped, queueIds: queued };
}

export async function processWorkflowSchedules(db: any) {
  const schedules = await syncWorkflowSchedules(db);
  const now = new Date();
  let processed = 0;
  for (const state of schedules) {
    if (state.paused || state.workflow.status !== 'active' || !state.next_run_at) continue;
    if (Date.parse(state.next_run_at) > now.getTime()) continue;
    const next = nextScheduleRun(state.node.config.schedule, now);
    const claimed = check(await db.from('workflow_schedules').update({
      next_run_at: next ? next.toISOString() : null,
      last_run_at: now.toISOString(),
      last_status: 'running',
      last_error: null,
      updated_at: now.toISOString(),
    }).eq('id', state.id).eq('next_run_at', state.next_run_at).eq('paused', false).select('id').maybeSingle());
    if (!claimed) continue;
    processed++;
    try {
      const workflow = await getWorkflow(db, state.workflow_id);
      if (workflow.status !== 'active') throw new Error(`Workflow is ${workflow.status}`);
      await runScheduledWorkflow(db, workflow, state.node, state.next_run_at);
      check(await db.from('workflow_schedules').update({ last_status: 'completed', updated_at: new Date().toISOString() }).eq('id', state.id));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await db.from('workflow_schedules').update({ last_status: 'failed', last_error: message, updated_at: new Date().toISOString() }).eq('id', state.id);
      await addJobHistory(db, state.workflow, 'schedule_error', { status: 'failed', message });
    }
  }
  return { processed };
}
