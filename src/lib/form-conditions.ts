/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import {
  areFilterFieldsCompatible, evaluateTypedFilter, EXTRA_FILTER_OPERATORS, filterCategory,
  filterIsRange, filterNeedsNoValue, filterSupportsSource, isLayoutFieldType,
  localFilterTimezone, operatorsForFieldType, validateTypedFilter,
} from './typed-filters';
import type { FilterIdentity, FilterOperatorOption } from './typed-filters';
import type { TypedConditionMetadata } from '@/types/formConditions';

export interface FormCondition extends TypedConditionMetadata {
  id?: string;
  field?: string;
  fieldId?: string;
  operator?: string;
  value?: any;
}

export const CURRENT_RECORD_FIELD = '__current_record__';

export function isTypedCondition(c: any): boolean {
  return Boolean(c && c.typed === true);
}

export function normalizeConditionValue(value: any): any {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (value.number !== undefined && value.countryCode !== undefined) {
      return `${value.countryCode} ${value.number}`.trim();
    }
  }
  return value;
}

export function evaluateFormCondition(
  c: FormCondition,
  actual: any,
  sourceData: Record<string, any> = {},
  identity: FilterIdentity = {},
  fieldType?: string,
): boolean {
  const operator = c.operator || '';
  const fromSource = Boolean(c.compareToField) && filterSupportsSource(operator);
  const read = (id: string): any => {
    if (id === CURRENT_RECORD_FIELD) {
      return identity.recordId
        ? { id: identity.recordId, ...(identity.recordRef ? { submission_ref_id: identity.recordRef } : {}) }
        : identity.recordRef;
    }
    return normalizeConditionValue(sourceData?.[id]);
  };
  let value = c.value;
  let valueTo = c.valueTo;
  if (fromSource) {
    value = read(c.compareToField!);
    if (filterIsRange(operator)) {
      if (!c.compareToFieldTo) return false;
      valueTo = read(c.compareToFieldTo);
      if (valueTo === undefined || valueTo === null || valueTo === '') return false;
    }
  }
  return evaluateTypedFilter(
    normalizeConditionValue(actual),
    {
      operator,
      value,
      valueTo,
      valueType: fromSource ? 'parent' : 'static',
      fieldType: fieldType || c.fieldType || 'text',
      timezone: c.timezone,
    },
    identity,
  );
}

export function conditionFieldType(field: any): string {
  return String(field?.field_type || field?.type || 'text');
}

export function isConditionField(field: any): boolean {
  const type = conditionFieldType(field);
  return !isLayoutFieldType(type) && type !== 'workflow-trigger';
}

export function conditionOperators(fieldType?: string): FilterOperatorOption[] {
  const type = fieldType || 'text';
  return operatorsForFieldType(type);
}

export function conditionOperatorLabel(operator?: string): string {
  return EXTRA_FILTER_OPERATORS.find(o => o.value === operator)?.label || operator || '';
}

export function compatibleConditionFields<T extends { id: string }>(
  fields: T[],
  fieldType: string | undefined,
  operator: string,
  excludeId?: string,
): T[] {
  return fields.filter(f => {
    if (f.id === excludeId || !isConditionField(f)) return false;
    const sourceType = conditionFieldType(f);
    if (operator === 'user_in_group' || operator === 'user_not_in_group') {
      return filterCategory(sourceType) === 'group';
    }
    if (operator === 'group_contains_user') return filterCategory(sourceType) === 'user';
    if (['email_domain', 'url_domain', 'file_extension'].includes(operator)) {
      return ['text', 'email'].includes(filterCategory(sourceType));
    }
    if (['contains', 'not_contains', 'starts_with', 'ends_with'].includes(operator)) {
      const target = filterCategory(fieldType);
      const source = filterCategory(sourceType);
      if (['text', 'email'].includes(source) && ['file', 'reference', 'select', 'multi'].includes(target)) return true;
      if (target === 'multi' && ['matrix-grid', 'record-table'].includes(String(fieldType))) {
        return ['text', 'number'].includes(source);
      }
    }
    return areFilterFieldsCompatible(fieldType || 'text', sourceType);
  });
}

export function typedConditionPatch(fieldType: string | undefined, operator?: string) {
  const type = fieldType || 'text';
  const ops = conditionOperators(type);
  const selected = operator && ops.some(o => o.value === operator) ? operator : ops[0]?.value || 'is_empty';
  return {
    typed: true as const,
    fieldType: type,
    operator: selected,
    value: /^(last|next)_(days|weeks|months|years)$/.test(selected) || selected === 'more_than_days_ago' ? '7' : '',
    valueTo: undefined,
    compareToField: undefined,
    compareToFieldTo: undefined,
    timezone: localFilterTimezone(),
  };
}

export function submissionFilterValue(submission: any, field: string): any {
  if (!submission || !field) return undefined;
  switch (field) {
    case 'metadata_created_at':
    case 'metadata_updated_at':
      return submission.submitted_at;
    case 'metadata_submitted_by':
      return submission.submitted_by;
    case 'metadata_submission_id':
      return submission.id;
  }
  let data = submission.submission_data;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { data = {}; }
  }
  if (data && typeof data === 'object') {
    if (data[field] !== undefined) return data[field];
    const key = Object.keys(data).find(k => k.toLowerCase() === field.toLowerCase());
    if (key !== undefined) return data[key];
  }
  if (['id', 'submission_ref_id', 'submitted_at', 'submitted_by', 'approval_status'].includes(field)) {
    return submission[field];
  }
  return undefined;
}

export function conditionNeedsValue(operator?: string): boolean {
  return !filterNeedsNoValue(operator || '');
}

export function formConditionError(conditions: FormCondition[] | undefined, fields?: any[]): string | null {
  for (const [index, c] of (conditions || []).entries()) {
    if (!isTypedCondition(c)) continue;
    try {
      const id = c.fieldId || c.field;
      if (!id) throw new Error(`Select a field for condition ${index + 1}`);
      const field = fields?.find(f => f.id === id);
      validateTypedFilter({
        operator: c.operator || '',
        value: c.value,
        valueTo: c.valueTo,
        valueType: c.compareToField ? 'parent' : 'static',
        parentField: c.compareToField,
        parentFieldTo: c.compareToFieldTo,
        fieldType: field ? conditionFieldType(field) : c.fieldType,
        timezone: c.timezone,
      }, index, true);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }
  return null;
}
