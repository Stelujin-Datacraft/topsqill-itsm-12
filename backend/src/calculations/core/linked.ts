// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { CalcRunner, type CalcClock, type CalcRecord } from './engine';
import type { IdentityResolver } from './identities';
import { reverseFieldOf, toCalcField, type CalcField } from './fields';
import { buildPlan, isAutomatic, runPlan, withDependents, type CalcPlan, type CalcStep } from './plan';
import { DbSource, FIELD_COLUMNS, FieldCache, findReferencing, mapLimit } from './source';
import { refIds } from './values';

export interface FormPlan { plan: CalcPlan; fields: Map<string, CalcField> }

export async function loadFormPlan(cache: FieldCache, formId: string): Promise<FormPlan> {
  const fields = await cache.get(formId);
  return { fields, plan: buildPlan(formId, fields.values()) };
}

/** A way that records of `parentFormId` read records of `childFormId`. */
interface Dependency {
  parentFormId: string;
  /** Cross-reference on the parent pointing at the child. */
  forward?: string;
  /** Cross-reference on the child pointing at the parent. */
  backward?: string;
  steps: string[];
}

const dependencyCache = new Map<string, { at: number; p: Promise<Dependency[]> }>();

export function clearDependencyCache() { dependencyCache.clear(); }

/** Find forms whose calculations are set to refresh when a linked record of this form changes. */
export function dependenciesOf(db: any, cache: FieldCache, childFormId: string): Promise<Dependency[]> {
  const hit = dependencyCache.get(childFormId);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = (async () => {
    const { data: form, error: formError } = await db.from('forms').select('id, project_id, organization_id').eq('id', childFormId).maybeSingle();
    if (formError) throw new Error(formError.message);
    if (!form) return [];
    let scope = db.from('forms').select('id');
    scope = form.project_id ? scope.eq('project_id', form.project_id) : scope.eq('organization_id', form.organization_id);
    const { data: siblings, error: sibError } = await scope.limit(1000);
    if (sibError) throw new Error(sibError.message);
    const formIds: string[] = (siblings || []).map((f: any) => f.id).filter((id: string) => id !== childFormId);
    const candidates = new Set<string>();
    const parts: string[][] = [];
    for (let i = 0; i < formIds.length; i += 100) parts.push(formIds.slice(i, i + 100));
    await mapLimit(parts, 4, async part => {
      const { data, error } = await db.from('form_fields').select(FIELD_COLUMNS).eq('field_type', 'query-field').in('form_id', part).limit(1000);
      if (error) throw new Error(error.message);
      for (const r of data || []) {
        const f = toCalcField(r);
        if (f.config.executeOn === 'linked-change' && String(f.config.query || '').includes(childFormId)) candidates.add(f.formId);
      }
    });

    const deps: Dependency[] = [];
    await mapLimit([...candidates], 4, async parentFormId => {
      const { plan, fields } = await loadFormPlan(cache, parentFormId);
      const byLink = new Map<string, Dependency>();
      for (const s of plan.steps) {
        if (s.executeOn !== 'linked-change') continue;
        for (const { fieldId: linkId, formId } of s.info.links) {
          const link = fields.get(linkId);
          if (!link || formId !== childFormId) continue;
          let d = byLink.get(linkId);
          if (!d) {
            const rev = reverseFieldOf(link);
            d = rev ? { parentFormId, backward: rev, steps: [] } : { parentFormId, forward: linkId, steps: [] };
            byLink.set(linkId, d);
          }
          d.steps.push(s.id);
        }
      }
      deps.push(...byLink.values());
    });
    return deps;
  })();
  dependencyCache.set(childFormId, { at: Date.now(), p });
  p.catch(() => dependencyCache.delete(childFormId));
  return p;
}

export type WriteChanges = (record: CalcRecord, changes: Record<string, any>, values: Record<string, any>) => Promise<void>;

/**
 * Recalculate records that depend on the changed ones. Each level finishes before the next,
 * so a grandparent always reads the updated parent.
 */
export async function propagateChanges(
  db: any, cache: FieldCache, changed: CalcRecord[], clock: CalcClock, write: WriteChanges,
  opts: { maxDepth?: number; maxRecords?: number; allowForm?: (formId: string) => Promise<boolean>; identities?: IdentityResolver } = {},
): Promise<{ updated: number; errors: string[] }> {
  const maxDepth = opts.maxDepth ?? 5, maxRecords = opts.maxRecords ?? 500;
  const errors: string[] = [];
  let updated = 0;
  const seen = new Set<string>();
  let frontier = changed;

  for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
    const byForm = new Map<string, CalcRecord[]>();
    for (const r of frontier) { const l = byForm.get(r.form_id!); if (l) l.push(r); else byForm.set(r.form_id!, [r]); }
    const work = new Map<string, { records: Map<string, CalcRecord>; steps: Set<string> }>();
    const add = (formId: string, records: CalcRecord[], steps: string[]) => {
      let w = work.get(formId);
      if (!w) work.set(formId, w = { records: new Map(), steps: new Set() });
      steps.forEach(s => w!.steps.add(s));
      records.forEach(r => { if (!seen.has(r.id!)) w!.records.set(r.id!, r); });
    };
    const source = new DbSource(db, { cache, allowForm: opts.allowForm });
    for (const r of frontier) if (!r.previous) source.remember(r);

    for (const [childFormId, children] of byForm) {
      for (const d of await dependenciesOf(db, cache, childFormId)) {
        if (opts.allowForm && !(await opts.allowForm(d.parentFormId))) continue;
        if (d.forward) {
          add(d.parentFormId, await findReferencing(db, d.parentFormId, d.forward, [...new Set(children.map(c => c.id!))]), d.steps);
        } else if (d.backward) {
          const ids = new Set<string>();
          for (const c of children) refIds(c.submission_data[d.backward]).ids.forEach(i => ids.add(i));
          if (ids.size) add(d.parentFormId, await source.byIds(d.parentFormId, [...ids]), d.steps);
        }
      }
    }

    const next: CalcRecord[] = [];
    for (const [formId, w] of work) {
      const records = [...w.records.values()].slice(0, maxRecords);
      if (!records.length) continue;
      const { plan } = await loadFormPlan(cache, formId);
      const runner = new CalcRunner(source, clock);
      await runner.loadForm(formId);
      const involved = withDependents(plan, w.steps);
      await runner.prefetch(plan.steps.filter(s => involved.has(s.id)).map(s => s.query), records);
      const usable = (s: CalcStep) => !s.info.usesUser || !!clock.userId;
      const start = new Set([...w.steps].filter(id => usable(plan.byId.get(id)!)));
      await mapLimit(records, 8, async r => {
        seen.add(r.id!);
        const res = await runPlan(plan, runner, r, { start, follow: s => isAutomatic(s) && usable(s), identities: opts.identities });
        for (const x of res.results) if (x.error && !x.skipped && errors.length < 20) errors.push(`${r.submission_ref_id || r.id}: ${x.error}`);
        if (!Object.keys(res.changes).length) return;
        await write(r, res.changes, res.values);
        updated++;
        next.push({ ...r, submission_data: res.values });
      });
    }
    frontier = next;
  }
  return { updated, errors };
}

/**
 * Calculate linked records in memory before a parent reads them, so the parent uses current values.
 * Only forms with automatic calculations are touched, and each form is visited once.
 */
export function calculateLinkedFirst(source: DbSource, db: any, cache: FieldCache, clock: CalcClock, rootFormId: string, identities?: IdentityResolver) {
  const attach = (src: DbSource, path: Set<string>) => {
    if (path.size > 3) return;
    src.prepareRecords = async (formId, records) => {
      if (path.has(formId)) return;
      const { plan } = await loadFormPlan(cache, formId);
      const usable = (s: CalcStep) => !s.info.usesUser || !!clock.userId;
      const start = new Set(plan.steps.filter(s => (s.executeOn === 'load' || s.executeOn === 'linked-change') && usable(s)).map(s => s.id));
      if (!start.size) return;
      const inner = new DbSource(db, { cache });
      attach(inner, new Set([...path, formId]));
      const runner = new CalcRunner(inner, clock);
      await runner.loadForm(formId);
      const involved = withDependents(plan, start);
      await runner.prefetch(plan.steps.filter(s => involved.has(s.id)).map(s => s.query), records);
      await mapLimit(records, 8, async r => {
        const res = await runPlan(plan, runner, r, { start, follow: s => isAutomatic(s) && usable(s), identities });
        r.submission_data = res.values;
      });
    };
  };
  attach(source, new Set([rootFormId]));
  return source;
}
