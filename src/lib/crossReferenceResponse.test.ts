import assert from 'node:assert/strict';
import { crossReferenceEvidence, crossReferenceGuidance, getCrossReferenceResponse, parseCustomValues } from './crossReferenceResponse';
import { parseScaleChoices, scoreAnswer } from './questionnaireScore';

assert.deepEqual(
  parseScaleChoices('1 Rare, 2 Unlikely, 3 Possible, 4 Likely, 5 Almost certain, over the next 12 months.'),
  ['1 Rare', '2 Unlikely', '3 Possible', '4 Likely', '5 Almost certain'],
);
assert.deepEqual(
  parseScaleChoices('1 Insignificant, 2 Minor, 3 Moderate, 4 Major, 5 Severe. Consider fine, sanction, licence restriction, customer redress, and operational restriction.'),
  ['1 Insignificant', '2 Minor', '3 Moderate', '4 Major', '5 Severe'],
);

const editor = {
  questionFieldId: 'question',
  responseTypeFieldId: 'type',
  answerFieldIds: { Text: 'text', 'Yes or No': 'binary', 'Rating 1 to 5': 'rating', 'Custom Values': 'custom' },
  customValuesFieldId: 'choices',
  customSelectionFieldId: 'selection',
  evidenceFieldId: 'evidence',
  ratingChoicesFieldId: 'ratingChoices',
  guidanceFieldId: 'guidance',
};

assert.equal(crossReferenceGuidance(editor, { guidance: 'Choose the treatment.' }), 'Choose the treatment.');
assert.equal(crossReferenceGuidance(editor, { guidance: '-' }), '');

assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Text', text: 'Example response' }), {
  fieldId: 'text', value: 'Example response', control: 'text', choices: [],
});
assert.deepEqual(parseCustomValues('Mitigate\nTransfer, Avoid\nAccept'), ['Mitigate', 'Transfer', 'Avoid', 'Accept']);
assert.deepEqual(parseCustomValues(['Mitigate', 'Transfer', 'Avoid', 'Accept']), ['Mitigate', 'Transfer', 'Avoid', 'Accept']);
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Custom Values', custom: 'Mitigate', choices: ['Mitigate', 'Transfer', 'Avoid', 'Accept'] }), {
  fieldId: 'custom', value: 'Mitigate', control: 'select', choices: ['Mitigate', 'Transfer', 'Avoid', 'Accept'],
});
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Custom Values', custom: 'Mitigate', choices: 'Mitigate\nTransfer\nAvoid\nAccept' }), {
  fieldId: 'custom', value: 'Mitigate', control: 'select', choices: ['Mitigate', 'Transfer', 'Avoid', 'Accept'],
});
assert.equal(getCrossReferenceResponse(editor, { type: 'Custom Values', choices: '' }).control, 'text');
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Custom Values', custom: 'Mitigate\nAccept', choices: 'Mitigate\nTransfer\nAvoid\nAccept', selection: 'Multiple choices' }), {
  fieldId: 'custom', value: 'Mitigate\nAccept', control: 'multi', choices: ['Mitigate', 'Transfer', 'Avoid', 'Accept'],
});
assert.equal(getCrossReferenceResponse(editor, { type: 'Custom Values', custom: 'Mitigate', choices: 'Mitigate\nTransfer\nAvoid\nAccept', selection: 'One choice' }).control, 'select');
assert.deepEqual(scoreAnswer({
  type: 'Custom Values',
  custom: 'Mitigate\nAccept',
  weight: 2,
}, { responseType: 'type', custom: 'custom', questionWeight: 'weight', choiceWeights: { Mitigate: 1, Transfer: 1, Avoid: 1, Accept: 2 } }), {
  complete: true, score: 3, weighted: 6,
});
assert.deepEqual(scoreAnswer({
  type: 'Yes or No',
  binary: 'No',
  weight: 2,
}, { responseType: 'type', yesNo: 'binary', questionWeight: 'weight' }), {
  complete: true, score: 0, weighted: 0,
});
assert.deepEqual(scoreAnswer({
  type: 'Rating 1 to 5',
  rating: '4 Likely',
  weight: 2,
}, { responseType: 'type', rating: 'rating', questionWeight: 'weight' }), {
  complete: true, score: 4, weighted: 8,
});
assert.deepEqual(scoreAnswer({
  type: 'Yes or No',
  binary: 'Yes',
  weight: 2,
}, { responseType: 'type', yesNo: 'binary', questionWeight: 'weight', choiceWeights: { Yes: 3, No: 0 } }), {
  complete: true, score: 3, weighted: 6,
});
assert.deepEqual(scoreAnswer({
  type: 'Rating 1 to 5',
  rating: '4 Likely',
  weight: 2,
}, { responseType: 'type', rating: 'rating', questionWeight: 'weight', choiceWeights: { 4: 8 } }), {
  complete: true, score: 8, weighted: 16,
});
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
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Rating 1 to 5', rating: '4', ratingChoices: '1 Rare\n2 Unlikely\n3 Possible\n4 Likely\n5 Almost certain' }), {
  fieldId: 'rating', value: '4 Likely', control: 'select', choices: ['1 Rare', '2 Unlikely', '3 Possible', '4 Likely', '5 Almost certain'],
});
assert.deepEqual(getCrossReferenceResponse(editor, { type: 'Rating 1 to 5', text: 'detail' }), {
  fieldId: 'rating', value: '', control: 'select', choices: [],
});
assert.deepEqual(getCrossReferenceResponse(editor, { text: 'Legacy response' }), {
  fieldId: 'text', value: 'Legacy response', control: 'text', choices: [],
});
