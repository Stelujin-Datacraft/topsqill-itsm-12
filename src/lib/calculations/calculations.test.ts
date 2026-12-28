/* eslint-disable @typescript-eslint/no-explicit-any -- Test fixtures. */
/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/calculations/calculations.test.ts
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { analyzeCalculation, calculationWarnings, CalcRunner, changingDateWindow, type CalcRecord, type CalcSource } from './core/engine';
import { toCalcField, type CalcField } from './core/fields';
import { buildPlan, isAutomatic, runPlan, stepsForChanges, stepsForWrite, stepsOnOpen } from './core/plan';
import { coerceValue } from './core/validate';
import { nextCalculationRun, readSchedule, staggeredTime } from './core/schedule';
import { GRC_FOUNDATION_CALCULATIONS, resolveCalculationQuery } from '@/lib/grc/assetScoring';

const F = randomUUID(), C = randomUUID();
const fields = new Map<string, Map<string, CalcField>>([[F, new Map()], [C, new Map()]]);
const add = (form: string, label: string, type: string, options?: any[], custom_config: any = {}) => {
  const f = toCalcField({ id: randomUUID(), form_id: form, label, field_type: type, options, custom_config });
  fields.get(form)!.set(f.id, f);
  return f;
};
const ref = (f: CalcField) => `FIELD("${f.id}")`;
const q = (target: CalcField, value: string) => `UPDATE FORM "${F}" SET ${ref(target)} = ${value} WHERE submission_id = @submission_id`;

const records: CalcRecord[] = [];
const source: CalcSource = {
  fields: async id => fields.get(id)!,
  field: async id => [...fields.values()].map(m => m.get(id)).find(Boolean),
  byIds: async (form, ids) => { return records.filter(r => r.form_id === form && ids.includes(r.id!)); },
  byRefs: async (form, refs) => { return records.filter(r => r.form_id === form && refs.includes(r.submission_ref_id!)); },
  referencing: async (form, fid, targets) => records.filter(r => r.form_id === form && (r.submission_data[fid] || []).some((x: any) => targets.some(t => t.id === x.id))),
  all: async form => records.filter(r => r.form_id === form),
};
const clock = { now: new Date('2026-12-28T20:00:00Z'), timezone: 'Asia/Kolkata' };
const runner = () => new CalcRunner(source, clock);
const rec = (data: Record<string, any>, form = F): CalcRecord => ({ id: randomUUID(), form_id: form, submission_ref_id: `R${records.length}`, submission_data: data });

const opts = [{ id: 'a', value: 'Approved', label: 'Approved' }, { id: 'p', value: 'Pending', label: 'Pending' }];
const a = add(F, 'A', 'number'), b = add(F, 'B', 'number'), c = add(F, 'C', 'number'), d = add(F, 'D', 'number');
const first = add(F, 'First', 'text'), last = add(F, 'Last', 'text'), full = add(F, 'Full', 'text');
const status = add(F, 'Status', 'select', opts);
const tags = add(F, 'Tags', 'multi-select', [{ id: 'x', value: 'X', label: 'X' }, { id: 'y', value: 'Y', label: 'Y' }]);
const access = add(F, 'Access', 'submission-access');
const due = add(F, 'Due', 'date'), left = add(F, 'Left', 'number');
const link = add(F, 'Reviews', 'cross-reference', undefined, { targetFormId: C });
const cstatus = add(C, 'Status', 'select', opts), cname = add(C, 'Name', 'text');

async function main() {
  const r = runner();
  // CONCAT with field references.
  assert.equal(await r.evaluate(q(full, `CONCAT(${ref(first)}, ' ', ${ref(last)})`), rec({ [first.id]: 'Ada', [last.id]: 'Lovelace' })), 'Ada Lovelace');

  // Dates use the configured time zone and DATEDIFF keeps its sign.
  assert.equal(r.today, '2026-12-29');
  assert.equal(await r.evaluate(q(left, `DATEDIFF(${ref(due)}, TODAY())`), rec({ [due.id]: '2026-12-27' })), -2);
  const overdue = q(status, `CASE WHEN DATEDIFF(${ref(due)}, TODAY()) < 0 THEN OPTION("${status.id}", "p") ELSE OPTION("${status.id}", "a") END`);
  assert.equal(await r.evaluate(overdue, rec({ [due.id]: '2026-12-01' })), 'Pending');
  assert.equal(await r.evaluate(q(due, `DATE_ADD(TODAY(), INTERVAL 2 DAY)`), rec({})), '2026-12-31');
  assert.deepEqual(changingDateWindow(analyzeCalculation(overdue), '2026-12-28', '2026-12-29'), { fieldId: due.id, from: '2026-12-27', to: '2026-12-30' });

  // Multiple values.
  assert.deepEqual(coerceValue(tags, await r.evaluate(q(tags, `ARRAY('X', 'Y', 'X')`), rec({}))), ['X', 'Y']);
  assert.deepEqual(await r.evaluate(q(tags, `ARRAY_REMOVE(ARRAY_APPEND(${ref(tags)}, 'Y'), 'X')`), rec({ [tags.id]: ['X'] })), ['Y']);
  const u = randomUUID(), g = randomUUID();
  assert.deepEqual(coerceValue(access, await r.evaluate(q(access, `ARRAY(USER("${u}"), GROUP("${g}"))`), rec({}))), { users: [u], groups: [g] });

  // Validation.
  assert.equal(coerceValue(a, '10'), 10);
  assert.throws(() => coerceValue(a, 'ten'), /A expects a number/);
  assert.throws(() => coerceValue(status, 'Nope'), /not an option of Status/);
  assert.throws(() => coerceValue(a, [1, 2]), /expects one value/);
  assert.equal(coerceValue(full, 5), '5');

  // Linked records.
  const k1 = rec({ [cstatus.id]: 'Approved', [cname.id]: 'One' }, C);
  const k2 = rec({ [cstatus.id]: 'Pending', [cname.id]: 'Two' }, C);
  records.push(k1, k2);
  const parent = rec({ [link.id]: [{ id: k1.id }, { id: k2.id }] });
  const rollup = q(status, `CASE WHEN (SELECT COUNT(*) FROM "${C}" WHERE LINKED("${link.id}")) > 0 AND (SELECT COUNT(*) FROM "${C}" WHERE LINKED("${link.id}") AND ${ref(cstatus)} != OPTION("${cstatus.id}", "a")) = 0 THEN OPTION("${status.id}", "a") ELSE OPTION("${status.id}", "p") END`);
  assert.equal(await r.evaluate(rollup, parent), 'Pending');
  k2.submission_data[cstatus.id] = 'Approved';
  assert.equal(await r.evaluate(rollup, parent), 'Approved');
  assert.equal(await r.evaluate(q(full, `(SELECT STRING_AGG(${ref(cname)}, ', ') FROM "${C}" WHERE LINKED("${link.id}"))`), parent), 'One, Two');
  assert.deepEqual(await r.evaluate(q(tags, `(SELECT ARRAY_AGG(${ref(cstatus)}) FROM "${C}" WHERE LINKED("${link.id}"))`), parent), ['Approved']);
  const many = q(full, `(SELECT ${ref(cname)} FROM "${C}" WHERE LINKED("${link.id}"))`);
  assert.equal(calculationWarnings(analyzeCalculation(many), full).length, 1);
  const manyValue = await r.evaluate(many, parent);
  assert.throws(() => coerceValue(full, manyValue), /returned 2/);
  assert.equal(calculationWarnings(analyzeCalculation(rollup), status).length, 0);
  // Legacy copy.
  const copy = q(full, `(SELECT ${ref(cname)} FROM "${C}" WHERE submission_ref_id = JSON_UNQUOTE(JSON_EXTRACT(${ref(link)}, '$[0].submission_ref_id')))`);
  k1.submission_ref_id = 'K1';
  assert.equal(await r.evaluate(copy, rec({ [link.id]: [{ id: k1.id, submission_ref_id: 'K1' }] })), 'One');
  assert.deepEqual(analyzeCalculation(copy).inputs, [link.id]);

  // Dependency order.
  const planFields = new Map(fields.get(F)!);
  const calc = (target: CalcField, value: string, cfg: any = {}) => {
    const f = toCalcField({ id: randomUUID(), form_id: F, label: target.label, field_type: 'query-field', custom_config: { query: q(target, value), executeOn: 'field-change', ...cfg } });
    planFields.set(f.id, f);
    return f;
  };
  const sd = calc(d, `${ref(c)} + 1`);
  const sc = calc(c, `${ref(b)} * 2`);
  const sb = calc(b, `${ref(a)} + 1`, { executeOn: 'load' });
  const plan = buildPlan(F, planFields.values());
  assert.deepEqual(plan.steps.map(s => s.id), [sb.id, sc.id, sd.id]);
  const pr = runner();
  await pr.loadForm(F);
  const start = stepsForChanges(plan, [a.id]);
  assert.deepEqual([...start], [sb.id]);
  const res = await runPlan(plan, pr, rec({ [a.id]: 1 }), { start, follow: isAutomatic });
  assert.deepEqual(res.changes, { [b.id]: 2, [c.id]: 4, [d.id]: 5 });
  assert.deepEqual([...stepsOnOpen(plan, { [b.id]: 2, [c.id]: 4, [d.id]: 5 })], [sb.id]);

  // Records written outside the form.
  assert.deepEqual([...stepsForWrite(plan, {}, { [a.id]: 1 }, false)], [sb.id]);
  assert.deepEqual([...stepsForWrite(plan, {}, { [b.id]: 1 }, false)], [sc.id]);
  assert.deepEqual([...stepsForWrite(plan, {}, { [b.id]: 1, [c.id]: 1 }, false)], [sd.id], 'a result saved with its input is kept');
  assert.deepEqual([...stepsForWrite(plan, {}, { [b.id]: 2, [c.id]: 1 }, false)], [sd.id, sc.id].sort((x, y) => plan.steps.findIndex(s => s.id === x) - plan.steps.findIndex(s => s.id === y)));
  assert.deepEqual([...stepsForWrite(plan, {}, { [full.id]: 1 }, false)], []);
  assert.deepEqual(new Set(stepsForWrite(plan, { [d.id]: 9 }, {}, true)), new Set([sb.id, sc.id]));

  // A failure stops its dependents.
  planFields.delete(sb.id);
  const bad = calc(b, `'oops'`, { executeOn: 'load' });
  const plan2 = buildPlan(F, planFields.values());
  const res2 = await runPlan(plan2, pr, rec({ [b.id]: 7 }), { start: new Set([bad.id]), follow: isAutomatic });
  assert.equal(res2.values[b.id], 7);
  assert.equal(res2.results.filter(x => x.skipped).length, 2);

  // Cycles are reported and skipped.
  calc(a, `${ref(d)} + 1`);
  planFields.delete(bad.id);
  calc(b, `${ref(a)} + 1`);
  const plan3 = buildPlan(F, planFields.values());
  assert.equal(plan3.cycles.length, 1);
  assert.equal(plan3.steps.length, 0);

  // Schedules.
  assert.equal(readSchedule({ columns: 1 }, F).enabled, false);
  assert.match(staggeredTime(F), /^0[1-3]:\d{2}$/);
  const after = new Date('2026-12-28T00:00:00Z');
  assert.equal(nextCalculationRun({ frequency: 'daily', time: '02:00', timezone: 'UTC' }, after).toISOString(), '2026-12-28T02:00:00.000Z');
  assert.equal(nextCalculationRun({ frequency: 'weekly', dayOfWeek: 0, time: '02:00', timezone: 'UTC' }, after).toISOString(), '2027-01-03T02:00:00.000Z');
  assert.equal(nextCalculationRun({ frequency: 'monthly', dayOfMonth: 31, time: '02:00', timezone: 'UTC' }, new Date('2027-02-01T00:00:00Z')).toISOString(), '2027-02-28T02:00:00.000Z');
  assert.equal(nextCalculationRun({ frequency: 'daily', time: '02:00', timezone: 'Asia/Kolkata' }, after).toISOString(), '2026-12-28T20:30:00.000Z');

  // Existing asset scoring calculations run on the new engine.
  const ids = new Map<string, string>();
  const id = (k: string) => { if (!ids.has(k)) ids.set(k, randomUUID()); return ids.get(k)!; };
  for (const calcDef of GRC_FOUNDATION_CALCULATIONS) {
    const sql = resolveCalculationQuery(calcDef.query, { formId: r0 => id(`form:${r0 || calcDef.formReferenceId}`), fieldId: (k, f0) => id(`${f0 || calcDef.formReferenceId}:${k}`) })!;
    assert.ok(analyzeCalculation(sql), calcDef.key);
  }

  // Speed of local calculations.
  const fast = q(b, `${ref(a)} * 2 + 1`);
  const fr = runner();
  const compiled = await fr.prepare(fast);
  const t0 = performance.now();
  const sample = rec({ [a.id]: 3 });
  for (let i = 0; i < 100000; i++) fr.evaluateLocal(fast, sample, compiled);
  console.log(`100000 local calculations in ${Math.round(performance.now() - t0)}ms`);
  console.log('calculations tests passed');
}
main().catch(err => { console.error(err); process.exit(1); });
