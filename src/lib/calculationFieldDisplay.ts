import type { FormField } from '@/types/form';
import { updateFormTarget } from '@/utils/currentRecordQuery';

type FieldVisibility = Record<string, { isVisible?: boolean } | undefined>;

/** The field a current-record calculation writes, when that field is on this form. */
export function calculationTargetId(field: Pick<FormField, 'id' | 'type' | 'customConfig'>): string | null {
  if (field.type !== 'query-field') return null;
  const target = updateFormTarget(field.customConfig?.query || '');
  if (!target || target.fieldId === field.id) return null;
  return target.fieldId;
}

function targetIsShown(target: FormField, fieldStates?: FieldVisibility): boolean {
  if (target.isVisible === false) return false;
  const state = fieldStates?.[target.id];
  if (state && state.isVisible === false) return false;
  return true;
}

/**
 * A calculation query field stays off the form when its result is already shown
 * on the field it writes. The query field remains available in Form Builder.
 */
export function calculationShownOnTarget(
  field: FormField,
  formFields: FormField[],
  fieldStates?: FieldVisibility,
): boolean {
  const targetId = calculationTargetId(field);
  if (!targetId) return false;
  const target = formFields.find((item) => item.id === targetId);
  if (!target) return false;
  return targetIsShown(target, fieldStates);
}

/** Query fields that write this field and whose result is shown there. */
export function calculationsWritingField(fieldId: string, formFields: FormField[]): FormField[] {
  return formFields.filter((field) => calculationTargetId(field) === fieldId);
}

export function calculationTooltipForField(field: FormField, formFields: FormField[]): string | undefined {
  if (field.tooltip) return field.tooltip;
  const writer = calculationsWritingField(field.id, formFields).find((item) => item.tooltip);
  return writer?.tooltip;
}

/** Calculation query fields that write another field sit in one form column. */
export function queryFieldSpansFormColumns(
  field: FormField,
  formFields: FormField[],
): boolean {
  if (field.type !== 'query-field') return false;
  const targetId = calculationTargetId(field);
  if (!targetId) return true;
  return !formFields.some((item) => item.id === targetId);
}
