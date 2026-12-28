import { useEffect, useId, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { backend as supabase } from '@/services/api';
import { compileFilter, FILTER_OPERATORS, WorkflowFilter, WorkflowFilterCondition } from '@/lib/workflow-filters';
import {
  areFilterFieldsCompatible, EXTRA_FILTER_OPERATORS, filterCategory, filterIsRange,
  filterNeedsIdentity, filterNeedsNoValue, filterSupportsSource, isLayoutFieldType,
  localFilterTimezone, operatorsForFieldType,
} from '@/lib/typed-filters';
import { TypedFilterValueInput } from '@/components/filters/TypedFilterValueInput';
import { Choice } from './automation/common';

interface Field {
  id: string;
  label: string;
  field_type: string;
  options?: unknown;
  custom_config?: unknown;
}

function useFields(formId?: string) {
  const [state, setState] = useState<{ formId?: string; fields: Field[]; loading: boolean; error?: string }>({
    fields: [], loading: Boolean(formId),
  });
  useEffect(() => {
    let cancelled = false;
    if (!formId) {
      setState({ formId, fields: [], loading: false });
      return;
    }
    setState({ formId, fields: [], loading: true });
    Promise.resolve(supabase.from('form_fields')
      .select('id, label, field_type, options, custom_config')
      .eq('form_id', formId)
      .order('field_order'))
      .then(({ data, error }) => {
        if (!cancelled) setState({ formId, fields: (data || []) as Field[], loading: false, error: error?.message });
      })
      .catch((error) => {
        if (!cancelled) setState({ formId, fields: [], loading: false, error: error?.message || 'Failed to load fields' });
      });
    return () => { cancelled = true; };
  }, [formId]);
  if (state.formId !== formId) return { fields: [] as Field[], loading: Boolean(formId), error: undefined };
  return state;
}

const APPROVAL_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'in_review', label: 'In review' },
];

const SYSTEM_FIELDS: Field[] = [
  { id: '__ref', label: 'Record ID', field_type: 'text' },
  { id: '__approval', label: 'Approval status', field_type: 'approval', options: APPROVAL_OPTIONS },
  { id: '__submitted_at', label: 'Submitted at', field_type: 'datetime' },
  { id: '__submitted_by', label: 'Submitted by', field_type: 'user-picker' },
];

function defaultFilterOperator(fieldType?: string): string {
  const operators = operatorsForFieldType(fieldType);
  return operators.some(o => o.value === 'equals') ? 'equals' : operators[0].value;
}

export function typedFilterPatch(fieldType: string | undefined, operator: string): Partial<WorkflowFilterCondition> {
  return {
    operator,
    fieldType: fieldType || 'text',
    value: '',
    valueTo: undefined,
    parentField: undefined,
    parentFieldTo: undefined,
    valueType: 'static',
    timezone: ['date', 'datetime'].includes(filterCategory(fieldType)) ? localFilterTimezone() : undefined,
  };
}

export function filterOperatorOptions(fieldType: string | undefined, current: string) {
  const options = operatorsForFieldType(fieldType);
  if (current && !options.some(o => o.value === current)) {
    const previous = [...FILTER_OPERATORS, ...EXTRA_FILTER_OPERATORS].find(o => o.value === current);
    return [...options, { value: current, label: previous?.label || current }];
  }
  return options;
}

export function filterIdentityHint(operator: string): string | null {
  if (!filterNeedsIdentity(operator)) return null;
  if (operator === 'is_current_record' || operator === 'is_not_current_record') {
    return 'The current record is the record that started this workflow.';
  }
  if (['is_current_user', 'is_not_current_user', 'in_current_user_groups', 'not_in_current_user_groups'].includes(operator)) {
    return 'The current user is the person who started this workflow. Scheduled workflows use the workflow creator.';
  }
  return null;
}

export function LinkedRecordFilterConfig({
  targetFormId, targetFormName, triggerFormId, value, onChange,
  label = 'Filter Child Records (Optional)', description, emptyMessage = 'No filters. All linked child records will be updated.',
}: {
  targetFormId: string;
  targetFormName?: string;
  triggerFormId?: string;
  value?: WorkflowFilter | null;
  onChange: (filter: WorkflowFilter) => void;
  label?: string;
  description?: string;
  emptyMessage?: string;
}) {
  const id = useId();
  const target = useFields(targetFormId);
  const parent = useFields(triggerFormId);
  const filter: WorkflowFilter = value || { conditions: [], logic: '' };
  const conditions = filter.conditions || [];
  const error = useMemo(() => {
    try { compileFilter(value); return ''; }
    catch (e) { return e instanceof Error ? e.message : String(e); }
  }, [value]);

  const update = (index: number, patch: Partial<WorkflowFilterCondition>) => {
    onChange({ ...filter, conditions: conditions.map((c, i) => i === index ? { ...c, ...patch } : c) });
  };
  const allFields = [...target.fields, ...SYSTEM_FIELDS];
  const options = allFields.filter(f => !isLayoutFieldType(f.field_type)).map(f => ({ value: f.id, label: f.label }));
  const initialField = target.fields.find(f => !isLayoutFieldType(f.field_type)) || SYSTEM_FIELDS[0];

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <p className="text-xs text-muted-foreground">
        {description || <>Select linked records using fields from {targetFormName || 'the target form'}. Only linked child records that match will be updated.</>}
      </p>
      {target.loading ? (
        <p className="text-xs text-muted-foreground">Loading fields...</p>
      ) : target.error ? (
        <p role="alert" className="text-xs text-destructive">Could not load fields: {target.error}</p>
      ) : (
        <>
          {conditions.length === 0 && (
            <p className="text-xs text-muted-foreground">{emptyMessage}</p>
          )}
          {conditions.map((c, i) => {
            const field = allFields.find(f => f.id === c.field);
            const fieldType = field?.field_type || c.fieldType;
            const missing = Boolean(c.field && !allFields.some(f => f.id === c.field));
            const needsValue = !filterNeedsNoValue(c.operator);
            const supportsSource = filterSupportsSource(c.operator);
            const category = filterCategory(fieldType);
            const sourceFields: Field[] = [
              ...parent.fields.filter(f => !isLayoutFieldType(f.field_type)),
              { id: '__ref', label: 'Parent Record ID', field_type: category === 'reference' ? 'cross-reference' : 'text' },
              { id: '__submitted_by', label: 'Parent record submitter', field_type: 'user-picker' },
              { id: '__submitted_at', label: 'Parent record submission date', field_type: 'datetime' },
              { id: '__approval', label: 'Parent record approval status', field_type: 'approval' },
            ];
            const sourceOptions = (selected?: string) => {
              const compatible = sourceFields.filter(f => {
                if (c.operator === 'user_in_group' || c.operator === 'user_not_in_group') return filterCategory(f.field_type) === 'group';
                if (c.operator === 'group_contains_user') return filterCategory(f.field_type) === 'user';
                if (['contains', 'not_contains', 'starts_with', 'ends_with', 'file_extension', 'email_domain', 'url_domain'].includes(c.operator)
                  && ['text', 'email'].includes(filterCategory(f.field_type))) return true;
                return areFilterFieldsCompatible(fieldType, f.field_type);
              });
              const result = compatible.map(f => ({ value: f.id, label: f.label }));
              if (selected && !result.some(o => o.value === selected)) {
                const existing = sourceFields.find(f => f.id === selected);
                result.push({ value: selected, label: existing?.label || (selected === '__id' ? 'Parent record internal ID' : 'Unavailable field') });
              }
              return result;
            };
            const hint = filterIdentityHint(c.operator);
            return (
              <div key={i} className="rounded-md border bg-background p-2 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-primary/10 px-1 text-xs font-semibold text-primary">{i + 1}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label={`Remove condition ${i + 1}`}
                    onClick={() => onChange({ conditions: conditions.filter((_, index) => index !== i), logic: '' })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <Choice label={`Condition ${i + 1} field`} value={c.field}
                  onChange={next => {
                    const type = allFields.find(f => f.id === next)?.field_type;
                    update(i, { field: next, ...typedFilterPatch(type, defaultFilterOperator(type)) });
                  }}
                  options={missing ? [...options, { value: c.field, label: 'Unavailable field' }] : options}
                  placeholder="Select field" />
                <Choice label={`Condition ${i + 1} operator`} value={c.operator}
                  onChange={operator => {
                    const patch = typedFilterPatch(fieldType, operator);
                    if (c.valueType === 'parent' && filterSupportsSource(operator)) {
                      patch.valueType = 'parent';
                      const special = (o: string) => ['user_in_group', 'user_not_in_group'].includes(o) ? 'group' : o === 'group_contains_user' ? 'user' : '';
                      if (special(c.operator) === special(operator)) {
                        patch.parentField = c.parentField;
                        if (filterIsRange(operator) && filterIsRange(c.operator)) patch.parentFieldTo = c.parentFieldTo;
                      }
                    }
                    update(i, patch);
                  }}
                  options={filterOperatorOptions(fieldType, c.operator)} />
                {needsValue && supportsSource && (
                  <Choice label={`Condition ${i + 1} compare with`} value={c.valueType || 'static'}
                    onChange={next => update(i, {
                      valueType: next === 'parent' ? 'parent' : 'static',
                      parentField: undefined,
                      parentFieldTo: undefined,
                      value: '',
                      valueTo: undefined,
                      fieldType: fieldType || 'text',
                    })}
                    options={[
                      { value: 'static', label: 'Fixed value' },
                      { value: 'parent', label: label === 'Filter Child Records (Optional)' ? 'Value from parent record' : 'Value from current record' },
                    ]} />
                )}
                {needsValue && (supportsSource && c.valueType === 'parent' ? (
                  <>
                    <Choice label={`Condition ${i + 1} parent field`} value={c.parentField || ''}
                      onChange={parentField => update(i, { parentField, fieldType: fieldType || 'text' })}
                      options={sourceOptions(c.parentField)}
                      placeholder={filterIsRange(c.operator) ? 'Select source field for start' : 'Select parent field'} />
                    {filterIsRange(c.operator) && (
                      <Choice label={`Condition ${i + 1} parent field to`} value={c.parentFieldTo || ''}
                        onChange={parentFieldTo => update(i, { parentFieldTo })}
                        options={sourceOptions(c.parentFieldTo)}
                        placeholder="Select source field for end" />
                    )}
                  </>
                ) : (
                  <TypedFilterValueInput
                    label={`Condition ${i + 1} value`}
                    field={field}
                    operator={c.operator}
                    value={c.value || ''}
                    valueTo={c.valueTo || ''}
                    onChange={next => update(i, { value: next, fieldType: fieldType || 'text' })}
                    onChangeTo={next => update(i, { valueTo: next, fieldType: fieldType || 'text' })}
                  />
                ))}
                {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" disabled={conditions.length >= 30}
            onClick={() => onChange({
              ...filter,
              conditions: [...conditions, {
                ...typedFilterPatch(initialField.field_type, defaultFilterOperator(initialField.field_type)),
                field: initialField.id,
                operator: defaultFilterOperator(initialField.field_type),
                value: '',
              }],
            })}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Add condition
          </Button>
          {conditions.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor={`${id}-logic`} className="text-xs font-medium">Logic expression</Label>
              <Input id={`${id}-logic`} value={filter.logic || ''} className="font-mono"
                placeholder={conditions.map((_, i) => i + 1).join(' AND ')}
                onChange={e => onChange({ ...filter, logic: e.target.value })} />
              <p className="text-xs text-muted-foreground">
                Use condition numbers with AND, OR, NOT, and parentheses, for example (1 AND 2) OR 3. Leave empty to require every condition.
              </p>
            </div>
          )}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </>
      )}
    </div>
  );
}
