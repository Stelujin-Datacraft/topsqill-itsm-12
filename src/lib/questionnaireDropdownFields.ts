import { parseCustomValues } from '@/lib/crossReferenceResponse';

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

function optionRows(options: unknown): Array<{ value?: string; label?: string } | string> {
  const parsed = typeof options === 'string' ? (() => { try { return JSON.parse(options); } catch { return []; } })() : options;
  return Array.isArray(parsed) ? parsed : [];
}

function fieldOptions(field: { options?: unknown } | undefined): Array<{ value?: string; label?: string } | string> {
  return optionRows(field?.options);
}

function numericOptionValue(value: string): number | null {
  if (!value || !/^-?\d+(\.\d+)?$/.test(value)) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

type ChoiceWeightField = { id?: string; options?: unknown; customConfig?: { libraryKey?: string; weightage?: unknown } | null; custom_config?: unknown };

function fieldConfig(field: ChoiceWeightField): { libraryKey?: string; weightage?: unknown } {
  const config = field.customConfig || (typeof field.custom_config === 'string'
    ? (() => { try { return JSON.parse(field.custom_config); } catch { return null; } })()
    : field.custom_config);
  return config && typeof config === 'object' ? config as { libraryKey?: string; weightage?: unknown } : {};
}

function keyedChoiceFields(fields: ChoiceWeightField[]): ChoiceWeightField[] {
  return fields.map((field) => ({ ...field, customConfig: fieldConfig(field) }));
}

function fieldWeightage(field: ChoiceWeightField | undefined): number {
  const raw = Number(field ? fieldConfig(field).weightage : 1);
  return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

const QUESTION_WEIGHT_FIELDS: Record<string, string[]> = {
  'Custom Values': ['custom_values'],
  'Rating 1 to 5': ['rating_choices', 'answer_rating'],
  'Yes or No': ['answer_yes_no'],
  Text: ['answer_text'],
};

/** Question Weight is the Field Weightage of the field that matches the response type. */
export function questionnaireQuestionWeight(
  fields: ChoiceWeightField[],
  preferredFields: ChoiceWeightField[] = [],
  responseType = '',
): number {
  const keys = QUESTION_WEIGHT_FIELDS[responseType] || [];
  for (const key of keys) {
    for (const source of [preferredFields, fields]) {
      const field = keyedChoiceFields(source).find((item) => item.customConfig?.libraryKey === key);
      if (field) return fieldWeightage(field);
    }
  }
  return 1;
}

export function questionnaireResponseType(fields: ChoiceWeightField[], row: Record<string, unknown>): string {
  const field = keyedChoiceFields(fields).find((item) => item.customConfig?.libraryKey === 'response_type');
  return field?.id ? scalar(row[field.id]) : '';
}

function applyChoiceWeights(weights: Record<string, number>, fields: ChoiceWeightField[]) {
  const keyed = keyedChoiceFields(fields);
  for (const key of ['answer_custom', 'custom_values', 'answer_rating', 'answer_yes_no']) {
    for (const field of keyed.filter((item) => item.customConfig?.libraryKey === key)) {
      for (const option of fieldOptions(field)) {
        const label = typeof option === 'string' ? option : String(option.label || option.value || '');
        const value = typeof option === 'string' ? option : String(option.value || option.label || '');
        const numeric = numericOptionValue(value);
        if (numeric == null) continue;
        if (label) weights[label] = numeric;
        weights[value] = numeric;
      }
    }
  }
}

/** Choice label to the numeric option Value. Question fields win over the answer form. */
export function questionnaireChoiceWeights(fields: ChoiceWeightField[], preferredFields: ChoiceWeightField[] = []): Record<string, number> {
  const weights: Record<string, number> = {};
  applyChoiceWeights(weights, fields);
  applyChoiceWeights(weights, preferredFields);
  return weights;
}

export function questionnaireLinkedId(value: unknown): string {
  if (Array.isArray(value)) return questionnaireLinkedId(value[0]);
  if (value && typeof value === 'object') {
    const link = value as { id?: unknown; value?: unknown };
    return questionnaireLinkedId(link.id ?? link.value);
  }
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

export function questionnaireSourceQuestionId(fields: ChoiceWeightField[], row: Record<string, unknown>): string {
  const source = keyedChoiceFields(fields).find((field) => field.customConfig?.libraryKey === 'source_question');
  return source?.id ? questionnaireLinkedId(row[source.id]) : '';
}

export function questionnaireChoiceWeight(choice: string, weights: Record<string, number>): number {
  const leading = choice.match(/^\d+/)?.[0] || '';
  return weights[choice] ?? (leading ? weights[leading] : undefined) ?? 1;
}

function showcaseWeight(choice: string, weights: Record<string, number>): number | null {
  if (Object.prototype.hasOwnProperty.call(weights, choice)) return weights[choice];
  const leading = choice.match(/^\d+/)?.[0];
  if (leading && Object.prototype.hasOwnProperty.call(weights, leading)) return weights[leading];
  if (leading) return Number(leading);
  if (choice === 'Yes') return 1;
  if (choice === 'No') return 0;
  return null;
}

/** Read-only showcase of each choice and the option Value used as its weight. */
export function questionnaireValueWeightText(choices: string[], weights: Record<string, number>): string {
  return choices.map((choice) => {
    const weight = showcaseWeight(choice, weights);
    return weight == null ? choice : `${choice} = ${weight}`;
  }).join('\n');
}

/** Rating scale labels for this question (stored rating choices, else Rating Answer option labels). */
export function questionnaireRatingChoiceLabels(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): string[] {
  const ratingField = questionnaireFieldByKey(fields, 'rating_choices');
  const stored = ratingField ? parseCustomValues(formData[ratingField.id]) : [];
  if (stored.length) return stored;
  const answerRating = questionnaireFieldByKey(fields, 'answer_rating');
  return questionnaireOptionLabels(answerRating?.options);
}

export function questionnaireValueWeightChoices(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): string[] {
  const typeField = questionnaireFieldByKey(fields, 'response_type');
  const responseType = typeField ? scalar(formData[typeField.id]) : '';
  if (responseType === 'Rating 1 to 5') {
    return questionnaireRatingChoiceLabels(fields, formData);
  }
  if (responseType === 'Yes or No') return ['Yes', 'No'];
  if (responseType === 'Text') return [];
  const customField = questionnaireFieldByKey(fields, 'custom_values');
  const selected = customField ? parseCustomValues(formData[customField.id]) : [];
  if (selected.length) return selected;
  if (responseType && responseType !== 'Custom Values') return [];
  return questionnaireOptionLabels(customField?.options);
}

/** Answer dropdown options. Label is the choice. Value is the Custom Values option Value. */
export function questionnaireAnswerOptions(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): Array<{ label: string; value: string }> {
  const choices = questionnaireAnswerChoices(fields, formData);
  const weights = questionnaireChoiceWeights(fields);
  return choices.map((label) => ({ label, value: String(questionnaireChoiceWeight(label, weights)) }));
}

export function questionnaireAnswerChoices(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): string[] {
  const typeField = questionnaireFieldByKey(fields, 'response_type');
  const responseType = typeField ? scalar(formData[typeField.id]) : '';
  if (responseType === 'Rating 1 to 5') return questionnaireRatingChoiceLabels(fields, formData);
  if (responseType === 'Yes or No') return ['Yes', 'No'];
  if (responseType === 'Text') return [];
  const customField = questionnaireFieldByKey(fields, 'custom_values');
  const copied = customField ? parseCustomValues(formData[customField.id]) : [];
  if (copied.length) return copied;
  if (responseType && responseType !== 'Custom Values') return [];
  const answerField = questionnaireFieldByKey(fields, 'answer_custom');
  return questionnaireOptionLabels(answerField?.options);
}

export function questionnaireAllowsMultipleAnswers(fields: QuestionnaireFieldRef[], formData: Record<string, unknown>): boolean {
  const selectionField = questionnaireFieldByKey(fields, 'custom_selection');
  return selectionField ? scalar(formData[selectionField.id]) === 'Multiple choices' : false;
}
