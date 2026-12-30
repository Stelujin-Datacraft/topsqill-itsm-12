import type { FormField } from '@/types/form';

/** One-column cross-references show a single field and sit in one form column. */
export function isCompactCrossReference(field: Pick<FormField, 'type' | 'customConfig' | 'isFullWidth'>): boolean {
  if (field.isFullWidth) return false;
  if (field.type !== 'cross-reference' && field.type !== 'child-cross-reference') return false;
  return field.customConfig?.selectionLayout === 'single';
}

export function fieldSpansFormColumns(
  field: Pick<FormField, 'type' | 'customConfig' | 'isFullWidth' | 'fieldCategory'>,
  fullWidthTypes: readonly string[],
): boolean {
  if (isCompactCrossReference(field)) return false;
  return fullWidthTypes.includes(field.type) || Boolean(field.isFullWidth) || field.fieldCategory === 'full-width';
}
