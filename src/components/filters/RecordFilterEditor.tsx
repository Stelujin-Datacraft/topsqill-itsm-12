/* eslint-disable @typescript-eslint/no-explicit-any -- Field definitions use several compatible shapes. */
import React, { useEffect, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TypedFilterValueInput, parseFilterChoices, type TypedFilterField } from './TypedFilterValueInput';
import {
  areFilterFieldsCompatible, filterCategory, filterIsRange, filterSupportsSource,
  isLayoutFieldType, normalizeFieldType, operatorsForFieldType, type FilterOperatorOption,
} from '@/lib/typed-filters';
import {
  isTypedRecordFilter, metadataFilterType, recordFilterNeedsNoValue,
  type RecordFilter, type RecordFilterOptions,
} from '@/lib/record-filters';
import { COUNTRIES } from '@/utils/filterUtils';

export interface RecordFilterUpdate extends RecordFilterOptions {
  field?: string;
  operator?: string;
  value?: string;
}

const selectClass = 'flex h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function recordFilterFieldType(field: any, fieldId?: string): string {
  return field?.field_type || field?.type || metadataFilterType(fieldId || field?.id) || 'text';
}

export function recordFilterOperators(type?: string): FilterOperatorOption[] {
  // Reports and tables have no separate current record against which to evaluate these.
  return operatorsForFieldType(type || 'text')
    .filter(o => o.value !== 'is_current_record' && o.value !== 'is_not_current_record');
}

export function changeRecordFilterField(fieldId: string, fields: any[]): RecordFilterUpdate {
  const field = fields.find(f => f.id === fieldId);
  const fieldType = recordFilterFieldType(field, fieldId);
  return {
    field: fieldId,
    operator: recordFilterOperators(fieldType)[0]?.value || 'is_empty',
    value: '',
    valueTo: undefined,
    valueType: 'static',
    parentField: undefined,
    parentFieldTo: undefined,
    typed: true,
    filterScope: 'record',
    fieldType,
  };
}

export function changeRecordFilterOperator(filter: RecordFilter, operator: string, fieldType: string): RecordFilterUpdate {
  const comparing = (filter.valueType === 'parent' || filter.valueType === 'current') && filterSupportsSource(operator);
  return {
    operator,
    value: '',
    valueTo: undefined,
    typed: true,
    filterScope: 'record',
    fieldType,
    valueType: comparing ? filter.valueType : 'static',
    parentField: comparing ? filter.parentField : undefined,
    parentFieldTo: comparing && filterIsRange(operator) ? filter.parentFieldTo : undefined,
  };
}

const LEGACY_LABELS: Record<string, string> = {
  '==': 'Equals', '!=': 'Does not equal', '>': 'Greater than', '<': 'Less than',
  '>=': 'Greater than or equal to', '<=': 'Less than or equal to',
  startsWith: 'Starts with', endsWith: 'Ends with', exists: 'Exists', not_exists: 'Does not exist',
  last_day: 'Yesterday', after: 'After', before: 'Before',
  greater_equal: 'Greater than or equal to', less_equal: 'Less than or equal to',
  contains: 'Contains', not_contains: 'Does not contain', equals: 'Equals', not_equals: 'Does not equal',
  starts_with: 'Starts with', ends_with: 'Ends with', greater_than: 'Greater than',
  less_than: 'Less than', between: 'Between', in: 'Is one of', not_in: 'Is not one of',
  is_empty: 'Is empty', is_not_empty: 'Is not empty',
};

export function recordFilterOperatorLabel(filter: RecordFilter, type?: string): string {
  const found = recordFilterOperators(type || filter.fieldType).find(o => o.value === filter.operator);
  if (found) return found.label;
  return LEGACY_LABELS[filter.operator] || filter.operator;
}

export function recordFilterSummary(filter: RecordFilter, fields: any[] = [], currentFields: any[] = []): string {
  if (filter.valueType === 'parent' || filter.valueType === 'current') {
    const list = filter.valueType === 'current' ? currentFields : fields;
    const name = (id?: string) => list.find(f => f.id === id)?.label || id || '';
    const start = name(filter.parentField);
    const end = filterIsRange(filter.operator) ? ` and ${name(filter.parentFieldTo)}` : '';
    return `${filter.valueType === 'current' ? 'current form: ' : ''}${start}${end}`;
  }
  if (recordFilterNeedsNoValue(filter.operator)) return '';
  const value = filter.value === undefined || filter.value === null ? '' : String(filter.value);
  if (filterIsRange(filter.operator) && filter.valueTo !== undefined && filter.valueTo !== null) {
    return `${value} – ${filter.valueTo}`;
  }
  return value;
}

export function RecordFilterOperatorSelect({
  filter, fieldType, onChange, className = 'h-9 w-44', disabled,
}: {
  filter: RecordFilter;
  fieldType: string;
  onChange: (updates: RecordFilterUpdate) => void;
  className?: string;
  disabled?: boolean;
}) {
  const operators = recordFilterOperators(fieldType);
  const legacy = filter.operator && !operators.some(o => o.value === filter.operator);
  return (
    <Select
      value={filter.operator || undefined}
      onValueChange={operator => onChange(changeRecordFilterOperator(filter, operator, fieldType))}
      disabled={disabled}
    >
      <SelectTrigger aria-label="Filter operator" className={className}>
        <SelectValue placeholder="Operator" />
      </SelectTrigger>
      <SelectContent className="z-[120] max-h-72">
        {legacy && (
          <SelectItem value={filter.operator}>
            {LEGACY_LABELS[filter.operator] || filter.operator}
          </SelectItem>
        )}
        {operators.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const metadataCache = new Map<string, Promise<TypedFilterField | null>>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function useFieldDetails(field: any, type: string): TypedFilterField {
  const id: string | undefined = field?.id;
  const rawId = id && id.includes('.') ? id.split('.').pop()! : id;
  const config = field?.custom_config ?? field?.customConfig;
  const category = filterCategory(type);
  const needsDetails = Boolean(rawId && UUID.test(rawId)
    && (category === 'reference' ? !config
      : ['select', 'multi', 'text'].includes(category) && field?.options === undefined && !config));
  const [loaded, setLoaded] = useState<{ id: string; data: TypedFilterField | null } | null>(null);

  useEffect(() => {
    if (!needsDetails || !rawId) return;
    let cancelled = false;
    let promise = metadataCache.get(rawId);
    if (!promise) {
      promise = import('@/services/api').then(async ({ backend }) => {
        const { data, error } = await backend.from('form_fields')
          .select('id, field_type, options, custom_config').eq('id', rawId).maybeSingle();
        if (error) throw new Error(error.message);
        return data as TypedFilterField | null;
      }).catch(() => {
        metadataCache.delete(rawId);
        return null;
      });
      metadataCache.set(rawId, promise);
    }
    void promise.then(data => { if (!cancelled) setLoaded({ id: rawId, data }); });
    return () => { cancelled = true; };
  }, [needsDetails, rawId]);

  const details = needsDetails && loaded?.id === rawId ? loaded.data : null;
  let customConfig = config ?? details?.custom_config;
  if (typeof customConfig === 'string') {
    try { customConfig = JSON.parse(customConfig); } catch { customConfig = undefined; }
  }
  let options = field?.options ?? details?.options;
  if (!parseFilterChoices(options).length && customConfig && typeof customConfig === 'object') {
    const c = customConfig as Record<string, unknown>;
    options = c.options ?? c.choices ?? options;
  }
  if (normalizeFieldType(type) === 'country' && !parseFilterChoices(options).length) {
    options = COUNTRIES.map(c => ({ value: c.code, label: `${c.name} (${c.code})` }));
  }
  return { id, field_type: type, options, custom_config: customConfig };
}

function rangeStart(filter: RecordFilter): [string, string] {
  const value = filter.value === undefined || filter.value === null ? '' : String(filter.value);
  if (Array.isArray(filter.value)) return [String(filter.value[0] ?? ''), String(filter.value[1] ?? '')];
  if (filter.valueTo !== undefined && filter.valueTo !== null) return [value, String(filter.valueTo)];
  if (value.includes(',')) {
    const [start, ...rest] = value.split(',');
    return [start.trim(), rest.join(',').trim()];
  }
  return [value, ''];
}

export function RecordFilterValueEditor({
  filter, fields, onChange, legacyInput, currentFields,
}: {
  filter: RecordFilter;
  fields: any[];
  onChange: (updates: RecordFilterUpdate) => void;
  legacyInput?: React.ReactNode;
  currentFields?: any[];
}) {
  const field = fields.find(f => f.id === filter.field);
  const type = recordFilterFieldType(field, filter.field) || filter.fieldType || 'text';
  const details = useFieldDetails(field, type);
  if (!filter.field) return null;
  if (recordFilterNeedsNoValue(filter.operator)) return null;

  const typed = isTypedRecordFilter(filter);
  const category = filterCategory(type);
  const compatible = (list: any[], excludeSelf: boolean) => list.filter(f => {
    if (!f?.id || (excludeSelf && f.id === filter.field)) return false;
    const other = recordFilterFieldType(f);
    if (isLayoutFieldType(other)) return false;
    const otherCategory = filterCategory(other);
    if (category === 'presence' || otherCategory === 'presence') return false;
    if (filter.operator === 'user_in_group' || filter.operator === 'user_not_in_group') return otherCategory === 'group';
    if (filter.operator === 'group_contains_user') return otherCategory === 'user';
    return areFilterFieldsCompatible(type, other);
  });
  const sameFields = compatible(fields, true);
  const sourceFields = currentFields ? compatible(currentFields, false) : [];
  const supportsSource = filterSupportsSource(filter.operator) || (
    !typed && filterSupportsSource(({
      '==': 'equals', '!=': 'not_equals', '>': 'greater_than', '<': 'less_than',
      '>=': 'greater_or_equal', '<=': 'less_or_equal', startsWith: 'starts_with', endsWith: 'ends_with',
    } as Record<string, string>)[(filter as RecordFilter).operator] || (filter as RecordFilter).operator)
  );
  const mode = filter.valueType === 'parent' || filter.valueType === 'current' ? filter.valueType : 'static';
  const comparisonFields = mode === 'current' ? sourceFields : sameFields;
  const label = field?.label || 'Value';

  const canonical = ({
    '==': 'equals', '!=': 'not_equals', '>': 'greater_than', '<': 'less_than',
    '>=': 'greater_or_equal', '<=': 'less_or_equal', startsWith: 'starts_with', endsWith: 'ends_with',
  } as Record<string, string>)[filter.operator] || filter.operator;

  const setMode = (next: string) => {
    if (next === 'legacy') return;
    if (next === 'static') {
      onChange({
        typed: true, filterScope: 'record', fieldType: type, operator: canonical, value: '', valueTo: undefined,
        valueType: 'static', parentField: undefined, parentFieldTo: undefined,
      });
      return;
    }
    onChange({
      typed: true, filterScope: 'record', fieldType: type, operator: canonical, value: '', valueTo: undefined,
      valueType: next as 'parent' | 'current', parentField: '', parentFieldTo: undefined,
    });
  };

  const [start, end] = rangeStart(filter);
  const value = filter.value === undefined || filter.value === null
    ? ''
    : Array.isArray(filter.value) ? filter.value.join(',') : String(filter.value);

  const showMode = supportsSource && (sameFields.length > 0 || sourceFields.length > 0 || mode !== 'static' || !typed);
  const useLegacy = !typed && legacyInput !== undefined;

  return (
    <div className="flex-1 min-w-[10rem] space-y-1.5">
      {showMode && (
        <select
          aria-label={`Comparison source for ${label}`}
          className={`${selectClass} h-8 text-xs`}
          value={useLegacy ? 'legacy' : mode}
          onChange={e => setMode(e.target.value)}
        >
          {useLegacy && <option value="legacy">Saved filter value</option>}
          <option value="static">{useLegacy ? 'Fixed value (field-specific)' : 'Fixed value'}</option>
          {(sameFields.length > 0 || mode === 'parent') && (
            <option value="parent">Another field in this record</option>
          )}
          {(sourceFields.length > 0 || mode === 'current') && (
            <option value="current">Field in the current form</option>
          )}
        </select>
      )}
      {mode !== 'static' ? (
        <div className="space-y-1.5">
          <select
            aria-label={filterIsRange(filter.operator) ? `Start field for ${label}` : `Compare ${label} with field`}
            className={selectClass}
            value={filter.parentField || ''}
            onChange={e => onChange({ parentField: e.target.value })}
          >
            <option value="">{filterIsRange(filter.operator) ? 'Select start field' : 'Select field'}</option>
            {filter.parentField && !comparisonFields.some(f => f.id === filter.parentField) && (
              <option value={filter.parentField}>{filter.parentField}</option>
            )}
            {comparisonFields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
          {filterIsRange(filter.operator) && (
            <select
              aria-label={`End field for ${label}`}
              className={selectClass}
              value={filter.parentFieldTo || ''}
              onChange={e => onChange({ parentFieldTo: e.target.value })}
            >
              <option value="">Select end field</option>
              {comparisonFields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          )}
        </div>
      ) : useLegacy ? legacyInput : filterIsRange(filter.operator) ? (
        <TypedFilterValueInput
          label={label}
          field={details}
          operator={filter.operator}
          value={start}
          valueTo={end}
          onChange={v => onChange({ value: v, valueTo: end })}
          onChangeTo={v => onChange({ value: start, valueTo: v })}
        />
      ) : (
        <TypedFilterValueInput
          label={label}
          field={details}
          operator={filter.operator}
          value={value}
          onChange={v => onChange({ value: v })}
        />
      )}
    </div>
  );
}
