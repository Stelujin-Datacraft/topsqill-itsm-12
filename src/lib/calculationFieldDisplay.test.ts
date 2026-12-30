/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/calculationFieldDisplay.test.ts
 */
import assert from 'node:assert/strict';
import type { FormField } from '@/types/form';
import {
  calculationShownOnTarget,
  calculationTargetId,
  calculationsWritingField,
  queryFieldSpansFormColumns,
} from './calculationFieldDisplay';

const targetId = '1756527e-6962-458c-92cb-b21fb3352b7b';
const queryId = '634b88e5-634f-4b74-9167-fe5f64ffc2e5';
const formId = 'c25d5482-a668-408f-8904-42a673e47656';

const target = {
  id: targetId,
  type: 'number',
  label: 'Days Until Review',
  isVisible: true,
} as FormField;

const queryField = {
  id: queryId,
  type: 'query-field',
  label: 'Days Until Review',
  tooltip: 'Days from today until Next Review Date. Recalculated each day.',
  customConfig: {
    query: `UPDATE FORM "${formId}"\nSET FIELD("${targetId}") = DATEDIFF(FIELD("1964bda8-e293-4c9f-8568-a3dfb92caedf"), TODAY())\nWHERE submission_id = @submission_id`,
  },
} as FormField;

const tableQuery = {
  id: 'select-query',
  type: 'query-field',
  label: 'Open items',
  customConfig: { query: 'SELECT id FROM records' },
} as FormField;

assert.equal(calculationTargetId(queryField), targetId);
assert.equal(calculationShownOnTarget(queryField, [target, queryField]), true);
assert.equal(calculationShownOnTarget(queryField, [queryField]), false);
assert.equal(calculationShownOnTarget(queryField, [{ ...target, isVisible: false }, queryField]), false);
assert.equal(calculationShownOnTarget(queryField, [target, queryField], { [targetId]: { isVisible: false } }), false);
assert.deepEqual(calculationsWritingField(targetId, [target, queryField]).map((field) => field.id), [queryId]);
assert.equal(queryFieldSpansFormColumns(queryField, [target, queryField]), false);
assert.equal(queryFieldSpansFormColumns(queryField, [queryField]), true);
assert.equal(queryFieldSpansFormColumns(tableQuery, [tableQuery]), true);

console.log('calculationFieldDisplay tests passed');
