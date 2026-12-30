import assert from 'node:assert/strict';
import { getCrossReferenceResponse } from './crossReferenceResponse';

const editor = {
  questionFieldId: 'question',
  responseTypeFieldId: 'type',
  answerFieldIds: { Text: 'text', 'Yes or No': 'binary', 'Rating 1 to 5': 'rating' },
};

assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Text', text: 'Example response' }), {
  fieldId: 'text', value: 'Example response', control: 'text',
});
assert.equal(getCrossReferenceResponse(editor, { type: 'Yes or No', binary: '-' }).value, '');
assert.equal(getCrossReferenceResponse(editor, { type: 'Yes or No' }).control, 'select');
assert.deepEqual(getCrossReferenceResponse(editor, { type: { value: 'Yes or No' }, binary: 'No', text: 'detail' }), {
  fieldId: 'binary', value: 'No', control: 'select',
});
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Rating 1 to 5', rating: 4 }), {
  fieldId: 'rating', value: '4', control: 'select',
});
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Rating 1 to 5', text: 'detail' }), {
  fieldId: 'rating', value: '', control: 'select',
});
assert.deepEqual(getCrossReferenceResponse(editor, { text: 'Legacy response' }), {
  fieldId: 'text', value: 'Legacy response', control: 'text',
});
