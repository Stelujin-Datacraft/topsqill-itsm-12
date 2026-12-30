import assert from 'node:assert/strict';
import { crossReferenceEvidence, getCrossReferenceResponse, parseCustomValues } from './crossReferenceResponse';

const editor = {
  questionFieldId: 'question',
  responseTypeFieldId: 'type',
  answerFieldIds: { Text: 'text', 'Yes or No': 'binary', 'Rating 1 to 5': 'rating', 'Custom Values': 'custom' },
  customValuesFieldId: 'choices',
  evidenceFieldId: 'evidence',
};

assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Text', text: 'Example response' }), {
  fieldId: 'text', value: 'Example response', control: 'text', choices: [],
});
assert.deepEqual(parseCustomValues('Mitigate\nTransfer, Avoid\nAccept'), ['Mitigate', 'Transfer', 'Avoid', 'Accept']);
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Custom Values', custom: 'Mitigate', choices: 'Mitigate\nTransfer\nAvoid\nAccept' }), {
  fieldId: 'custom', value: 'Mitigate', control: 'select', choices: ['Mitigate', 'Transfer', 'Avoid', 'Accept'],
});
assert.equal(getCrossReferenceResponse(editor, { type: 'Custom Values', choices: '' }).control, 'text');
assert.deepEqual(crossReferenceEvidence(editor, { evidence: [{ name: 'memo.pdf', url: 'https://example.test/memo.pdf' }] }), [
  { name: 'memo.pdf', url: 'https://example.test/memo.pdf' },
]);
assert.equal(getCrossReferenceResponse(editor, { type: 'Yes or No', binary: '-' }).value, '');
assert.equal(getCrossReferenceResponse(editor, { type: 'Yes or No' }).control, 'select');
assert.deepEqual(getCrossReferenceResponse(editor, { type: { value: 'Yes or No' }, binary: 'No', text: 'detail' }), {
  fieldId: 'binary', value: 'No', control: 'select', choices: [],
});
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Rating 1 to 5', rating: 4 }), {
  fieldId: 'rating', value: '4', control: 'select', choices: [],
});
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Rating 1 to 5', text: 'detail' }), {
  fieldId: 'rating', value: '', control: 'select', choices: [],
});
assert.deepEqual(getCrossReferenceResponse(editor, { text: 'Legacy response' }), {
  fieldId: 'text', value: 'Legacy response', control: 'text', choices: [],
});
