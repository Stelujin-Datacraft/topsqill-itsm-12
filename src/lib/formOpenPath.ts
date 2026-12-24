/** Open the form itself. Editors go to the builder; everyone else opens the form. */
export function formOpenPath(formId: string, canEdit: boolean): string {
  return canEdit ? `/form-builder/${formId}` : `/form/${formId}`;
}
