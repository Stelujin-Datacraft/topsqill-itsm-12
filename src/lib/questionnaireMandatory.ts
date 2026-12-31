import { getCrossReferenceResponse, type CrossReferenceResponseEditor } from '@/lib/crossReferenceResponse';
import type { MandatoryFieldIssue } from '@/lib/formMandatoryValidation';

interface AnswerFieldRow {
  id: string;
  custom_config?: unknown;
  customConfig?: { libraryKey?: string };
}

interface AnswerRecord {
  id: string;
  submission_ref_id?: string;
  submission_data?: Record<string, unknown> | null;
}

function text(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = (value as { value: unknown }).value;
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function fieldConfig(field: AnswerFieldRow): { libraryKey?: string } {
  if (field.customConfig) return field.customConfig;
  if (typeof field.custom_config === 'string') {
    try {
      return JSON.parse(field.custom_config) as { libraryKey?: string };
    } catch {
      return {};
    }
  }
  if (field.custom_config && typeof field.custom_config === 'object') return field.custom_config as { libraryKey?: string };
  return {};
}

export function libraryFieldId(fields: AnswerFieldRow[], key: string): string | undefined {
  return fields.find((field) => fieldConfig(field).libraryKey === key)?.id;
}

export function answerLinksToQuestionnaire(value: unknown, questionnaireId: string, questionnaireRef?: string): boolean {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items.some((item) => {
    if (item && typeof item === 'object') {
      const row = item as { id?: string; submission_ref_id?: string };
      return row.id === questionnaireId || Boolean(questionnaireRef && row.submission_ref_id === questionnaireRef);
    }
    return item === questionnaireId || Boolean(questionnaireRef && item === questionnaireRef);
  });
}

/** Required questions with an empty answer. Required defaults to Yes when the copied value is blank. */
export function collectRequiredAnswerIssues(params: {
  answers: AnswerRecord[];
  questionnaireId: string;
  questionnaireRef?: string;
  linkFieldId: string;
  editor: CrossReferenceResponseEditor;
  requiredFieldId?: string;
  questionIdFieldId?: string;
  questionOrderFieldId?: string;
  answersFieldId: string;
  pageId: string;
  pageName: string;
  categoryFieldId?: string;
  resolveCategoryPage?: (category: string) => { fieldId: string; pageId: string; pageName: string } | null;
}): MandatoryFieldIssue[] {
  const rows = params.answers
    .filter((answer) => answerLinksToQuestionnaire(answer.submission_data?.[params.linkFieldId], params.questionnaireId, params.questionnaireRef))
    .sort((left, right) => {
      const order = (answer: AnswerRecord) => {
        const raw = params.questionOrderFieldId ? Number(text(answer.submission_data?.[params.questionOrderFieldId])) : NaN;
        return Number.isFinite(raw) ? raw : Number.MAX_SAFE_INTEGER;
      };
      return order(left) - order(right);
    });

  const issues: MandatoryFieldIssue[] = [];
  for (const answer of rows) {
    const data = answer.submission_data || {};
    const required = params.requiredFieldId ? text(data[params.requiredFieldId]) : '';
    if (required === 'No') continue;
    if (getCrossReferenceResponse(params.editor, data).value) continue;
    const questionId = params.questionIdFieldId ? text(data[params.questionIdFieldId]) : '';
    const question = text(data[params.editor.questionFieldId]);
    const category = params.categoryFieldId ? text(data[params.categoryFieldId]) : '';
    const categoryPage = params.resolveCategoryPage?.(category) || null;
    const pageId = categoryPage?.pageId || params.pageId;
    const pageName = categoryPage?.pageName || params.pageName;
    issues.push({
      fieldId: categoryPage?.fieldId || params.answersFieldId,
      fieldName: [questionId, question].filter(Boolean).join(' — ') || answer.submission_ref_id || 'Question',
      pageId,
      pageName,
      sectionName: pageName,
      locationLabel: pageName,
    });
  }
  return issues;
}
