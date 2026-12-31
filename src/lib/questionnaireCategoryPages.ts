import type { FormField, FormPage } from '@/types/form';

export const QUESTIONNAIRE_CATEGORY_KEY_PREFIX = 'answers_category:';

export interface QuestionnaireCategoryState {
  present: string[];
  order: Record<string, number>;
}

export function questionnaireCategorySlug(category: string): string {
  const slug = category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return slug || 'uncategorized';
}

export function questionnaireCategoryLibraryKey(category: string): string {
  return `${QUESTIONNAIRE_CATEGORY_KEY_PREFIX}${questionnaireCategorySlug(category)}`;
}

export function questionnaireCategoryPageName(category: string): string {
  return category.trim() || 'Questions';
}

/** Category stored on a questionnaire grid. Null means the field is not a category grid. */
export function questionnaireFieldCategory(field: Pick<FormField, 'customConfig'>): string | null {
  const category = field.customConfig?.questionCategory;
  return typeof category === 'string' ? category : null;
}

export function questionnaireHasCategoryGrids(fields: Array<Pick<FormField, 'customConfig'>>): boolean {
  return fields.some((field) => questionnaireFieldCategory(field) !== null);
}

function pageCategories(page: FormPage, fields: FormField[]): string[] {
  const byId = new Map(fields.map((field) => [field.id, field]));
  return page.fields
    .map((fieldId) => {
      const field = byId.get(fieldId);
      return field ? questionnaireFieldCategory(field) : null;
    })
    .filter((category): category is string => category !== null);
}

/**
 * The Entity Questionnaire form is shared by every assessment.
 * Show a category page only when the open questionnaire has a question in that category.
 * While answers are still loading, keep category pages hidden so unused tabs do not flash.
 */
export function visibleQuestionnairePages(
  pages: FormPage[],
  fields: FormField[],
  state: QuestionnaireCategoryState | 'pending' | null,
): FormPage[] {
  if (!questionnaireHasCategoryGrids(fields)) return pages;

  const kept = pages.filter((page) => {
    const categories = pageCategories(page, fields);
    if (categories.length === 0) return true;
    if (!state || state === 'pending') return false;
    return categories.some((category) => state.present.includes(category));
  });

  const leading: FormPage[] = [];
  const categories: FormPage[] = [];
  const trailing: FormPage[] = [];
  let seenCategory = false;
  for (const page of kept) {
    if (pageCategories(page, fields).length > 0) {
      seenCategory = true;
      categories.push(page);
      continue;
    }
    if (!seenCategory) leading.push(page);
    else trailing.push(page);
  }

  const orderOf = (page: FormPage) => {
    if (!state || state === 'pending') return Number.MAX_SAFE_INTEGER;
    const orders = pageCategories(page, fields).map((category) => state.order[category] ?? Number.MAX_SAFE_INTEGER);
    return orders.length ? Math.min(...orders) : Number.MAX_SAFE_INTEGER;
  };
  categories.sort((left, right) => orderOf(left) - orderOf(right));
  return [...leading, ...categories, ...trailing];
}

export function questionnaireCategoryPage(
  pages: FormPage[],
  fields: FormField[],
  category: string,
): { fieldId: string; pageId: string; pageName: string } | null {
  const field = fields.find((item) => questionnaireFieldCategory(item) === category);
  if (!field) return null;
  const page = pages.find((item) => item.fields.includes(field.id));
  if (!page) return null;
  return { fieldId: field.id, pageId: page.id, pageName: page.name };
}
