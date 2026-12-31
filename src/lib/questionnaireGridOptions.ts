/** Questionnaire answering parts stay on unless the cross-reference turns them off. */
export function questionnaireGridOptionEnabled(value: unknown): boolean {
  return value !== false;
}

/**
 * Answer fields are display columns, like Question.
 * A grid that has not selected any answer field yet still shows every answer type.
 * Once one answer field is selected, a row uses that field only when it is selected.
 */
export function questionnaireAnswerFieldAllowed(
  displayColumns: readonly string[] | undefined,
  answerFieldIds: Record<string, string> | undefined,
  fieldId: string | undefined,
): boolean {
  if (!fieldId) return false;
  const known = Object.values(answerFieldIds || {}).filter(Boolean);
  if (!known.includes(fieldId)) return false;
  const selected = (displayColumns || []).filter((id) => known.includes(id));
  if (selected.length === 0) return true;
  return selected.includes(fieldId);
}
