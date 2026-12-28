/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { backend as supabase } from '@/services/api';
import { CalcRunner, narrowOf, tryAnalyze, type CalcClock, type CalcRecord } from './core/engine';
import { parseSelect, UUID_RE, type Select } from './core/parser';
import { reverseFieldOf, toCalcField, type CalcField } from './core/fields';
import { IdentityResolver } from './core/identities';
import { calculateLinkedFirst, clearDependencyCache, loadFormPlan, propagateChanges, type WriteChanges } from './core/linked';
import { isAutomatic, isCalculationQuery, runPlan } from './core/plan';
import { serverRecalculates } from './server';
import { DbSource, FieldCache, mapLimit, RECORD_COLUMNS } from './core/source';
import { coerceValue } from './core/validate';
import { isBlank, refIds, sameValue, text } from './core/values';

export const db: any = supabase;
export const fieldCache = new FieldCache(db, 60_000);
let identities = new IdentityResolver(db);
let identitiesAt = Date.now();

export function identityResolver(): IdentityResolver {
  if (Date.now() - identitiesAt > 120_000) { identities = new IdentityResolver(db); identitiesAt = Date.now(); }
  return identities;
}

let user: { at: number; p: Promise<{ id?: string; email?: string }> } | null = null;
let scope = '';

db.auth.onAuthStateChange?.((_event: string, session: any) => {
  const next = session?.user?.id || '';
  if (next === scope) return;
  scope = next;
  user = null;
  clearCalculationCaches();
});

export function currentUser(): Promise<{ id?: string; email?: string }> {
  if (user && Date.now() - user.at < 60_000) return user.p;
  const p = (async () => {
    const { data } = await db.auth.getSession();
    const u = data?.session?.user;
    const next = u?.id || '';
    if (next !== scope) { scope = next; clearCalculationCaches(); }
    return { id: u?.id, email: u?.email };
  })();
  user = { at: Date.now(), p };
  return p;
}

export async function browserClock(needsUser = false, timezone?: string): Promise<CalcClock> {
  const u = needsUser ? await currentUser() : {};
  return { now: new Date(), timezone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', userId: u.id, userEmail: u.email };
}

export function toCalcFields(formId: string, fields: any[]): Map<string, CalcField> {
  return new Map(fields.filter(f => f?.id).map(f => [f.id, toCalcField(f, formId)]));
}

export function newSource(formId: string, clock: CalcClock): DbSource {
  return calculateLinkedFirst(new DbSource(db, { cache: fieldCache }), db, fieldCache, clock, formId, identityResolver());
}

/** Write changed values of one record in a single update. */
export async function writeChanges(id: string, formId: string, changes: Record<string, any>, base?: Record<string, any>) {
  let data = base;
  if (!data) {
    const { data: row, error } = await db.from('form_submissions').select('submission_data').eq('id', id).eq('form_id', formId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return;
    data = row.submission_data || {};
  }
  const { error } = await db.from('form_submissions').update({ submission_data: { ...data, ...changes } }).eq('id', id).eq('form_id', formId);
  if (error) throw new Error(error.message);
  invalidateRecords();
}

const saveAll: WriteChanges = async items => {
  await mapLimit(items, 8, i => writeChanges(i.record.id!, i.record.form_id!, {}, i.values));
};

/** Refresh records that depend on a saved record. Runs in the background. */
export function notifyRecordChanged(record: CalcRecord, previous?: Record<string, any>) {
  const changed: CalcRecord[] = [record];
  if (previous) changed.push({ ...record, submission_data: previous, previous: true });
  propagate(changed);
}

/** Refresh records that depend on records that were deleted. */
export function notifyRecordsDeleted(rows: unknown) {
  propagate(asRecords(rows).map(r => ({ ...r, previous: true })));
}

function asRecords(rows: unknown): CalcRecord[] {
  const list = Array.isArray(rows) ? rows : rows ? [rows] : [];
  return list.filter((r: any) => r?.id && r?.form_id).map((r: any) => ({ ...r, submission_data: r.submission_data || {} }));
}

function propagate(changed: CalcRecord[]) {
  invalidateRecords();
  if (!changed.length) return;
  void (async () => {
    try {
      if (await serverRecalculates()) return;
      const clock = await browserClock();
      const res = await propagateChanges(db, fieldCache, changed, clock,
        saveAll,
        { identities: identityResolver() });
      if (res.errors.length) console.warn('Linked calculations:', res.errors);
    } catch (err) {
      console.warn('Linked calculations could not be refreshed:', err);
    }
  })();
}

/* ---------- Short-lived record cache for SELECT queries ---------- */

const recordCache = new Map<string, { at: number; p: Promise<any> }>();
const RECORD_TTL = 5_000;

export function cachedRead<T>(key: string, load: () => Promise<T>, ttl = RECORD_TTL): Promise<T> {
  const k = `${scope}|${key}`;
  const hit = recordCache.get(k);
  if (hit && Date.now() - hit.at < ttl) return hit.p;
  if (recordCache.size > 200) recordCache.clear();
  const p = load();
  recordCache.set(k, { at: Date.now(), p });
  p.catch(() => recordCache.delete(k));
  return p;
}

export function invalidateRecords() { recordCache.clear(); }

export function clearCalculationCaches() {
  fieldCache.clear();
  clearDependencyCache();
  recordCache.clear();
  identities = new IdentityResolver(db);
}

export function canCalculate(sql: string): boolean {
  return isCalculationQuery(sql) && !!tryAnalyze(sql);
}

/** Calculate one query for a record without saving anything. */
export async function previewCalculation(sql: string, formId: string, submissionId?: string, values: Record<string, any> = {}, fields?: Map<string, CalcField>) {
  const info = tryAnalyze(sql)!;
  if (fields) fieldCache.set(formId, fields);
  const clock = await browserClock(info.usesUser);
  const source = newSource(formId, clock);
  let rec: CalcRecord = { form_id: formId, submission_data: { ...values } };
  if (submissionId) {
    const { data, error } = await db.from('form_submissions').select(RECORD_COLUMNS).eq('id', submissionId).eq('form_id', formId).maybeSingle();
    if (error) throw new Error(error.message);
    if (data) rec = { ...data, submission_data: { ...(data.submission_data || {}), ...values } };
  }
  const runner = new CalcRunner(source, clock);
  await runner.prefetch([sql], [rec]);
  const field = runner.field(info.calc.fieldId);
  const raw = await runner.evaluate(sql, rec);
  const previous = rec.submission_data[info.calc.fieldId];
  let value = coerceValue(field, raw, previous);
  if (!sameValue(previous, value)) value = await identityResolver().check(field, value);
  return { fieldId: info.calc.fieldId, label: field?.label || 'Calculated value', value, display: displayValue(value), record: rec };
}

export function displayValue(v: any): any {
  if (v === null || v === undefined) return null;
  return typeof v === 'object' ? text(v) : v;
}

/** After records are edited outside the form, refresh their calculations and the records that depend on them. */
export function notifyRecordsEdited(ids: string[], previous: Record<string, Record<string, any>> = {}) {
  invalidateRecords();
  if (!ids.length) return;
  void (async () => {
    try {
      if (await serverRecalculates()) return;
      const records: CalcRecord[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await db.from('form_submissions').select(RECORD_COLUMNS).in('id', ids.slice(i, i + 100));
        if (error) throw new Error(error.message);
        records.push(...asRecords(data));
      }
      await recalculate(records, previous);
    } catch (err) {
      console.warn('Calculations could not be refreshed:', err);
    }
  })();
}

/** Calculate records that were just written outside the form, using the rows the write returned. */
export function notifyRecordsWritten(rows: unknown) {
  invalidateRecords();
  const records = asRecords(rows);
  if (!records.length) return;
  void recalculate(records, {}).catch(err => console.warn('Calculations could not be refreshed:', err));
}

async function recalculate(records: CalcRecord[], previous: Record<string, Record<string, any>>) {
  if (await serverRecalculates()) return;
  const clock = await browserClock();
  const changed: CalcRecord[] = [];
  const byForm = new Map<string, CalcRecord[]>();
  for (const r of records) { const l = byForm.get(r.form_id!); if (l) l.push(r); else byForm.set(r.form_id!, [r]); }
  for (const [formId, list] of byForm) {
    const { plan } = await loadFormPlan(fieldCache, formId);
    const steps = plan.steps.filter(s => isAutomatic(s) && !s.info.usesUser);
    const runner = new CalcRunner(new DbSource(db, { cache: fieldCache }), clock);
    if (steps.length) {
      await runner.loadForm(formId);
      await runner.prefetch(steps.map(s => s.query), list);
    }
    for (const r of list) {
      const before = previous[r.id!];
      let values = r.submission_data || {};
      if (steps.length) {
        const keys = before ? new Set(Object.keys({ ...before, ...values }).filter(k => !sameValue(before[k], values[k]))) : null;
        const start = new Set(steps.filter(s => !keys || s.inputs.some(i => keys.has(i))).map(s => s.id));
        if (start.size) {
          const res = await runPlan(plan, runner, r, { start, follow: s => isAutomatic(s) && !s.info.usesUser, identities: identityResolver() });
          if (Object.keys(res.changes).length) {
            values = res.values;
            await writeChanges(r.id!, formId, {}, values);
          }
        }
      }
      changed.push({ ...r, submission_data: values });
      if (before) changed.push({ ...r, submission_data: before, previous: true });
    }
  }
  await propagateChanges(db, fieldCache, changed, clock,
    saveAll, { identities: identityResolver() });
}

/** Fetch only the records a SELECT can match, and share recent reads between queries. */
export async function loadSelectRecords(sql: string, formId: string, current?: CalcRecord): Promise<{ data: any[] | null; error: any }> {
  const read = (key: string, build: () => any) => cachedRead(`${formId}|${key}`, async () => {
    const res = await build();
    if (res.error) throw new Error(res.error.message);
    return res.data || [];
  });
  const base = () => db.from('form_submissions').select(RECORD_COLUMNS).eq('form_id', formId);
  const byKeys = async (column: 'id' | 'submission_ref_id', keys: string[]) => {
    const sorted = [...keys].sort();
    const parts: string[][] = [];
    for (let i = 0; i < sorted.length; i += 100) parts.push(sorted.slice(i, i + 100));
    const rows = await Promise.all(parts.map(p => read(`${column}:${p.join(',')}`, () => base().in(column, p))));
    return rows.flat();
  };
  try {
    let q: Select | null = null;
    try { q = parseSelect(sql); } catch { q = null; }
    const narrow = q && q.formId === formId ? narrowOf(q) : null;
    if (narrow?.kind === 'key' && narrow.expr.k === 'lit' && !isBlank(narrow.expr.v)) {
      const v = String(narrow.expr.v);
      return { data: await byKeys(UUID_RE.test(v) ? 'id' : 'submission_ref_id', [v]), error: null };
    }
    if (narrow?.kind === 'linked' && current) {
      const fields = await fieldCache.get(current.form_id!);
      const reverse = reverseFieldOf(fields.get(narrow.id));
      if (reverse) {
        if (!current.id) return { data: [], error: null };
        const data = await cachedRead(`${formId}|rev:${reverse}:${current.id}`, async () => {
          const { data, error } = await base().contains('submission_data', { [reverse]: [{ id: current.id }] }).limit(1000);
          if (error) throw new Error(error.message);
          return data || [];
        });
        return { data, error: null };
      }
      const { ids, refs } = refIds(current.submission_data[narrow.id]);
      const [a, b] = await Promise.all([byKeys('id', ids), byKeys('submission_ref_id', refs)]);
      return { data: [...a, ...b], error: null };
    }
    return { data: await read('all', () => base()), error: null };
  } catch (err) {
    return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
  }
}
