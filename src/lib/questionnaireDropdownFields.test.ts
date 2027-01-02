import assert from 'node:assert/strict';
import {
  questionnaireAnswerChoices,
  questionnaireAnswerOptions,
  questionnaireChoiceWeights,
  questionnaireQuestionWeight,
  questionnaireSourceQuestionId,
  questionnaireRatingChoiceLabels,
  questionnaireValueWeightChoices,
  questionnaireValueWeightText,
} from './questionnaireDropdownFields';

const fields = [
  { id: 'type', customConfig: { libraryKey: 'response_type' } },
  { id: 'choices', options: [{ value: '2', label: 'Mitigate' }, { value: '1', label: 'Transfer' }, { value: '3', label: 'Avoid' }, { value: '1', label: 'Accept' }], customConfig: { libraryKey: 'custom_values', weightage: 4 } },
  { id: 'rating', customConfig: { libraryKey: 'rating_choices' } },
  { id: 'answer', options: [{ value: '1', label: 'Mitigate' }], customConfig: { libraryKey: 'answer_custom' } },
];

assert.deepEqual(
  questionnaireAnswerChoices(fields, { choices: ['Mitigate', 'Transfer', 'Avoid', 'Accept'] }),
  ['Mitigate', 'Transfer', 'Avoid', 'Accept'],
);
assert.deepEqual(
  questionnaireAnswerChoices(fields, { choices: 'Mitigate\nTransfer\nAvoid\nAccept' }),
  ['Mitigate', 'Transfer', 'Avoid', 'Accept'],
);
assert.deepEqual(questionnaireAnswerChoices(fields, {}), ['Mitigate']);
assert.deepEqual(questionnaireChoiceWeights(fields), { Mitigate: 2, 2: 2, Transfer: 1, 1: 1, Avoid: 3, 3: 3, Accept: 1 });
assert.deepEqual(
  questionnaireChoiceWeights(fields, [
    { options: [{ value: '5', label: 'Mitigate' }, { value: '4', label: 'Transfer' }], customConfig: { libraryKey: 'custom_values' } },
  ]),
  { Mitigate: 5, 5: 5, Transfer: 4, 4: 4, Avoid: 3, 3: 3, Accept: 1, 1: 1, 2: 2 },
);
assert.deepEqual(
  questionnaireAnswerOptions(fields, { choices: ['Mitigate', 'Transfer'] }),
  [{ label: 'Mitigate', value: '2' }, { label: 'Transfer', value: '1' }],
);
assert.equal(
  questionnaireSourceQuestionId(
    [{ id: 'source', custom_config: JSON.stringify({ libraryKey: 'source_question' }) }],
    { source: [{ id: 'question-1' }] },
  ),
  'question-1',
);
assert.deepEqual(
  questionnaireValueWeightChoices(fields, { type: 'Custom Values', choices: ['Mitigate', 'Accept'] }),
  ['Mitigate', 'Accept'],
);
assert.deepEqual(
  questionnaireValueWeightChoices(fields, { type: 'Rating 1 to 5', rating: '1 Rare\n2 Unlikely\n4 Likely' }),
  ['1 Rare', '2 Unlikely', '4 Likely'],
);
assert.deepEqual(questionnaireValueWeightChoices(fields, { type: 'Yes or No' }), ['Yes', 'No']);
assert.deepEqual(questionnaireValueWeightChoices(fields, { type: 'Text' }), []);
assert.equal(
  questionnaireValueWeightText(['Mitigate', 'Accept'], { Mitigate: 2, Accept: 1 }),
  'Mitigate = 2\nAccept = 1',
);
assert.equal(
  questionnaireValueWeightText(['1 Rare', '4 Likely'], { 1: 1, 4: 8 }),
  '1 Rare = 1\n4 Likely = 8',
);
assert.equal(
  questionnaireValueWeightText(['Yes', 'No'], { Yes: 2, No: 0 }),
  'Yes = 2\nNo = 0',
);
assert.deepEqual(
  questionnaireChoiceWeights([
    { options: [{ value: '2', label: 'Yes' }, { value: '0', label: 'No' }], customConfig: { libraryKey: 'answer_yes_no' } },
    { options: [{ value: '8', label: '4' }], customConfig: { libraryKey: 'answer_rating' } },
  ]),
  { Yes: 2, No: 0, 2: 2, 0: 0, 4: 8, 8: 8 },
);
assert.equal(questionnaireQuestionWeight(fields, [], 'Custom Values'), 4);
assert.equal(questionnaireQuestionWeight(fields, [{ custom_config: { libraryKey: 'custom_values', weightage: 2 } }], 'Custom Values'), 2);
assert.equal(questionnaireQuestionWeight([{ customConfig: { libraryKey: 'rating_choices', weightage: 3 } }], [], 'Rating 1 to 5'), 3);
assert.equal(questionnaireQuestionWeight([{ customConfig: { libraryKey: 'answer_yes_no', weightage: 5 } }], [], 'Yes or No'), 5);
assert.equal(questionnaireQuestionWeight([{ customConfig: { libraryKey: 'answer_text', weightage: 6 } }], [], 'Text'), 6);
assert.equal(questionnaireQuestionWeight(fields, [], 'Text'), 1);
assert.deepEqual(
  questionnaireRatingChoiceLabels(
    [{ id: 'rating', customConfig: { libraryKey: 'rating_choices' } }, { id: 'answer', options: [{ value: '3', label: '3' }], customConfig: { libraryKey: 'answer_rating' } }],
    {},
  ),
  ['3'],
);
assert.deepEqual(
  questionnaireAnswerChoices(
    [{ id: 'type', customConfig: { libraryKey: 'response_type' } }, { id: 'rating', customConfig: { libraryKey: 'rating_choices' } }],
    { type: 'Rating 1 to 5', rating: '2 Unlikely\n4 Likely' },
  ),
  ['2 Unlikely', '4 Likely'],
);

console.log('questionnaireDropdownFields.test.ts passed');
