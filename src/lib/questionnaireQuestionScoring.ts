import { parseCustomValues } from '@/lib/crossReferenceResponse';
import {
  questionnaireChoiceWeights,
  questionnaireQuestionWeight,
  questionnaireValueWeightChoices,
  questionnaireValueWeightText,
  type QuestionnaireFieldRef,
} from '@/lib/questionnaireDropdownFields';
import { parseScaleChoices, scaleKind } from '@/lib/questionnaireScore';

function scalar(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = (value as { value: unknown }).value;
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

export type QuestionLibraryKeyMap = Map<string | undefined, string>;

export function assessmentRatingScaleText(
  assessmentData: Record<string, unknown>,
  assessmentKeys: QuestionLibraryKeyMap,
  category: unknown,
  questionText: unknown,
): string {
  const kind = scaleKind(category, questionText);
  if (kind === 'likelihood') {
    const id = assessmentKeys.get('likelihood_scale');
    if (id) return scalar(assessmentData[id]);
  }
  if (kind === 'impact') {
    const id = assessmentKeys.get('impact_scale');
    if (id) return scalar(assessmentData[id]);
  }
  const ratingId = assessmentKeys.get('rating_scale');
  return ratingId ? scalar(assessmentData[ratingId]) : '';
}

/** Fills rating choices, question weight, custom selection default, and value weights on question data. */
export function applyQuestionScoringFields(
  data: Record<string, unknown>,
  questionKeys: QuestionLibraryKeyMap,
  assessmentData: Record<string, unknown>,
  assessmentKeys: QuestionLibraryKeyMap,
  questionFields: QuestionnaireFieldRef[],
  answerFields: QuestionnaireFieldRef[],
): Record<string, unknown> {
  const next = { ...data };
  const weightId = questionKeys.get('question_weight');
  const ratingId = questionKeys.get('rating_choices');
  const typeId = questionKeys.get('response_type');
  const customId = questionKeys.get('custom_values');
  const valueWeightsId = questionKeys.get('value_weights');
  const selectionId = questionKeys.get('custom_selection');
  const categoryId = questionKeys.get('question_category');
  const textId = questionKeys.get('question_text');
  if (!weightId || !typeId) return next;

  const responseType = String(next[typeId] ?? '').trim();
  if (ratingId && responseType === 'Rating 1 to 5') {
    const scale = assessmentRatingScaleText(
      assessmentData,
      assessmentKeys,
      categoryId ? next[categoryId] : '',
      textId ? next[textId] : '',
    );
    const choices = parseScaleChoices(scale);
    if (choices.length) {
      next[ratingId] = choices.join('\n');
    }
  }

  const fieldWeight = questionnaireQuestionWeight(answerFields, questionFields, responseType);
  next[weightId] = fieldWeight;

  if (selectionId && !String(next[selectionId] ?? '').trim()) {
    next[selectionId] = 'One choice';
  }

  if (valueWeightsId) {
    const refs: QuestionnaireFieldRef[] = [
      { id: typeId, customConfig: { libraryKey: 'response_type' } },
      ...(customId ? [{ id: customId, customConfig: { libraryKey: 'custom_values' } }] : []),
      ...(ratingId ? [{ id: ratingId, customConfig: { libraryKey: 'rating_choices' } }] : []),
    ];
    next[valueWeightsId] = questionnaireValueWeightText(
      questionnaireValueWeightChoices(refs, next),
      questionnaireChoiceWeights(answerFields, questionFields),
    );
  }

  return next;
}

export function questionFieldRefs(
  questionKeys: QuestionLibraryKeyMap,
  questionFields: Array<{ id: string; options?: unknown; custom_config?: unknown }>,
): QuestionnaireFieldRef[] {
  return questionFields.map((field) => {
    const config = typeof field.custom_config === 'string'
      ? (() => { try { return JSON.parse(field.custom_config); } catch { return null; } })()
      : field.custom_config;
    const libraryKey = config && typeof config === 'object' ? (config as { libraryKey?: string }).libraryKey : undefined;
    return { id: field.id, options: field.options as QuestionnaireFieldRef['options'], customConfig: libraryKey ? { libraryKey } : null };
  }).filter((field) => [...questionKeys.values()].includes(field.id));
}
