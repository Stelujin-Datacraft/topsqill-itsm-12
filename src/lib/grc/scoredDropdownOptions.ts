import { fieldOptionList, optionList } from '@/lib/grc/createFoundationBlueprint';
import { GRC_FOUNDATION_FORMS, type FoundationFieldSpec } from '@/lib/grc/foundationCatalog';

export function starterScoredOptions(field: FoundationFieldSpec) {
  return field.optionPoints ? fieldOptionList(field) : undefined;
}

export function previousLabelOptions(field: FoundationFieldSpec) {
  return field.options ? optionList(field.options) : undefined;
}

function optionRows(raw: unknown): Array<{ value?: string; label?: string }> {
  const parsed = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return []; } })() : raw;
  return Array.isArray(parsed) ? parsed : [];
}

/** True when the field still has the starter list whose Value and Label are the same words. */
export function optionsStillUseLabels(raw: unknown, field: FoundationFieldSpec): boolean {
  const previous = previousLabelOptions(field);
  if (!previous || !field.optionPoints) return false;
  const current = optionRows(raw);
  return current.length === previous.length && previous.every((option, index) => {
    const row = current[index];
    return (row?.value || row?.label) === option.value && (row?.label || row?.value) === option.label;
  });
}

export function scoredFieldsOf(referenceId: string): FoundationFieldSpec[] {
  return GRC_FOUNDATION_FORMS.find((form) => form.referenceId === referenceId)?.fields.filter((field) => field.optionPoints) || [];
}
