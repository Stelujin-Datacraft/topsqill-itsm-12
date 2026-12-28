/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { CalcRunner, type CalcClock, type CalcRecord } from './core/engine';
import { IdentityResolver } from './core/identities';
import { calculateLinkedFirst, loadFormPlan, propagateChanges } from './core/linked';
import { isAutomatic, runPlan, stepsForWrite, stepsOnOpen, withDependents, type CalcPlan, type CalcStep } from './core/plan';
import { readSchedule } from './core/schedule';
import { DbSource, FieldCache, mapLimit, RECORD_COLUMNS } from './core/source';
import { applyChanges, formScope, type RecordChange } from './calculation-runner';
import { check } from '../workflows/automation/workflow-runtime';

export interface QueuedChange {
  submission_id: string;
  form_id: string;
  is_new: boolean;
  is_deleted: boolean;
  changed: Record<string, number>;
  previous: Record<string, any>;
  queued_at: string;
  version: number;
  attempts: number;
}

const isShared = (s: CalcStep) => isAutomatic(s) && !s.info.usesUser;

/** Largest form recalculated as a whole when a query is not limited to linked records. */
const MAX_WHOLE_FORM = 2000;
const MAX_LINKED = 20_000;

const FORM_TTL = 30_000;

/** Calculates records after they were written, and the records that depend on them. */
export class ChangeProcessor {
  private cache: FieldCache;
  private forms = new Map<string, { at: number; p: Promise<{ form: any; clockZone: string } | null> }>();
  private rpc = { rpc: true };

  constructor(private readonly db: any) { this.cache = new FieldCache(db, 10_000); }

  private form(id: string) {
    const hit = this.forms.get(id);
    if (hit && Date.now() - hit.at < FORM_TTL) return hit.p;
    if (this.forms.size > 500) this.forms.clear();
    const p = (async () => {
      const form = check(await this.db.from('forms').select('id, name, project_id, organization_id, created_by, layout').eq('id', id).maybeSingle());
      if (!form) return null;
      let clockZone = readSchedule(form.layout, id).timezone;
      if (!savedTimezone(form) && form.created_by) {
        const { data } = await this.db.from('user_profiles').select('timezone').eq('id', form.created_by).maybeSingle();
        if (validTimezone(data?.timezone)) clockZone = data.timezone;
      }
      return { form, clockZone };
    })();
    this.forms.set(id, { at: Date.now(), p });
    p.catch(() => this.forms.delete(id));
    return p;
  }

  async process(rows: QueuedChange[]): Promise<{ updated: number; errors: string[] }> {
    const errors: string[] = [];
    let updated = 0;
    const byForm = new Map<string, QueuedChange[]>();
    for (const r of rows) { const l = byForm.get(r.form_id); if (l) l.push(r); else byForm.set(r.form_id, [r]); }

    for (const [formId, list] of byForm) {
      const info = await this.form(formId);
      if (!info) continue;
      const clock: CalcClock = { now: new Date(), timezone: info.clockZone };
      const allowForm = formScope(this.db, info.form);
      const identities = new IdentityResolver(this.db, info.form.organization_id);
      const records = await this.read(formId, list.filter(x => !x.is_deleted).map(x => x.submission_id));
      const { plan } = await loadFormPlan(this.cache, formId);

      const starts = new Map<string, Set<string>>();
      for (const q of list) {
        const r = records.get(q.submission_id);
        if (!r) continue;
        const ids = [...stepsForWrite(plan, r.submission_data, q.changed || {}, q.is_new)].filter(id => isShared(plan.byId.get(id)!));
        if (ids.length) starts.set(r.id!, new Set(ids));
      }
      const values = new Map<string, Record<string, any>>();
      if (starts.size) {
        const source = new DbSource(this.db, { cache: this.cache, allowForm });
        const res = await this.calculate(plan, new CalcRunner(source, clock), [...starts.keys()].map(id => records.get(id)!), id => starts.get(id)!, identities);
        res.errors.forEach(e => errors.push(e));
        await applyChanges(this.db, formId, res.items, this.rpc);
        updated += res.items.length;
        for (const i of res.items) values.set(i.record.id!, i.values);
      }

      const changed: CalcRecord[] = [];
      for (const q of list) {
        const r = records.get(q.submission_id);
        if (r) changed.push({ ...r, submission_data: values.get(r.id!) || r.submission_data });
        if (q.is_deleted || Object.keys(q.previous || {}).length) {
          changed.push({ id: q.submission_id, form_id: formId, submission_data: { ...(r?.submission_data || {}), ...q.previous }, previous: true });
        }
      }
      const linked = await this.propagate(changed, clock, allowForm, identities);
      updated += linked.updated;
      errors.push(...linked.errors);
    }
    return { updated, errors };
  }

  /** Bring records a user is looking at up to date. Returns only the values that changed. */
  async refresh(form: any, ids: string[], timezone?: string) {
    const { plan } = await loadFormPlan(this.cache, form.id);
    const empty = { changes: {} as Record<string, Record<string, any>>, followUp: null as null | (() => Promise<unknown>) };
    if (!plan.steps.some(isShared)) return empty;
    const zone = savedTimezone(form) || (validTimezone(timezone) ? timezone! : (await this.form(form.id))?.clockZone) || 'UTC';
    const clock: CalcClock = { now: new Date(), timezone: zone };
    const allowForm = formScope(this.db, form);
    const identities = new IdentityResolver(this.db, form.organization_id);
    const records = [...(await this.read(form.id, ids)).values()];
    const source = calculateLinkedFirst(new DbSource(this.db, { cache: this.cache, allowForm }), this.db, this.cache, clock, form.id, identities, allowForm);
    const byRecord = new Map(records.map(r => [r.id!, new Set([...stepsOnOpen(plan, r.submission_data)].filter(id => isShared(plan.byId.get(id)!)))]));
    const res = await this.calculate(plan, new CalcRunner(source, clock), records, id => byRecord.get(id)!, identities);
    if (!res.items.length) return empty;
    await applyChanges(this.db, form.id, res.items, this.rpc);
    return {
      changes: Object.fromEntries(res.items.map(i => [i.record.id!, i.changes])),
      followUp: () => this.propagate(res.items.map(i => ({ ...i.record, submission_data: i.values })), clock, allowForm, identities),
    };
  }

  async hasCalculations(formId: string) {
    const { plan } = await loadFormPlan(this.cache, formId);
    return plan.steps.some(s => s.executeOn !== 'manual' && !s.info.usesUser);
  }

  /** Saved values of a record's calculated fields, or null when its form has none. */
  async calculatedValues(formId: string, submissionId: string): Promise<Record<string, any> | null> {
    const { plan } = await loadFormPlan(this.cache, formId);
    if (!plan.steps.length) return null;
    const record = (await this.read(formId, [submissionId])).get(submissionId);
    if (!record) return null;
    const targets = new Set(plan.steps.map(s => s.target));
    return Object.fromEntries(Object.entries(record.submission_data).filter(([k]) => targets.has(k)));
  }

  private propagate(changed: CalcRecord[], clock: CalcClock, allowForm: (id: string) => Promise<boolean>, identities: IdentityResolver) {
    return propagateChanges(this.db, this.cache, changed, clock,
      items => applyChanges(this.db, items[0].record.form_id!, items, this.rpc),
      { allowForm, identities, maxRecords: MAX_LINKED, maxWholeForm: MAX_WHOLE_FORM });
  }

  private async read(formId: string, ids: string[]): Promise<Map<string, CalcRecord>> {
    const out = new Map<string, CalcRecord>();
    const parts: string[][] = [];
    for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
    await mapLimit(parts, 4, async part => {
      const rows: CalcRecord[] = check(await this.db.from('form_submissions').select(RECORD_COLUMNS).eq('form_id', formId).in('id', part)) || [];
      for (const r of rows) out.set(r.id!, { ...r, submission_data: r.submission_data || {} });
    });
    return out;
  }

  private async calculate(plan: CalcPlan, runner: CalcRunner, records: CalcRecord[], start: (id: string) => Set<string>, identities: IdentityResolver) {
    const items: RecordChange[] = [];
    const errors: string[] = [];
    const all = new Set<string>();
    for (const r of records) start(r.id!).forEach(id => all.add(id));
    if (!all.size) return { items, errors };
    await runner.loadForm(plan.formId);
    const involved = withDependents(plan, all);
    try { await runner.prefetch(plan.steps.filter(s => involved.has(s.id)).map(s => s.query), records); } catch { /* each record reports its own error */ }
    await mapLimit(records, 8, async record => {
      const res = await runPlan(plan, runner, record, { start: start(record.id!), follow: isShared, identities });
      for (const x of res.results) if (x.error && !x.skipped && errors.length < 20) errors.push(`${record.submission_ref_id || record.id}: ${x.error}`);
      if (Object.keys(res.changes).length) items.push({ record, changes: res.changes, values: res.values });
    });
    return { items, errors };
  }
}

function savedTimezone(form: any): string | undefined {
  let layout = form.layout;
  if (typeof layout === 'string') { try { layout = JSON.parse(layout); } catch { layout = null; } }
  const zone = layout?.calculationSchedule?.timezone;
  return validTimezone(zone) ? zone : undefined;
}

function validTimezone(zone: unknown): boolean {
  if (typeof zone !== 'string' || !zone) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true; } catch { return false; }
}
