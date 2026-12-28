/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/update-subqueries.test.ts
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FieldDefinition, FormDefinition } from '@/services/schemaCache';
import { QUERY_SYSTEM_COLUMNS } from '@/lib/field-query-scope';
import { buildQueryNameCatalog, readableQuery, resolveQueryNames } from '@/lib/query-names';
import { findSubqueries, substituteSubqueries, usesUpdateSubqueries } from '@/lib/update-subqueries';
import { parseUpdateFormQuery } from '@/services/sqlUpdateFormParser';
import { evaluateSubqueryValue, evaluateUpdateFormula } from '@/services/sqlRowExpressions';

const field = (label: string, type = 'text', options?: unknown[]): FieldDefinition => ({ id: randomUUID(), label, type, options });
const form = (name: string, fields: FieldDefinition[]): FormDefinition =>
  ({ id: randomUUID(), name, fields: Object.fromEntries(fields.map(f => [f.id, f])), systemColumns: QUERY_SYSTEM_COLUMNS });
const opts = [{ id: 'opt-approved', value: 'Approved', label: 'Approved' }, { id: 'opt-pending', value: 'Pending', label: 'Pending' }];

const parentStatus = field('Status', 'select', opts);
const xref = field('Reviews', 'cross-reference');
const childStatus = field('Status', 'select', opts);
const parent = form('Request', [parentStatus, xref]);
const child = form('Review', [childStatus]);
const catalog = buildQueryNameCatalog({ forms: { [parent.id]: parent, [child.id]: child }, currentFormId: parent.id });

const named = `UPDATE FORM "Request"
SET FIELD("Status") = CASE
  WHEN (SELECT COUNT(*) FROM "Review" WHERE LINKED("Reviews")) > 0
   AND (SELECT COUNT(*) FROM "Review" WHERE LINKED("Reviews") AND FIELD("Status") != OPTION("Status", "Approved")) = 0
  THEN OPTION("Status", "Approved")
  ELSE OPTION("Status", "Pending")
END
WHERE submission_id = @submission_id`;
const stored = resolveQueryNames(named, catalog);
assert.ok(stored.startsWith(`UPDATE FORM "${parent.id}"\nSET FIELD("${parentStatus.id}")`));
assert.ok(stored.includes(`FIELD("${childStatus.id}") != OPTION("${childStatus.id}", "opt-approved")`));
assert.ok(stored.includes(`THEN OPTION("${parentStatus.id}", "opt-approved")`));
assert.equal(readableQuery(stored, catalog), named);

const parsed = parseUpdateFormQuery(stored);
assert.deepEqual(parsed.errors, []);
const expr = parsed.sql!.split('||')[4];
assert.ok(expr.startsWith('SUBQUERIES::'));
const body = expr.slice(12);
const subs = findSubqueries(body);
assert.equal(subs.length, 2);

const run = (total: number, open: number) => {
  const { expr: e, values } = substituteSubqueries(body, subs, [{ rows: [[total]] }, { rows: [[open]] }]);
  return evaluateUpdateFormula(e.replace(/OPTION\("[^"]+", "opt-approved"\)/g, "'Approved'").replace(/OPTION\("[^"]+", "opt-pending"\)/g, "'Pending'"), values, true);
};
assert.equal(run(3, 0), 'Approved');
assert.equal(run(3, 1), 'Pending');
assert.equal(run(0, 0), 'Pending');

const exists = `CASE WHEN EXISTS (SELECT * FROM "${child.id}") AND NOT EXISTS (SELECT * FROM "${child.id}" WHERE FIELD("${childStatus.id}") = 'x)') THEN 'Yes' ELSE 'No' END`;
const es = findSubqueries(exists);
assert.deepEqual(es.map(s => s.exists), ['exists', 'not-exists']);
assert.equal(evaluateUpdateFormula(substituteSubqueries(exists, es, [{ rows: [[1]] }, { rows: [] }]).expr, {}, true), 'Yes');

const empty = `(SELECT COUNT(*) FROM "${child.id}")`;
assert.equal(substituteSubqueries(empty, findSubqueries(empty), [{ rows: [] }]).values.__subquery_0, 0);

const vals = { __subquery_0: 3, __subquery_1: 2, __subquery_2: null };
assert.equal(evaluateSubqueryValue('FIELD("__subquery_0") + FIELD("__subquery_1")', vals), 5);
assert.equal(evaluateSubqueryValue('ROUND(FIELD("__subquery_0") / FIELD("__subquery_1"), 1)', vals), 1.5);
assert.equal(evaluateSubqueryValue('COALESCE(FIELD("__subquery_2"), 0)', vals), 0);
assert.equal(evaluateSubqueryValue(`IF(FIELD("__subquery_0") > 1, 'Many', 'Few')`, vals), 'Many');
assert.equal(evaluateSubqueryValue('true', vals), true);
assert.equal(evaluateUpdateFormula(`CASE WHEN FIELD("__subquery_0") IS NOT NULL THEN 'a' ELSE 'b' END`, vals, true), 'a');
assert.equal(evaluateUpdateFormula(`CASE WHEN FIELD("__subquery_0") IN (1, 3) THEN COALESCE(FIELD("__subquery_2"), 7) ELSE 0 END`, vals, true), 7);

assert.equal(usesUpdateSubqueries(`(SELECT FIELD("${childStatus.id}") FROM "${child.id}" WHERE submission_ref_id = JSON_UNQUOTE(JSON_EXTRACT(FIELD("${xref.id}"), '$[0].submission_ref_id')))`), false);
assert.equal(usesUpdateSubqueries(`CASE WHEN FIELD("${parentStatus.id}") = 'a' THEN 1 ELSE 0 END`), false);

console.log('update-subqueries tests passed');
