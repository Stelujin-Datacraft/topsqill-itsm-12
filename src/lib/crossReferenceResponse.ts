export interface CrossReferenceResponseEditor {
  questionFieldId: string;
  responseTypeFieldId: string;
  answerFieldIds: Record<string, string>;
  notesFieldId?: string;
  guidanceFieldId?: string;
  customValuesFieldId?: string;
  customSelectionFieldId?: string;
  evidenceFieldId?: string;
  ratingChoicesFieldId?: string;
  questionWeightFieldId?: string;
  valueWeightsFieldId?: string;
  answerCompleteFieldId?: string;
  answerScoreFieldId?: string;
  weightedScoreFieldId?: string;
  requiredQuestionFieldId?: string;
}

export interface CrossReferenceEvidenceFile {
  name: string;
  url: string;
  size?: number;
  type?: string;
}

function scalar(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = value.value;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

export function parseCustomValues(value: unknown): string[] {
  if (Array.isArray(value)) {
    return [...new Set(value.flatMap((item) => parseCustomValues(item)))];
  }
  const text = scalar(value);
  if (!text || text === '-') return [];
  return [...new Set(text.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))];
}

export function customValueChoices(editor: CrossReferenceResponseEditor, row: Record<string, unknown>): string[] {
  if (!editor.customValuesFieldId) return [];
  return parseCustomValues(row[editor.customValuesFieldId]);
}

export function getCrossReferenceResponse(
  editor: CrossReferenceResponseEditor,
  row: Record<string, unknown>,
) {
  const type = scalar(row[editor.responseTypeFieldId]);
  // Some older answer records predate the copied response type.
  const fieldId = Object.prototype.hasOwnProperty.call(editor.answerFieldIds, type)
    ? editor.answerFieldIds[type]
    : editor.answerFieldIds.Text;
  const raw = fieldId ? scalar(row[fieldId]) : '';
  const ratingChoices = type === 'Rating 1 to 5' && editor.ratingChoicesFieldId
    ? parseCustomValues(row[editor.ratingChoicesFieldId])
    : [];
  const choices = type === 'Custom Values' ? customValueChoices(editor, row) : ratingChoices;
  const multiple = type === 'Custom Values' && editor.customSelectionFieldId
    ? scalar(row[editor.customSelectionFieldId]) === 'Multiple choices'
    : false;
  const control = type === 'Custom Values' && choices.length > 0 && multiple
    ? 'multi' as const
    : type === 'Yes or No' || type === 'Rating 1 to 5' || (type === 'Custom Values' && choices.length > 0)
      ? 'select' as const
      : 'text' as const;
  let value = raw === '-' ? '' : raw;
  if (control === 'multi') value = value.split('\n').map((item) => item.trim()).filter(Boolean).join('\n');
  if (ratingChoices.length && /^\d+$/.test(value)) {
    value = ratingChoices.find((choice) => choice.startsWith(`${value} `)) || value;
  }
  return { fieldId, value, control, choices };
}

export function crossReferenceGuidance(editor: CrossReferenceResponseEditor, row: Record<string, unknown>): string {
  if (!editor.guidanceFieldId) return '';
  const raw = scalar(row[editor.guidanceFieldId]);
  return raw === '-' ? '' : raw;
}

export function crossReferenceNote(editor: CrossReferenceResponseEditor, row: Record<string, unknown>): string {
  if (!editor.notesFieldId) return '';
  const raw = scalar(row[editor.notesFieldId]);
  return raw === '-' ? '' : raw;
}

export function crossReferenceEvidence(editor: CrossReferenceResponseEditor, row: Record<string, unknown>): CrossReferenceEvidenceFile[] {
  if (!editor.evidenceFieldId) return [];
  const raw = row[editor.evidenceFieldId];
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is CrossReferenceEvidenceFile => Boolean(item && typeof item === 'object' && 'url' in item && 'name' in item));
}
