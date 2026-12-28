// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import type { CalcRecord, CalcSource } from './engine';
import { toCalcField, type CalcField } from './fields';
import { refIds } from './values';

export const RECORD_COLUMNS = 'id, form_id, submission_ref_id, submitted_by, submitted_at, approval_status, submission_data';
export const FIELD_COLUMNS = 'id, form_id, field_type, label, options, custom_config, field_order';

function check<T>(res: { data: T; error: any }): T {
  if (res.error) throw new Error(res.error.message || String(res.error));
  return res.data;
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const chunk = <T>(a: T[], n: number): T[][] => { const r: T[][] = []; for (let i = 0; i < a.length; i += n) r.push(a.slice(i, i + n)); return r; };

/** Caches form fields across runs for a short time. */
export class FieldCache {
  private forms = new Map<string, { at: number; p: Promise<Map<string, CalcField>> }>();
  constructor(private db: any, private ttl = 60_000) {}

  get(formId: string): Promise<Map<string, CalcField>> {
    const hit = this.forms.get(formId);
    if (hit && Date.now() - hit.at < this.ttl) return hit.p;
    const p = (async () => {
      const rows: any[] = check(await this.db.from('form_fields').select(FIELD_COLUMNS).eq('form_id', formId).order('field_order')) || [];
      return new Map(rows.map(r => [r.id, toCalcField(r, formId)]));
    })();
    this.forms.set(formId, { at: Date.now(), p });
    p.catch(() => this.forms.delete(formId));
    return p;
  }
  set(formId: string, fields: Map<string, CalcField>) { this.forms.set(formId, { at: Date.now(), p: Promise.resolve(fields) }); }
  clear(formId?: string) { if (formId) this.forms.delete(formId); else this.forms.clear(); }
}

export interface SourceOptions {
  cache?: FieldCache;
  /** Most records read when a subquery scans a whole form. */
  scanLimit?: number;
  /** Restrict which forms may be read. */
  allowForm?: (formId: string) => Promise<boolean>;
}

/** Reads records for one calculation run and remembers what it has read. */
export class DbSource implements CalcSource {
  readonly cache: FieldCache;
  private ids = new Map<string, CalcRecord | null>();
  private refs = new Map<string, CalcRecord | null>();
  private pendingIds = new Map<string, Promise<void>>();
  private whole = new Map<string, Promise<CalcRecord[]>>();
  private reverse = new Map<string, Map<string, CalcRecord[]>>();
  private reversePending = new Map<string, Promise<void>>();
  private allowed = new Map<string, Promise<void>>();
  private scanLimit: number;
  requests = 0;

  constructor(private db: any, private opts: SourceOptions = {}) {
    this.cache = opts.cache || new FieldCache(db);
    this.scanLimit = opts.scanLimit ?? 20000;
  }

  private allow(formId: string): Promise<void> {
    if (!this.opts.allowForm) return Promise.resolve();
    let p = this.allowed.get(formId);
    if (!p) {
      p = this.opts.allowForm(formId).then(ok => { if (!ok) throw new Error('This calculation reads a form outside its project'); });
      this.allowed.set(formId, p);
    }
    return p;
  }

  async fields(formId: string) { await this.allow(formId); return this.cache.get(formId); }

  async field(id: string) {
    const row: any = check(await this.db.from('form_fields').select(FIELD_COLUMNS).eq('id', id).maybeSingle());
    if (!row) return undefined;
    await this.allow(row.form_id);
    return toCalcField(row);
  }

  /** Optionally bring linked records up to date before they are read. */
  prepareRecords?: (formId: string, records: CalcRecord[]) => Promise<void>;

  private async accept(formId: string, rows: CalcRecord[]) {
    for (const r of rows) if (!r.submission_data) r.submission_data = {};
    if (this.prepareRecords && rows.length) await this.prepareRecords(formId, rows);
    rows.forEach(r => this.remember(r));
  }

  remember(r: CalcRecord) {
    if (!r.submission_data) r.submission_data = {};
    if (r.id) this.ids.set(r.id, r);
    if (r.submission_ref_id) this.refs.set(`${r.form_id}|${r.submission_ref_id}`, r);
  }

  private async lookup(formId: string, column: 'id' | 'submission_ref_id', keys: string[]): Promise<CalcRecord[]> {
    await this.allow(formId);
    const store = column === 'id' ? this.ids : this.refs;
    const key = (k: string) => (column === 'id' ? k : `${formId}|${k}`);
    const whole = this.whole.get(formId);
    if (whole) await whole;
    const missing: string[] = [];
    const waits = new Set<Promise<void>>();
    for (const k of keys) {
      const sk = key(k);
      if (store.has(sk)) continue;
      if (whole) { store.set(sk, null); continue; }
      const p = this.pendingIds.get(sk);
      if (p) waits.add(p); else missing.push(k);
    }
    if (missing.length) {
      const p = mapLimit(chunk([...new Set(missing)], 100), 4, async part => {
        this.requests++;
        const rows: CalcRecord[] = check(await this.db.from('form_submissions').select(RECORD_COLUMNS).eq('form_id', formId).in(column, part)) || [];
        await this.accept(formId, rows);
        for (const k of part) if (!store.has(key(k))) store.set(key(k), null);
      }).then(() => undefined).finally(() => missing.forEach(k => this.pendingIds.delete(key(k))));
      missing.forEach(k => this.pendingIds.set(key(k), p));
      waits.add(p);
    }
    if (waits.size) await Promise.all(waits);
    const out: CalcRecord[] = [];
    for (const k of keys) { const r = store.get(key(k)); if (r && (!r.form_id || r.form_id === formId)) out.push(r); }
    return out;
  }

  byIds(formId: string, ids: string[]) { return this.lookup(formId, 'id', ids); }
  byRefs(formId: string, refs: string[]) { return this.lookup(formId, 'submission_ref_id', refs); }

  all(formId: string): Promise<CalcRecord[]> {
    let p = this.whole.get(formId);
    if (!p) {
      p = (async () => {
        await this.allow(formId);
        const out: CalcRecord[] = [];
        let after = '';
        for (;;) {
          let q = this.db.from('form_submissions').select(RECORD_COLUMNS).eq('form_id', formId);
          if (after) q = q.gt('id', after);
          this.requests++;
          const rows: CalcRecord[] = check(await q.order('id').limit(1000)) || [];
          for (const r of rows) { this.remember(r); out.push(r); }
          if (rows.length < 1000) break;
          if (out.length >= this.scanLimit) throw new Error(`This query reads more than ${this.scanLimit} records. Use LINKED() to limit it to linked records.`);
          after = rows[rows.length - 1].id!;
        }
        return out;
      })();
      this.whole.set(formId, p);
      p.catch(() => this.whole.delete(formId));
    }
    return p;
  }

  async referencing(formId: string, fieldId: string, targets: CalcRecord[]): Promise<CalcRecord[]> {
    await this.allow(formId);
    const scope = `${formId}|${fieldId}`;
    let index = this.reverse.get(scope);
    if (!index) this.reverse.set(scope, index = new Map());
    const idx = index;
    const ids = targets.map(t => t.id).filter((x): x is string => !!x);
    const waits = new Set<Promise<void>>();
    const missing: string[] = [];
    for (const id of ids) {
      if (idx.has(id)) continue;
      const p = this.reversePending.get(scope + id);
      if (p) waits.add(p); else missing.push(id);
    }
    if (missing.length) {
      const p = (async () => {
        const found = await findReferencing(this.db, formId, fieldId, missing, () => this.requests++);
        const fresh = new Set(missing);
        for (const id of missing) idx.set(id, []);
        await this.accept(formId, found);
        for (const r of found) {
          for (const t of refIds(r.submission_data[fieldId]).ids) if (fresh.has(t)) idx.get(t)!.push(r);
        }
      })().finally(() => missing.forEach(id => this.reversePending.delete(scope + id)));
      missing.forEach(id => this.reversePending.set(scope + id, p));
      waits.add(p);
    }
    if (waits.size) await Promise.all(waits);
    const out = new Set<CalcRecord>();
    for (const id of ids) idx.get(id)?.forEach(r => out.add(r));
    return [...out];
  }
}

/** Find records whose cross-reference field contains any of the given record ids, using the JSON index. */
export async function findReferencing(db: any, formId: string, fieldId: string, ids: string[], onRequest?: () => void): Promise<CalcRecord[]> {
  const out = new Map<string, CalcRecord>();
  await mapLimit(chunk(ids, 20), 4, async part => {
    const expr = part.map(id => `submission_data.cs.${JSON.stringify(JSON.stringify({ [fieldId]: [{ id }] }))}`).join(',');
    let after = '';
    for (;;) {
      let q = db.from('form_submissions').select(RECORD_COLUMNS).eq('form_id', formId).or(expr);
      if (after) q = q.gt('id', after);
      onRequest?.();
      const rows: CalcRecord[] = check(await q.order('id').limit(1000)) || [];
      rows.forEach(r => out.set(r.id!, r));
      if (rows.length < 1000) break;
      after = rows[rows.length - 1].id!;
    }
  });
  return [...out.values()];
}
