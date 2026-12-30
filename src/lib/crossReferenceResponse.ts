export interface CrossReferenceResponseEditor {
  questionFieldId: string;
  responseTypeFieldId: string;
  answerFieldIds: Record<string, string>;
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
  return { fieldId, value: fieldId ? scalar(row[fieldId]) : '' };
}
