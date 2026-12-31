import { parseCustomValues } from '@/lib/crossReferenceResponse';
import { parseValueWeights } from '@/lib/questionnaireScore';

export interface QuestionnaireFieldRef {
  id: string;
  type?: string;
  options?: Array<{ value?: string; label?: string } | string>;
  customConfig?: { libraryKey?: string } | null;
}

function scalar(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = (value as { value: unknown }).value;
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

export function questionnaireFieldByKey(fields: QuestionnaireFieldRef[], key: string): QuestionnaireFieldRef | undefined {
  return fields.find((field) => field.customConfig?.libraryKey === key);
}

export function questionnaireChoiceValues(value: unknown): string[] {
  return parseCustomValues(value);
}

export function questionnaireOptionLabels(options: QuestionnaireFieldRef['options'], extra: string[] = []): string[] {
  const labels = (options || []).map((option) => (typeof option === 'string' ? option : String(option.label || option.value || ''))).filter(Boolean);
  return [...new Set([...labels, ...extra])];
}

export function questionnaireChoiceWeight(choice: string, weights: Map<string, number>): number {
  const leading = choice.match(/^\d+/)?.[0] || '';
  return weights.get(choice) ?? (leading ? weights.get(leading) : undefined) ?? 1;
}

/** Answer dropdown options. Label is the choice. Value is the numeric weight. */
export function questionnaireAnswerOptions(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): Array<{ label: string; value: string }> {
  const choices = questionnaireAnswerChoices(fields, formData);
  const weightField = questionnaireFieldByKey(fields, 'value_weights');
  const weights = questionnaireWeightMap(weightField ? formData[weightField.id] : '');
  return choices.map((label) => ({ label, value: String(questionnaireChoiceWeight(label, weights)) }));
}

export function questionnaireWeightChoices(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): string[] {
  const typeField = questionnaireFieldByKey(fields, 'response_type');
  const type = typeField ? scalar(formData[typeField.id]) : '';
  if (type === 'Custom Values') {
    const customField = questionnaireFieldByKey(fields, 'custom_values');
    return customField ? parseCustomValues(formData[customField.id]) : [];
  }
  if (type === 'Yes or No') return ['Yes', 'No'];
  if (type === 'Rating 1 to 5') {
    const ratingField = questionnaireFieldByKey(fields, 'rating_choices');
    const choices = ratingField ? parseCustomValues(formData[ratingField.id]) : [];
    return choices.length ? choices : ['1', '2', '3', '4', '5'];
  }
  return [];
}

export function questionnaireWeightMap(value: unknown): Map<string, number> {
  if (typeof value === 'string') return parseValueWeights(value);
  return new Map();
}

export function formatQuestionnaireWeights(choices: string[], weights: Map<string, number>): string {
  return choices.map((choice) => `${choice}=${weights.get(choice) ?? weights.get(choice.match(/^\d+/)?.[0] || '') ?? 1}`).join('\n');
}

export function questionnaireAnswerChoices(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): string[] {
  const customField = questionnaireFieldByKey(fields, 'custom_values');
  const copied = customField ? parseCustomValues(formData[customField.id]) : [];
  if (copied.length) return copied;
  const answerField = questionnaireFieldByKey(fields, 'answer_custom');
  return questionnaireOptionLabels(answerField?.options);
}

export function questionnaireAllowsMultipleAnswers(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): boolean {
  const selectionField = questionnaireFieldByKey(fields, 'custom_selection');
  return selectionField ? scalar(formData[selectionField.id]) === 'Multiple choices' : false;
}
