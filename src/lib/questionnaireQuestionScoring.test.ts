import assert from 'node:assert/strict';
import { assessmentRatingScaleText, applyQuestionScoringFields } from './questionnaireQuestionScoring';

const assessmentKeys = new Map<string | undefined, string>([
  ['likelihood_scale', 'likelihood'],
  ['impact_scale', 'impact'],
  ['rating_scale', 'rating'],
]);
const assessmentData = {
  likelihood: '1 Rare, 2 Unlikely',
  impact: '1 Low, 5 Critical',
  rating: '1 Low, 3 Medium, 5 High',
};

assert.equal(
  assessmentRatingScaleText(assessmentData, assessmentKeys, 'Likelihood', 'How likely is this?'),
  '1 Rare, 2 Unlikely',
);
assert.equal(
  assessmentRatingScaleText(assessmentData, assessmentKeys, 'Operations', 'Are incidents recorded?'),
  '1 Low, 3 Medium, 5 High',
);

const questionKeys = new Map<string | undefined, string>([
  ['response_type', 'type'],
  ['rating_choices', 'rating'],
  ['question_weight', 'weight'],
  ['value_weights', 'showcase'],
  ['question_category', 'category'],
  ['question_text', 'text'],
]);
const questionFields = [{ id: 'type', custom_config: { libraryKey: 'response_type' } }];
const answerFields = [
  { id: 'ratingAnswer', options: [{ value: '1', label: '1' }, { value: '5', label: '5' }], custom_config: { libraryKey: 'answer_rating', weightage: 2 } },
];
const patched = applyQuestionScoringFields(
  { type: 'Rating 1 to 5', category: 'Operations', text: 'Incident question' },
  questionKeys,
  assessmentData,
  assessmentKeys,
  questionFields.map((field) => ({ id: field.id, customConfig: field.custom_config })),
  answerFields.map((field) => ({ id: field.id, options: field.options, customConfig: field.custom_config })),
);
assert.equal(patched.rating, '1 Low\n3 Medium\n5 High');
assert.match(String(patched.showcase), /1 Low = 1/);
assert.equal(patched.weight, 2);

console.log('questionnaireQuestionScoring.test.ts passed');