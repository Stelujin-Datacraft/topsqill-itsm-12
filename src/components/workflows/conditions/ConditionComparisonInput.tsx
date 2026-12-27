import React from 'react';
import { Label } from '@/components/ui/label';
import { TypedFilterValueInput } from '@/components/filters/TypedFilterValueInput';
import {
  areFilterFieldsCompatible, filterCategory, filterIsRange, filterSupportsSource,
  isLayoutFieldType, normalizeFieldType,
} from '@/lib/typed-filters';
import type { ComparisonOperator, ConditionComparisonField, FormFieldOption } from '@/types/conditions';
import { isNoValueConditionOperator, toTypedFilterOperator } from '@/utils/conditionOperators';

export interface ComparisonFieldGroup {
  key: string;
  label: string;
  source: ConditionComparisonField['source'];
  formId?: string;
  fields: FormFieldOption[];
}

const selectClass = 'flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function compatibleComparisonField(
  targetType: string,
  sourceType: string,
  operator: ComparisonOperator,
): boolean {
  if (isLayoutFieldType(sourceType)) return false;
  if (operator === 'user_in_group' || operator === 'user_not_in_group') {
    return ['group', 'access'].includes(filterCategory(sourceType));
  }
  if (operator === 'group_contains_user') {
    return ['user', 'access'].includes(filterCategory(sourceType));
  }
  const target = filterCategory(targetType);
  const source = filterCategory(sourceType);
  if (target === 'reference' && ['text'].includes(source) && normalizeFieldType(sourceType) === 'record-id') return true;
  if (target === 'reference' && source === 'reference') return true;
  if (target === 'file' && ['contains', 'not_contains', 'starts_with', 'file_extension'].includes(operator)) {
    return source === 'file' || source === 'text';
  }
  if (target === 'reference' && ['contains', 'not_contains'].includes(operator) && source === 'text') return true;
  const t = normalizeFieldType(targetType);
  const s = normalizeFieldType(sourceType);
  if (['calculated', 'query', 'query-field'].includes(t) || ['calculated', 'query', 'query-field'].includes(s)) return true;
  if ((t === 'checkbox' && source === 'multi') || (s === 'checkbox' && target === 'multi')) return true;
  if ((target === 'user' && source === 'email') || (target === 'email' && source === 'user')) return true;
  return areFilterFieldsCompatible(targetType, sourceType);
}

function metadata(id: string, label: string, type: string): FormFieldOption {
  return { id, label, type, required: false };
}

export function comparisonMetadataFields(targetType: string, operator: ComparisonOperator): FormFieldOption[] {
  const result: FormFieldOption[] = [];
  const category = filterCategory(targetType);
  if (category === 'reference') {
    result.push(metadata('__id', 'Record ID', 'cross-reference'));
    result.push(metadata('__ref', 'Record reference', 'cross-reference'));
  }
  const candidates = [
    metadata('__submitted_by', 'Submitted by', 'user-picker'),
    metadata('__submitted_at', 'Submission date', 'datetime'),
    metadata('__approval', 'Approval status', 'approval'),
  ];
  for (const field of candidates) {
    if (compatibleComparisonField(targetType, field.type, operator)) result.push(field);
  }
  return result;
}

function encode(ref?: ConditionComparisonField): string {
  if (!ref?.fieldId) return '';
  return JSON.stringify([ref.source, ref.source === 'form' ? ref.formId || '' : '', ref.fieldId]);
}

function decode(value: string, groups: ComparisonFieldGroup[]): ConditionComparisonField | undefined {
  if (!value) return undefined;
  const [source, formId, fieldId] = JSON.parse(value) as [ConditionComparisonField['source'], string, string];
  const group = groups.find(g => g.source === source && (g.source !== 'form' || g.formId === formId));
  const field = group?.fields.find(f => f.id === fieldId);
  return {
    fieldId,
    source,
    ...(formId ? { formId } : {}),
    ...(field ? { label: field.label } : {}),
  };
}

export function comparisonFieldLabel(ref: ConditionComparisonField | undefined, groups: ComparisonFieldGroup[]): string {
  if (!ref?.fieldId) return 'Select a field';
  const key = encode(ref);
  for (const group of groups) {
    for (const field of group.fields) {
      if (encode({ fieldId: field.id, source: group.source, formId: group.formId }) === key) {
        return `${group.label}: ${field.label}`;
      }
    }
  }
  return ref.label || ref.fieldId;
}

/** Convert previously stored JSON arrays into the comma-separated format used by the shared input. */
export function typedInputValue(value: unknown, fieldType?: string): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.map(v => typeof v === 'object' ? String(v?.id ?? v?.value ?? '') : String(v)).join(',');
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('amount' in obj) return String(obj.amount ?? '');
    return JSON.stringify(value);
  }
  const text = String(value);
  if (text.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return typedInputValue(parsed);
    } catch { /* Keep the original text. */ }
  }
  return ['user', 'group', 'access'].includes(filterCategory(fieldType))
    ? text.replace(/(^|,)\s*(user|group):/g, '$1')
    : text;
}

interface Props {
  field?: FormFieldOption;
  fieldType: string;
  operator: ComparisonOperator;
  value: string;
  valueTo?: string;
  valueType: 'static' | 'field';
  compareField?: ConditionComparisonField;
  compareFieldTo?: ConditionComparisonField;
  groups: ComparisonFieldGroup[];
  onValueChange: (value: string) => void;
  onValueTypeChange: (type: 'static' | 'field') => void;
  onCompareFieldChange: (ref: ConditionComparisonField | undefined) => void;
  onCompareFieldToChange: (ref: ConditionComparisonField | undefined) => void;
  legacyInput?: React.ReactNode;
}

export function ConditionComparisonInput({
  field, fieldType, operator, value, valueTo, valueType, compareField, compareFieldTo,
  groups, onValueChange, onValueTypeChange, onCompareFieldChange, onCompareFieldToChange,
  legacyInput,
}: Props) {
  const typedOperator = toTypedFilterOperator(operator);
  if (isNoValueConditionOperator(operator)) {
    return (
      <div>
        <Label className="text-xs text-muted-foreground mb-1 block">Value</Label>
        <div className="h-8 text-xs flex items-center text-muted-foreground italic bg-muted/30 rounded px-2">
          No value required
        </div>
      </div>
    );
  }

  const supportsField = filterSupportsSource(typedOperator);
  const isRange = filterIsRange(typedOperator);
  const filteredGroups = groups.map(group => ({
    ...group,
    fields: [
      ...group.fields.filter(f => compatibleComparisonField(fieldType, f.type, operator)),
      ...(group.source === 'form' ? [] : comparisonMetadataFields(fieldType, operator)),
    ],
  })).filter(group => group.fields.length > 0);

  const parts = (() => {
    if (valueTo !== undefined && valueTo !== null) return [value, valueTo];
    const index = value.indexOf(',');
    return index < 0 ? [value, ''] : [value.slice(0, index), value.slice(index + 1)];
  })();

  const renderSelector = (
    label: string,
    selected: ConditionComparisonField | undefined,
    onChange: (ref: ConditionComparisonField | undefined) => void,
  ) => {
    const current = encode(selected);
    const exists = filteredGroups.some(g => g.fields.some(f =>
      encode({ fieldId: f.id, source: g.source, formId: g.formId }) === current));
    return (
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground block">{label}</Label>
        <select
          aria-label={label}
          className={selectClass}
          value={current}
          onChange={e => onChange(decode(e.target.value, filteredGroups))}
        >
          <option value="">Select a compatible field</option>
          {current && !exists && <option value={current}>{selected?.label || selected?.fieldId}</option>}
          {filteredGroups.map(group => (
            <optgroup key={group.key} label={group.label}>
              {group.fields.map(f => (
                <option
                  key={`${group.key}:${f.id}`}
                  value={encode({ fieldId: f.id, source: group.source, formId: group.formId })}
                >
                  {f.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      {supportsField && field && (
        <div>
          <Label className="text-xs text-muted-foreground mb-1 block">Compare with</Label>
          <select
            aria-label="Compare with"
            className={selectClass}
            value={valueType}
            onChange={e => onValueTypeChange(e.target.value as 'static' | 'field')}
          >
            <option value="static">Fixed value</option>
            <option value="field">Another field</option>
          </select>
        </div>
      )}
      {supportsField && valueType === 'field' ? (
        <>
          {renderSelector(isRange ? 'Start of range field' : 'Comparison field', compareField, onCompareFieldChange)}
          {isRange && renderSelector('End of range field', compareFieldTo, onCompareFieldToChange)}
        </>
      ) : legacyInput !== undefined ? legacyInput : (
        <TypedFilterValueInput
          label="Value"
          field={field ? {
            id: field.id,
            field_type: field.type,
            options: field.options,
            custom_config: field.custom_config,
          } : { field_type: fieldType }}
          operator={typedOperator}
          value={isRange ? parts[0] : typedInputValue(value, fieldType)}
          valueTo={isRange ? parts[1] : undefined}
          onChange={v => onValueChange(isRange ? `${v},${parts[1]}` : v)}
          onChangeTo={v => onValueChange(`${parts[0]},${v}`)}
        />
      )}
    </div>
  );
}
