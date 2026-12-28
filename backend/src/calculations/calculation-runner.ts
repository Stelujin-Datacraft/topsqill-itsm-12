/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { CalcRunner, changingDateWindow, localDate, type CalcClock, type CalcRecord } from './core/engine';
import { toCalcField } from './core/fields';
import { IdentityResolver } from './core/identities';
import { loadFormPlan, propagateChanges, type RecordChanges } from './core/linked';
import { buildPlan, cycleMessage, isAutomatic, runPlan, withDependents, type CalcPlan, type CalcStep } from './core/plan';
import { readSchedule, staggeredTime, validateCalculationSchedule, type CalculationSchedule } from './core/schedule';
import { DbSource, FieldCache, mapLimit, RECORD_COLUMNS } from './core/source';
import { compileFilter, validateWorkflowFilter } from '../workflows/automation/workflow-filters';
import { filterNeedsContext, loadFilterIdentity } from '../workflows/automation/filter-identity';
import { check, enrollmentAllowed, queueWorkflow } from '../workflows/automation/workflow-runtime';
import { isFormSubmissionTriggerType, resolveStartTriggerFormId, startNodeMatchesFormSubmission } from '../workflows/engine/port/triggerMatch';
import { parseNodeConfig } from '../workflows/engine/port/utils';

const BATCH = 200;
const PAUSE_MS = 100;
const MAX_ERRORS = 20;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface CalculationRun {
  id?: string;
  form_id: string;
  source: 'schedule' | 'daily' | 'manual';
  status: 'running' | 'completed' | 'completed_with_errors' | 'failed';
  actor_id?: string | null;
  started_at: string;
  finished_at?: string | null;
  processed: number;
  updated: number;
  failed: number;
  errors: string[];
}

export function isMissingSchema(error: any): boolean {
  const m = String(error?.message || error || '');
  return error?.code === '42P01' || error?.code === 'PGRST205' || error?.code === 'PGRST202' || /does not exist|schema cache/i.test(m);
}

/** Steps a background run calculates. */
export function backgroundSteps(plan: CalcPlan, mode: 'full' | 'daily', schedule: CalculationSchedule): Set<string> {
  const usable = (s: CalcStep) => !s.info.usesUser && s.executeOn !== 'manual';
  if (mode === 'full') return new Set(plan.steps.filter(usable).map(s => s.id));
  if (schedule.dateOnRead) return new Set();
  return new Set(plan.steps.filter(s => usable(s) && s.dailyRefresh).map(s => s.id));
}

/** The schedule that applies to a form: its own, or a daily refresh for date-based fields. */
export function effectiveSchedule(formId: string, schedule: CalculationSchedule, plan: CalcPlan) {
  if (schedule.enabled) return { mode: 'full' as const, schedule };
  if (backgroundSteps(plan, 'daily', schedule).size) {
    return { mode: 'daily' as const, schedule: { ...schedule, frequency: 'daily' as const, time: staggeredTime(formId) } };
  }
  return null;
}

/** Query fields can read forms of the same project, or of the same organization when there is no project. */
export function formScope(db: any, form: any) {
  const allowed = new Map<string, Promise<boolean>>([[form.id, Promise.resolve(true)]]);
  return (id: string) => {
    let p = allowed.get(id);
    if (!p) {
      p = (async () => {
        const other = check(await db.from('forms').select('id, project_id, organization_id').eq('id', id).maybeSingle());
        if (!other) return false;
        return form.project_id ? other.project_id === form.project_id : other.organization_id === form.organization_id;
      })();
      allowed.set(id, p);
    }
    return p;
  };
}

export type RecordChange = RecordChanges;

export async function applyChanges(db: any, formId: string, items: RecordChange[], state: { rpc: boolean }) {
  if (!items.length) return;
  if (state.rpc) {
    const { error } = await db.rpc('apply_form_calculations', {
      p_form_id: formId,
      p_changes: items.map(i => ({
        id: i.record.id,
        changes: i.changes,
        was: Object.fromEntries(Object.keys(i.changes).map(k => [k, i.record.submission_data[k] ?? null])),
      })),
    });
    if (!error) return;
    if (!isMissingSchema(error)) throw new Error(error.message);
    state.rpc = false;
  }
  await mapLimit(items, 5, async i => {
    check(await db.from('form_submissions').update({ submission_data: i.values }).eq('id', i.record.id).eq('form_id', formId));
  });
}

export async function runFormCalculations(db: any, form: any, run: CalculationRun, opts: {
  mode: 'full' | 'daily';
  schedule: CalculationSchedule;
  previousRunAt?: string | null;
  onProgress?: (run: CalculationRun) => Promise<void>;
  pauseMs?: number;
}) {
  const formId: string = form.id;
  const cache = new FieldCache(db, 10 * 60_000);
  const { plan, fields } = await loadFormPlan(cache, formId);
  const fail = (msg: string) => { run.failed++; if (run.errors.length < MAX_ERRORS) run.errors.push(msg); };
  for (const c of plan.cycles) fail(cycleMessage(c, fields));
  for (const id of plan.unsupported) fail(`${fields.get(id)?.label || 'A query field'} uses query syntax that background runs do not support`);

  const start = backgroundSteps(plan, opts.mode, opts.schedule);
  if (!start.size) return run;
  const follow = (s: CalcStep) => !s.info.usesUser && (isAutomatic(s) || s.executeOn === 'submit');
  const involved = withDependents(plan, start);
  const queries = plan.steps.filter(s => involved.has(s.id)).map(s => s.query);

  const timezone = opts.schedule.timezone || 'UTC';
  const clock: CalcClock = { now: new Date(), timezone };
  const identities = new IdentityResolver(db, form.organization_id);

  const allowForm = formScope(db, form);

  const filter = opts.schedule.filter;
  validateWorkflowFilter(filter as any);
  const identity = filterNeedsContext(filter as any) ? await loadFilterIdentity(db, filter as any, {}, run.actor_id || form.created_by) : {};
  const match = compileFilter(filter as any, identity);

  // Daily refreshes of a single date threshold only read records that can change today.
  let window: ReturnType<typeof changingDateWindow> = null;
  if (opts.mode === 'daily' && start.size === 1 && opts.previousRunAt) {
    const step = plan.byId.get([...start][0])!;
    if (fields.get(step.info.inputs[0])?.kind === 'date') {
      window = changingDateWindow(step.info, localDate(new Date(opts.previousRunAt), timezone), localDate(clock.now, timezone));
    }
  }

  const workflows: Array<{ workflow: any; start: any }> = [];
  if (opts.schedule.triggerWorkflows && form.project_id) {
    const list: any[] = check(await db.from('workflows').select('*').eq('project_id', form.project_id).eq('status', 'active').limit(500)) || [];
    const ids = list.map(w => w.id);
    const nodes: any[] = [];
    const linked = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      const [starts, triggers] = await Promise.all([
        db.from('workflow_nodes').select('*').in('workflow_id', part).eq('node_type', 'start').order('created_at'),
        db.from('workflow_triggers').select('target_workflow_id, is_active').eq('source_form_id', formId).in('target_workflow_id', part),
      ]);
      for (const n of check(starts) || []) nodes.push({ ...n, config: parseNodeConfig(n.config) });
      for (const t of check(triggers) || []) if (t.is_active !== false) linked.add(t.target_workflow_id);
    }
    for (const workflow of list) {
      const own = nodes.filter(n => n.workflow_id === workflow.id);
      let node = own.find(n => startNodeMatchesFormSubmission(n.config, formId));
      if (!node && linked.has(workflow.id)) {
        node = own.find(n => isFormSubmissionTriggerType(n.config?.triggerType) && (!resolveStartTriggerFormId(n.config) || resolveStartTriggerFormId(n.config) === formId))
          || own.find(n => n.config?.triggerType !== 'schedule');
      }
      if (node) workflows.push({ workflow, start: node });
    }
  }

  const rpc = { rpc: true };
  // Whole-form reads are shared by every batch of the run.
  const shared = new DbSource(db, { cache, allowForm, scanLimit: 50_000 });
  const sharedRunner = new CalcRunner(shared, clock);
  await sharedRunner.loadForm(formId);
  for (const q of queries) {
    try { await sharedRunner.prepare(q); } catch { /* reported per record */ }
  }

  let after = '';
  for (;;) {
    let q = db.from('form_submissions').select(RECORD_COLUMNS).eq('form_id', formId);
    if (window) q = q.gte(`submission_data->>${window.fieldId}`, window.from).lte(`submission_data->>${window.fieldId}`, `${window.to}~`);
    if (after) q = q.gt('id', after);
    const rows: CalcRecord[] = check(await q.order('id').limit(BATCH)) || [];
    if (!rows.length) break;
    after = rows[rows.length - 1].id!;
    for (const r of rows) if (!r.submission_data) r.submission_data = {};
    const batch = rows.filter(match);

    if (batch.length) {
      const source = new DbSource(db, { cache, allowForm, scanLimit: 50_000 });
      source.all = (id: string) => shared.all(id);
      const runner = new CalcRunner(source, clock);
      await runner.loadForm(formId);
      try { await runner.prefetch(queries, batch); } catch { /* each record reports its own error */ }
      const changed: RecordChange[] = [];
      await mapLimit(batch, 8, async record => {
        run.processed++;
        try {
          const res = await runPlan(plan, runner, record, { start, follow, identities });
          const err = res.results.find(r => r.error && !r.skipped);
          if (err) fail(`${record.submission_ref_id || record.id}: ${err.error}`);
          if (Object.keys(res.changes).length) changed.push({ record, changes: res.changes, values: res.values });
        } catch (err) {
          fail(`${record.submission_ref_id || record.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
      try {
        await applyChanges(db, formId, changed, rpc);
        run.updated += changed.length;
      } catch (err) {
        fail(`Could not save ${changed.length} records: ${err instanceof Error ? err.message : String(err)}`);
        changed.length = 0;
      }
      if (changed.length) {
        const updated = changed.map(c => ({ ...c.record, submission_data: c.values }));
        for (const { workflow, start: node } of workflows) {
          for (const record of updated) {
            try {
              if (await enrollmentAllowed(db, workflow, record.id)) continue;
              await queueWorkflow(db, { workflow, start: node, record, form, source: 'calculation', triggerRef: `calculation:${run.id || run.started_at}:${record.id}:${workflow.id}` });
            } catch (err) {
              fail(`Workflow ${workflow.name}: ${err instanceof Error ? err.message : String(err)}`);
            }
          }
        }
        try {
          const res = await propagateChanges(db, cache, updated, clock,
            items => applyChanges(db, items[0].record.form_id!, items, rpc),
            { allowForm, identities, maxRecords: 20_000 });
          res.errors.forEach(fail);
        } catch (err) {
          fail(`Linked records: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    if (opts.onProgress) await opts.onProgress(run);
    if (rows.length < BATCH) break;
    await sleep(opts.pauseMs ?? PAUSE_MS);
  }
  return run;
}

/** Find forms that have a calculation schedule or a daily refresh. */
export async function scheduledForms(db: any): Promise<Array<{ form: any; schedule: CalculationSchedule; mode: 'full' | 'daily' }>> {
  const byForm = new Map<string, any[]>();
  let after = '';
  for (;;) {
    let q = db.from('form_fields').select('id, form_id, field_type, label, custom_config').eq('field_type', 'query-field');
    if (after) q = q.gt('id', after);
    const rows: any[] = check(await q.order('id').limit(1000)) || [];
    for (const r of rows) {
      const list = byForm.get(r.form_id);
      if (list) list.push(r); else byForm.set(r.form_id, [r]);
    }
    if (rows.length < 1000) break;
    after = rows[rows.length - 1].id;
  }
  const ids = [...byForm.keys()];
  const out: Array<{ form: any; schedule: CalculationSchedule; mode: 'full' | 'daily' }> = [];
  for (let i = 0; i < ids.length; i += 100) {
    const forms: any[] = check(await db.from('forms').select('id, name, project_id, organization_id, created_by, status, layout').in('id', ids.slice(i, i + 100))) || [];
    for (const form of forms) {
      if (form.status === 'inactive' || form.status === 'archived') continue;
      const schedule = readSchedule(form.layout, form.id);
      const fields = byForm.get(form.id)!.map(f => toCalcField(f, form.id));
      if (!schedule.enabled && !fields.some(f => f.config.dailyRefresh === true)) continue;
      const eff = effectiveSchedule(form.id, schedule, buildPlan(form.id, fields));
      if (!eff) continue;
      try { validateCalculationSchedule(eff.schedule); } catch { continue; }
      out.push({ form, schedule: eff.schedule, mode: eff.mode });
    }
  }
  return out;
}

export function scheduleKey(mode: string, s: CalculationSchedule) {
  return JSON.stringify([mode, s.frequency, s.time, s.timezone, s.dayOfWeek, s.dayOfMonth]);
}
