/** Open the form's records page. */
export function formOpenPath(formId: string): string {
  return `/form-submissions?formId=${encodeURIComponent(formId)}`;
}
