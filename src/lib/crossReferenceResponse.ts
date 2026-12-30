export interface CrossReferenceResponseEditor {
  questionFieldId: string;
  responseTypeFieldId: string;
  answerFieldIds: Record<string, string>;
  notesFieldId?: string;
}

function scalar(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = value.value;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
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
  return { fieldId, value: raw === '-' ? '' : raw, control: type === 'Yes or No' || type === 'Rating 1 to 5' ? 'select' as const : 'text' as const };
}

export function crossReferenceNote(editor: CrossReferenceResponseEditor, row: Record<string, unknown>): string {
  if (!editor.notesFieldId) return '';
  const raw = scalar(row[editor.notesFieldId]);
  return raw === '-' ? '' : raw;
}
