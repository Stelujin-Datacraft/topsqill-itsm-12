/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/questionnaireGridOptions.test.ts
 */
import assert from 'node:assert/strict';
import { questionnaireGridOptionEnabled } from './questionnaireGridOptions';

assert.equal(questionnaireGridOptionEnabled(undefined), true);
assert.equal(questionnaireGridOptionEnabled(true), true);
assert.equal(questionnaireGridOptionEnabled(false), false);

console.log('Questionnaire grid option checks passed');
