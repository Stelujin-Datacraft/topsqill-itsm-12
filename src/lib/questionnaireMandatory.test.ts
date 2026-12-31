/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/questionnaireMandatory.test.ts
 */
import assert from 'node:assert/strict';
import { collectRequiredAnswerIssues, libraryFieldId } from '@/lib/questionnaireMandatory';
import type { CrossReferenceResponseEditor } from '@/lib/crossReferenceResponse';

const editor: CrossReferenceResponseEditor = {
  questionFieldId: 'question',
  responseTypeFieldId: 'type',
  answerFieldIds: { Text: 'text', 'Yes or No': 'yes', 'Rating 1 to 5': 'rating', 'Custom Values': 'custom' },
};

assert.equal(libraryFieldId([
  { id: 'required-id', custom_config: JSON.stringify({ libraryKey: 'required_question' }) },
], 'required_question'), 'required-id');

const issues = collectRequiredAnswerIssues({
  questionnaireId: 'eqr-1',
  questionnaireRef: 'EQR1',
  linkFieldId: 'questionnaire',
  editor,
  requiredFieldId: 'required',
  questionIdFieldId: 'qid',
  questionOrderFieldId: 'order',
  answersFieldId: 'answers',
  pageId: 'questions',
  pageName: 'Questions',
  answers: [
    {
      id: 'a2',
      submission_data: {
        questionnaire: [{ id: 'eqr-1' }],
        question: 'Second question',
        qid: 'Q-2',
        order: 2,
        type: 'Text',
        text: '',
        required: 'Yes',
      },
    },
    {
      id: 'a1',
      submission_data: {
        questionnaire: [{ id: 'eqr-1', submission_ref_id: 'EQR1' }],
        question: 'First question',
        qid: 'Q-1',
        order: 1,
        type: 'Yes or No',
        yes: '',
        required: 'Yes',
      },
    },
    {
      id: 'a3',
      submission_data: {
        questionnaire: [{ id: 'eqr-1' }],
        question: 'Optional question',
        qid: 'Q-3',
        order: 3,
        type: 'Text',
        text: '',
        required: 'No',
      },
    },
    {
      id: 'a4',
      submission_data: {
        questionnaire: [{ id: 'eqr-1' }],
        question: 'Answered question',
        qid: 'Q-4',
        order: 4,
        type: 'Text',
        text: 'Core banking',
        required: 'Yes',
      },
    },
    {
      id: 'other',
      submission_data: {
        questionnaire: [{ id: 'eqr-other' }],
        question: 'Other questionnaire',
        qid: 'Q-9',
        order: 1,
        type: 'Text',
        text: '',
        required: 'Yes',
      },
    },
  ],
});

assert.deepEqual(issues.map((issue) => issue.fieldName), ['Q-1 — First question', 'Q-2 — Second question']);
assert.equal(issues[0].pageId, 'questions');
assert.equal(issues[0].fieldId, 'answers');

const categoryIssues = collectRequiredAnswerIssues({
  questionnaireId: 'eqr-1',
  linkFieldId: 'questionnaire',
  editor,
  requiredFieldId: 'required',
  questionIdFieldId: 'qid',
  questionOrderFieldId: 'order',
  answersFieldId: 'answers',
  pageId: 'questions',
  pageName: 'Questions',
  categoryFieldId: 'category',
  resolveCategoryPage: (category) => category === 'Assets'
    ? { fieldId: 'assets-grid', pageId: 'page-assets', pageName: 'Assets' }
    : category === 'Impact'
      ? { fieldId: 'impact-grid', pageId: 'page-impact', pageName: 'Impact' }
      : null,
  answers: [
    {
      id: 'a1',
      submission_data: {
        questionnaire: [{ id: 'eqr-1' }],
        question: 'First question',
        qid: 'Q-1',
        order: 1,
        category: 'Assets',
        type: 'Text',
        text: '',
        required: 'Yes',
      },
    },
    {
      id: 'a2',
      submission_data: {
        questionnaire: [{ id: 'eqr-1' }],
        question: 'Second question',
        qid: 'Q-2',
        order: 2,
        category: 'Impact',
        type: 'Text',
        text: '',
        required: 'Yes',
      },
    },
  ],
});
assert.deepEqual(categoryIssues.map((issue) => issue.pageName), ['Assets', 'Impact']);
assert.deepEqual(categoryIssues.map((issue) => issue.fieldId), ['assets-grid', 'impact-grid']);
