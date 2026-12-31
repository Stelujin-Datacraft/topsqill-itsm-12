import assert from 'node:assert/strict';
import {
  questionnaireAnswerChoices,
  questionnaireAnswerOptions,
  questionnaireChoiceWeights,
  questionnaireQuestionWeight,
  questionnaireSourceQuestionId,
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
assert.deepEqual(questionnaireChoiceWeights(fields), { Mitigate: 2, Transfer: 1, Avoid: 3, Accept: 1 });
assert.deepEqual(
  questionnaireChoiceWeights(fields, [
    { options: [{ value: '5', label: 'Mitigate' }, { value: '4', label: 'Transfer' }], customConfig: { libraryKey: 'custom_values' } },
  ]),
  { Mitigate: 5, Transfer: 4, Avoid: 3, Accept: 1 },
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
assert.deepEqual(questionnaireValueWeightChoices(fields, { type: 'Rating 1 to 5' }), []);
assert.equal(
  questionnaireValueWeightText(['Mitigate', 'Accept'], { Mitigate: 2, Accept: 1 }),
  'Mitigate = 2\nAccept = 1',
);
assert.equal(questionnaireQuestionWeight(fields, [], 'Custom Values'), 4);
assert.equal(questionnaireQuestionWeight(fields, [{ custom_config: { libraryKey: 'custom_values', weightage: 2 } }], 'Custom Values'), 2);
assert.equal(questionnaireQuestionWeight([{ customConfig: { libraryKey: 'rating_choices', weightage: 3 } }], [], 'Rating 1 to 5'), 3);
assert.equal(questionnaireQuestionWeight([{ customConfig: { libraryKey: 'answer_yes_no', weightage: 5 } }], [], 'Yes or No'), 5);
assert.equal(questionnaireQuestionWeight([{ customConfig: { libraryKey: 'answer_text', weightage: 6 } }], [], 'Text'), 6);
assert.equal(questionnaireQuestionWeight(fields, [], 'Text'), 1);
