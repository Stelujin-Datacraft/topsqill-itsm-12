/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/questionnaireGridOptions.test.ts
 */
import assert from 'node:assert/strict';
import { questionnaireAnswerFieldAllowed, questionnaireGridOptionEnabled } from './questionnaireGridOptions';

assert.equal(questionnaireGridOptionEnabled(undefined), true);
assert.equal(questionnaireGridOptionEnabled(true), true);
assert.equal(questionnaireGridOptionEnabled(false), false);

const answerFieldIds = { Text: 'text', 'Yes or No': 'binary', 'Rating 1 to 5': 'rating', 'Custom Values': 'custom' };
assert.equal(questionnaireAnswerFieldAllowed(['question'], answerFieldIds, 'text'), true);
assert.equal(questionnaireAnswerFieldAllowed(['question', 'text', 'rating'], answerFieldIds, 'text'), true);
assert.equal(questionnaireAnswerFieldAllowed(['question', 'text', 'rating'], answerFieldIds, 'binary'), false);
assert.equal(questionnaireAnswerFieldAllowed(['question', 'text'], answerFieldIds, 'rating'), false);
assert.equal(questionnaireAnswerFieldAllowed(['text'], answerFieldIds, undefined), false);
assert.equal(questionnaireAnswerFieldAllowed(['text'], answerFieldIds, 'question'), false);

console.log('Questionnaire grid option checks passed');
