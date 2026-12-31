import assert from 'node:assert/strict';
import {
  formatQuestionnaireWeights,
  questionnaireAnswerChoices,
  questionnaireWeightChoices,
  questionnaireWeightMap,
} from './questionnaireDropdownFields';

const fields = [
  { id: 'type', customConfig: { libraryKey: 'response_type' } },
  { id: 'choices', customConfig: { libraryKey: 'custom_values' } },
  { id: 'rating', customConfig: { libraryKey: 'rating_choices' } },
  { id: 'answer', options: [{ value: 'Mitigate', label: 'Mitigate' }], customConfig: { libraryKey: 'answer_custom' } },
];

assert.deepEqual(
  questionnaireAnswerChoices(fields, { choices: ['Mitigate', 'Transfer', 'Avoid', 'Accept'] }),
  ['Mitigate', 'Transfer', 'Avoid', 'Accept'],
);
assert.deepEqual(
  questionnaireAnswerChoices(fields, { choices: 'Mitigate\nTransfer\nAvoid\nAccept' }),
  ['Mitigate', 'Transfer', 'Avoid', 'Accept'],
);
assert.deepEqual(questionnaireWeightChoices(fields, { type: 'Custom Values', choices: ['Mitigate', 'Accept'] }), ['Mitigate', 'Accept']);
assert.deepEqual(questionnaireWeightChoices(fields, { type: 'Yes or No' }), ['Yes', 'No']);
assert.deepEqual(questionnaireWeightChoices(fields, { type: 'Rating 1 to 5', rating: '1 Rare\n2 Unlikely' }), ['1 Rare', '2 Unlikely']);
assert.deepEqual(questionnaireWeightChoices(fields, { type: 'Rating 1 to 5', rating: ['1 Insignificant', '2 Minor'] }), ['1 Insignificant', '2 Minor']);
assert.equal(
  formatQuestionnaireWeights(['Mitigate', 'Transfer'], questionnaireWeightMap('Mitigate=1\nTransfer=2')),
  'Mitigate=1\nTransfer=2',
);
