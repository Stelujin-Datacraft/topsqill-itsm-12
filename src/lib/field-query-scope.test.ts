/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/field-query-scope.test.ts
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FormDefinition } from '@/services/schemaCache';
import { evaluateWhereCondition } from '@/services/sqlRowExpressions';
import {
  addFieldToQuery, buildFieldQueryScope, crossRefIds, crossRefJoin, currentRecordRefs, currentValue,
  insertJoinClause, isQueryInScope, linkedKey, linkedRecordsQuery, nextJoinAlias, outOfScopeSources,
  QUERY_SYSTEM_COLUMNS, rewriteCurrentRecordRefs, rowIsReferenced,
} from '@/lib/field-query-scope';

const form = (name: string, fields: FormDefinition['fields'] = {}): FormDefinition =>
  ({ id: randomUUID(), name, fields, systemColumns: QUERY_SYSTEM_COLUMNS });

const other = form('Unrelated');
const linkedField = randomUUID();
const nested = randomUUID();
const linked = form('Linked', {
  [linkedField]: { id: linkedField, label: 'Name', type: 'text' },
  [nested]: { id: nested, label: 'Nested', type: 'cross-reference', customConfig: { targetFormId: other.id } },
});
const currentId = randomUUID();
const title = randomUUID();
const xref = randomUUID();
const child = randomUUID();
const reverse = randomUUID();

const scope = buildFieldQueryScope({
  id: currentId,
  name: 'Current',
  fields: [
    { id: title, label: 'Title', type: 'text' },
    { id: xref, label: 'Link', type: 'cross-reference', customConfig: { targetFormId: linked.id } },
    { id: child, label: 'Children', type: 'child-cross-reference', customConfig: { parentFormId: linked.id, parentFieldId: reverse } },
  ],
}, { [linked.id]: linked, [other.id]: other });

assert.deepEqual(scope.fields.map(f => f.id), [title]);
assert.equal(scope.crossRefs.length, 2);
assert.deepEqual(scope.linkedForms.map(f => f.id), [linked.id]);
assert.ok(isQueryInScope(`SELECT * FROM "${linked.id}"`, scope));
assert.deepEqual(outOfScopeSources(`SELECT * FROM "${other.id}"`, scope), [other.id]);
assert.deepEqual(outOfScopeSources('SELECT * FROM user_profiles', scope), ['user_profiles']);
assert.deepEqual(outOfScopeSources(`UPDATE FORM "${other.id}" SET FIELD("${title}") = 1`, scope), [other.id]);

const [forward, backward] = scope.crossRefs;
assert.ok(linkedRecordsQuery(forward).includes(`WHERE LINKED("${xref}")`));
assert.equal(crossRefJoin(forward).trim(), `LEFT JOIN "${linked.id}" AS linked ON FIELD("${xref}") = linked.submission_id`);
assert.equal(crossRefJoin(backward).trim(), `LEFT JOIN "${linked.id}" AS linked ON submission_id = linked.FIELD("${reverse}")`);

const joined = insertJoinClause(`SELECT * FROM "${currentId}" WHERE submission_id = 'A'`, crossRefJoin(forward), currentId);
assert.ok(joined.indexOf('LEFT JOIN') < joined.indexOf('WHERE'));
assert.equal(nextJoinAlias(joined), 'linked2');
assert.ok(addFieldToQuery(joined, linked.id, linkedField, forward)!.startsWith(`SELECT linked.FIELD("${linkedField}")`));
assert.equal(addFieldToQuery(`SELECT * FROM "${currentId}"`, linked.id, linkedField, forward), null);

const q = `FIELD("${title}") = CURRENT("${title}") AND LINKED("${xref}")`;
assert.deepEqual(currentRecordRefs(q), { current: [title], linked: [xref] });
const rewritten = rewriteCurrentRecordRefs(`LINKED("${xref}")`);
assert.equal(evaluateWhereCondition(rewritten, { [linkedKey(xref)]: 'true' }), true);
assert.equal(evaluateWhereCondition(rewritten, { [linkedKey(xref)]: 'false' }), false);

assert.ok(rowIsReferenced(crossRefIds([{ id: 'x', submission_ref_id: 'R1' }]), { id: 'y', submission_ref_id: 'R1' }));
assert.equal(currentValue(['a', 'b']), 'a, b');
assert.equal(evaluateWhereCondition(`FIELD("${title}") LIKE '%ell%'`, { [title]: 'Hello' }), true);
assert.equal(evaluateWhereCondition(`FIELD("${title}") NOT IN ('a', 'b')`, { [title]: 'c' }), true);

console.log('field-query-scope tests passed');
