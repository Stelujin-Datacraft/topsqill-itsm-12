/** Questionnaire answering parts stay on unless the cross-reference turns them off. */
export function questionnaireGridOptionEnabled(value: unknown): boolean {
  return value !== false;
}
