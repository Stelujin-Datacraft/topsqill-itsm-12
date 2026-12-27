/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TypedFilterValueInput } from '@/components/filters/TypedFilterValueInput';
import {
  filterCategory, filterIsRange, filterNeedsNoValue, filterSupportsSource,
} from '@/lib/typed-filters';
import {
  compatibleConditionFields, conditionFieldType, conditionOperators, CURRENT_RECORD_FIELD,
  isTypedCondition, typedConditionPatch,
} from '@/lib/form-conditions';
import type { FormCondition } from '@/lib/form-conditions';

export interface ConditionEditorField {
  id: string;
  label: string;
  type?: string;
  field_type?: string;
  options?: unknown;
  customConfig?: unknown;
  custom_config?: unknown;
}

export interface LegacyOperator {
  value: string;
  label: string;
}

export function FormConditionOperator({
  condition, field, onChange, legacyOperators = [], className, disabled,
}: {
  condition: FormCondition;
  field?: ConditionEditorField;
  onChange: (patch: Partial<FormCondition>) => void;
  legacyOperators?: LegacyOperator[];
  className?: string;
  disabled?: boolean;
}) {
  const type = field ? conditionFieldType(field) : condition.fieldType || 'text';
  const typed = isTypedCondition(condition);
  const operators = conditionOperators(type);
  const current = condition.operator || '';
  const selected = typed ? current : current ? `legacy:${current}` : '';
  const legacyLabel = legacyOperators.find(o => o.value === current)?.label || current;

  return (
    <Select
      value={selected}
      disabled={disabled || !field}
      onValueChange={value => {
        if (value.startsWith('legacy:')) return;
        const patch: Partial<FormCondition> = typedConditionPatch(type, value);
        if (typed && condition.compareToField && filterSupportsSource(value)
          && compatibleConditionFields([{ id: condition.compareToField, field_type: type }], type, value).length > 0) {
          // Preserve compatible comparison only when the operator expects the same kind of value.
          const special = ['user_in_group', 'user_not_in_group', 'group_contains_user'];
          if (!special.includes(value) && !special.includes(current)) {
            patch.compareToField = condition.compareToField;
            patch.compareToFieldTo = filterIsRange(value) ? condition.compareToFieldTo : undefined;
            patch.value = '';
          }
        }
        onChange(patch);
      }}
    >
      <SelectTrigger aria-label="Condition operator" className={className || 'min-w-[150px]'}>
        <SelectValue placeholder="Select operator" />
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {!typed && current && (
          <SelectItem value={`legacy:${current}`}>{legacyLabel} (saved condition)</SelectItem>
        )}
        {typed && current && !operators.some(o => o.value === current) && (
          <SelectItem value={current}>{current} (saved condition)</SelectItem>
        )}
        {operators.map(o => (
          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function FormConditionValue({
  condition, field, sourceFields = [], onChange, sourceLabel = 'Another field in this form',
  excludeSelf = true, allowCurrentRecord = false, className,
}: {
  condition: FormCondition;
  field?: ConditionEditorField;
  sourceFields?: ConditionEditorField[];
  onChange: (patch: Partial<FormCondition>) => void;
  sourceLabel?: string;
  excludeSelf?: boolean;
  allowCurrentRecord?: boolean;
  className?: string;
}) {
  const [comparing, setComparing] = useState(Boolean(condition.compareToField));
  const operator = condition.operator || '';
  const type = field ? conditionFieldType(field) : condition.fieldType || 'text';
  const useSource = Boolean(condition.compareToField) || comparing;

  if (filterNeedsNoValue(operator)) {
    return <div className={`text-xs text-muted-foreground ${className || ''}`}>No value required</div>;
  }

  const candidates: ConditionEditorField[] = compatibleConditionFields(
    sourceFields,
    type,
    operator,
    excludeSelf ? field?.id : undefined,
  );
  if (allowCurrentRecord && filterCategory(type) === 'reference') {
    candidates.unshift({ id: CURRENT_RECORD_FIELD, label: 'Current record', field_type: 'cross-reference' });
  }
  const supportsSource = filterSupportsSource(operator) && (candidates.length > 0 || Boolean(condition.compareToField));

  const sourceSelect = (key: 'compareToField' | 'compareToFieldTo', label: string) => {
    const selected = condition[key] || '';
    return (
      <Select value={selected} onValueChange={value => onChange({ [key]: value })}>
        <SelectTrigger aria-label={label} className="h-9">
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          {selected && !candidates.some(c => c.id === selected) && (
            <SelectItem value={selected}>{sourceFields.find(f => f.id === selected)?.label || selected}</SelectItem>
          )}
          {candidates.map(c => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
        </SelectContent>
      </Select>
    );
  };

  const text = (v: any) => v === undefined || v === null ? '' : Array.isArray(v) ? v.join(',') : String(v);

  return (
    <div className={`space-y-2 min-w-0 ${className || ''}`}>
      {supportsSource && (
        <Select
          value={useSource ? 'field' : 'static'}
          onValueChange={mode => {
            setComparing(mode === 'field');
            onChange({
              value: '',
              valueTo: undefined,
              compareToField: undefined,
              compareToFieldTo: undefined,
            });
          }}
        >
          <SelectTrigger aria-label="Compare with" className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="static">Fixed value</SelectItem>
            <SelectItem value="field">{sourceLabel}</SelectItem>
          </SelectContent>
        </Select>
      )}
      {useSource && supportsSource ? (
        <>
          {sourceSelect('compareToField', filterIsRange(operator) ? 'Start field' : 'Select comparison field')}
          {filterIsRange(operator) && sourceSelect('compareToFieldTo', 'End field')}
        </>
      ) : (
        <TypedFilterValueInput
          label={field?.label || 'Value'}
          field={{
            id: field?.id,
            field_type: type,
            options: field?.options,
            custom_config: field?.custom_config ?? field?.customConfig,
          }}
          operator={operator}
          value={text(condition.value)}
          valueTo={condition.valueTo || ''}
          onChange={value => onChange({ value })}
          onChangeTo={valueTo => onChange({ valueTo })}
        />
      )}
    </div>
  );
}
