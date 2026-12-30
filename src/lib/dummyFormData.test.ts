/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/dummyFormData.test.ts
 */
import assert from 'node:assert/strict';
import type { FormField } from '@/types/form';
import {
  buildDummySubmissionData,
  clampDummyCount,
  crossReferenceTargetIds,
  dummyValueForField,
} from './dummyFormData';

const field = (partial: Partial<FormField> & Pick<FormField, 'id' | 'type' | 'label'>): FormField => ({
  required: false,
  ...partial,
});

assert.equal(clampDummyCount(0), 1);
assert.equal(clampDummyCount(99), 20);
assert.equal(clampDummyCount(Number.NaN), 5);

assert.equal(dummyValueForField(field({ id: 'h', type: 'header', label: 'Title' }), 0), undefined);
assert.equal(dummyValueForField(field({ id: 'q', type: 'query-field', label: 'Score' }), 0), undefined);
assert.equal(
  dummyValueForField(field({ id: 'n', type: 'text', label: 'Name', validation: { unique: true } }), 1),
  'Sample Name 2',
);
assert.equal(
  dummyValueForField(field({ id: 'n', type: 'text', label: 'Name', validation: { unique: true } }), 1, { token: 'ab12' }),
  'Sample Name 2 ab12',
);
assert.equal(
  dummyValueForField(field({
    id: 's',
    type: 'select',
    label: 'Status',
    options: [
      { id: '1', value: 'Open', label: 'Open' },
      { id: '2', value: 'Closed', label: 'Closed' },
    ],
  }), 1),
  'Closed',
);
assert.deepEqual(
  dummyValueForField(field({ id: 'u', type: 'user-picker', label: 'Owner', customConfig: { allowMultiple: true } }), 0, { currentUserId: 'user-1' }),
  ['user-1'],
);
assert.deepEqual(
  dummyValueForField(field({
    id: 'x',
    type: 'cross-reference',
    label: 'Parent',
    customConfig: { targetFormId: 'form-b' },
  }), 0, {
    linkedRecords: {
      'form-b': [{ id: 'rec-1', submission_ref_id: 'ENT1', form_id: 'form-b' }],
    },
  }),
  [{ id: 'rec-1', submission_ref_id: 'ENT1', form_id: 'form-b' }],
);

const data = buildDummySubmissionData([
  field({ id: 'name', type: 'text', label: 'Name' }),
  field({ id: 'note', type: 'header', label: 'Note' }),
  field({ id: 'owner', type: 'user-picker', label: 'Owner' }),
], 0, {});
assert.deepEqual(data, { name: 'Sample Name 1' });

assert.deepEqual(
  crossReferenceTargetIds([
    field({ id: 'a', type: 'cross-reference', label: 'A', customConfig: { targetFormId: 'form-b' } }),
    field({ id: 'b', type: 'cross-reference', label: 'B', customConfig: { targetFormId: 'form-b' } }),
  ]),
  ['form-b'],
);

console.log('dummyFormData tests passed');
