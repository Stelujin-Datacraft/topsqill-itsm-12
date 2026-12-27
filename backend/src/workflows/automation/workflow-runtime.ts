import { randomUUID } from 'crypto';
import { parseNodeConfig } from '../engine/port/utils';
import { resolveStartTriggerFormId } from '../engine/port/triggerMatch';

type QueueNotifier = (job: { queueId: string; workflowId: string; submissionId?: string; triggerData?: unknown }) => Promise<void>;
let notifier: QueueNotifier | null = null;
let failureNotifier: ((body: any) => Promise<any>) | null = null;

export function setWorkflowAutomationRuntime(options: { notifyQueue: QueueNotifier; notifyFailure?: (body: any) => Promise<any> }) {
  notifier = options.notifyQueue;
  failureNotifier = options.notifyFailure || null;
}

export function notifyAutomationFailure(body: any) {
  return failureNotifier ? failureNotifier(body) : Promise.resolve(null);
}

export function check<T extends { data?: any; error?: any }>(result: T): T['data'] {
  if (result.error) throw new Error(result.error.message || String(result.error));
  return result.data;
}

export const isUuid = (value: any): boolean =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export async function getWorkflow(db: any, id: string) {
  if (!isUuid(id)) throw new Error('Select a valid workflow');
  const workflow = check(await db.from('workflows').select('*').eq('id', id).maybeSingle());
  if (!workflow) throw new Error('Workflow not found');
  return workflow;
}

export async function getStartNodes(db: any, workflowId: string) {
  const nodes = check(await db.from('workflow_nodes').select('*').eq('workflow_id', workflowId).eq('node_type', 'start').order('created_at')) || [];
  return nodes.map((n: any) => ({ ...n, config: parseNodeConfig(n.config) }));
}

export function workflowFormId(workflow: any, start?: any): string | null {
  return (start && resolveStartTriggerFormId(parseNodeConfig(start.config))) || workflow.form_id || null;
}

export function chooseStart(workflow: any, starts: any[], record?: any) {
  if (!starts.length) throw new Error(`Workflow "${workflow.name}" has no Start Node`);
  if (record) {
    const match = starts.find(s => resolveStartTriggerFormId(s.config) === record.form_id);
    if (match) return match;
    const bound = starts.map(s => workflowFormId(workflow, s)).filter(Boolean);
    if (bound.length) throw new Error(`Record ${record.submission_ref_id || record.id} does not belong to the form used by workflow "${workflow.name}"`);
  }
  return starts[0];
}

export async function loadRecord(db: any, id: string, projectId: string) {
  if (!isUuid(id)) throw new Error('Select a valid record');
  const record = check(await db.from('form_submissions').select('id, form_id, submission_data, submitted_by, submitted_at, approval_status, submission_ref_id').eq('id', id).maybeSingle());
  if (!record) throw new Error('Record not found');
  const form = check(await db.from('forms').select('id, name, project_id, created_by').eq('id', record.form_id).maybeSingle());
  if (!form || form.project_id !== projectId) throw new Error('Record does not belong to this project');
  return { record, form };
}

export async function enrollmentAllowed(db: any, workflow: any, recordId?: string | null): Promise<string | null> {
  if (!recordId || !workflow.enrollment_mode || workflow.enrollment_mode === 'allow_always') return null;
  const previous = check(await db.from('workflow_executions')
    .select('status, started_at, completed_at')
    .eq('workflow_id', workflow.id)
    .eq('trigger_submission_id', recordId)
    .in('status', ['completed', 'running', 'waiting'])
    .order('started_at', { ascending: false }).limit(1)) || [];
  if (previous.length) {
    if (workflow.enrollment_mode === 'once_per_record') return 'Record already enrolled in this workflow';
    if (workflow.enrollment_mode === 'cooldown') {
      const last = Date.parse(previous[0].completed_at || previous[0].started_at);
      const hours = workflow.enrollment_cooldown_hours || 24;
      if (Date.now() - last < hours * 3600000) return 'Cooldown period active';
    }
  }
  const pending = check(await db.from('workflow_queue').select('id')
    .eq('workflow_id', workflow.id).eq('submission_id', recordId)
    .in('status', ['pending', 'processing']).limit(1)) || [];
  if (pending.length) return 'Workflow is already queued for this record';
  return null;
}

export async function queueWorkflow(db: any, options: {
  workflow: any;
  start: any;
  record?: any;
  form?: any;
  source: string;
  submitterId?: string | null;
  extra?: Record<string, any>;
  triggerRef?: string;
}) {
  const { workflow, start, record, form } = options;
  if (workflow.status !== 'active') throw new Error(`Workflow "${workflow.name}" is ${workflow.status}. Activate it before running it.`);
  const submitter = [options.submitterId, record?.submitted_by, workflow.created_by].find(isUuid) || null;
  const triggerData = {
    formId: record?.form_id || undefined,
    submissionId: record?.id || undefined,
    submissionData: record?.submission_data || {},
    submitterId: submitter || undefined,
    formOwnerId: isUuid(form?.created_by) ? form.created_by : null,
    startNodeId: start.id,
    triggerSource: options.source,
    ...(options.extra || {}),
  };
  const row = check(await db.from('workflow_queue').insert({
    workflow_id: workflow.id,
    submission_id: record?.id || null,
    trigger_data: triggerData,
    trigger_source: options.source,
    trigger_ref: options.triggerRef || randomUUID(),
    priority: 5,
    organization_id: workflow.organization_id,
    project_id: workflow.project_id,
    status: 'pending',
  }).select('id').single());
  if (notifier) {
    await notifier({ queueId: row.id, workflowId: workflow.id, submissionId: record?.id, triggerData });
  }
  return row.id as string;
}

export async function addJobHistory(db: any, workflow: any, event: string, details: Record<string, any> = {}) {
  const { queueId, executionId, submissionId, actorId, status, message, ...rest } = details;
  const { error } = await db.from('workflow_job_history').insert({
    workflow_id: workflow.id,
    project_id: workflow.project_id,
    organization_id: workflow.organization_id,
    queue_id: queueId || null,
    execution_id: executionId || null,
    submission_id: submissionId || null,
    actor_id: isUuid(actorId) ? actorId : null,
    event,
    status: status || null,
    message: message || null,
    details: rest,
  });
  if (error) console.error('Failed to record workflow history:', error.message);
}

export function referenceIds(value: any): string[] {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const item of list) {
    if (Array.isArray(item)) out.push(...referenceIds(item));
    else if (typeof item === 'string') out.push(item);
    else if (typeof item === 'object') {
      const id = item.id || item.submission_id || item.submission_ref_id;
      if (id) out.push(String(id));
    }
  }
  return [...new Set(out)];
}
