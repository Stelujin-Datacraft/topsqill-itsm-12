/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/questionnaireCategoryPages.test.ts
 */
import assert from 'node:assert/strict';
import type { FormField, FormPage } from '@/types/form';
import {
  questionnaireCategoryPage,
  visibleQuestionnairePages,
} from './questionnaireCategoryPages';

const field = (id: string, category?: string): FormField => ({
  id,
  type: 'child-cross-reference',
  label: category || id,
  required: false,
  pageId: id,
  customConfig: category === undefined ? { libraryKey: 'answers' } : { questionCategory: category, libraryKey: `answers_category:${category}` },
});

const pages: FormPage[] = [
  { id: 'page-questionnaire', name: 'Questionnaire', order: 0, fields: ['name'] },
  { id: 'page-scope', name: 'Scope', order: 1, fields: ['scope'] },
  { id: 'page-assets', name: 'Assets', order: 2, fields: ['assets'] },
  { id: 'page-impact', name: 'Impact', order: 3, fields: ['impact'] },
  { id: 'page-lifecycle', name: 'Lifecycle', order: 4, fields: ['status'] },
];
const fields = [field('name'), field('scope', 'Scope'), field('assets', 'Assets'), field('impact', 'Impact'), field('status')];

assert.deepEqual(
  visibleQuestionnairePages(pages, fields, 'pending').map((page) => page.name),
  ['Questionnaire', 'Lifecycle'],
);
assert.deepEqual(
  visibleQuestionnairePages(pages, fields, { present: ['Impact', 'Assets'], order: { Assets: 1, Impact: 2 } }).map((page) => page.name),
  ['Questionnaire', 'Assets', 'Impact', 'Lifecycle'],
);
assert.deepEqual(questionnaireCategoryPage(pages, fields, 'Assets'), {
  fieldId: 'assets',
  pageId: 'page-assets',
  pageName: 'Assets',
});
assert.deepEqual(
  visibleQuestionnairePages(pages, [field('name'), field('status')], { present: ['Assets'], order: { Assets: 1 } }).map((page) => page.name),
  pages.map((page) => page.name),
);

console.log('Questionnaire category page checks passed');
