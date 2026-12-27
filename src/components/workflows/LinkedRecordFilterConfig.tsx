import { useEffect, useId, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { backend as supabase } from '@/services/api';
import { compileFilter, FILTER_OPERATORS, WorkflowFilter, WorkflowFilterCondition } from '@/lib/workflow-filters';
import { Choice } from './automation/common';

interface Field {
  id: string;
  label: string;
  field_type: string;
  options?: unknown;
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
      .select('id, label, field_type, options')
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

function fieldOptions(field?: Field): Array<{ value: string; label: string }> {
  if (!field) return [];
  let raw = field.options;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(raw)) return [];
  const result: Array<{ value: string; label: string }> = [];
  for (const option of raw) {
    if (typeof option === 'string' || typeof option === 'number') {
      result.push({ value: String(option), label: String(option) });
    } else if (option && typeof option === 'object') {
      const value = option.value ?? option.label;
      if (value !== undefined && value !== null) {
        result.push({ value: String(value), label: String(option.label ?? value) });
      }
    }
  }
  return result.filter((o, i) => result.findIndex(x => x.value === o.value) === i);
}

const SYSTEM_FIELDS = [
  { value: '__ref', label: 'Record ID' },
  { value: '__approval', label: 'Approval status' },
  { value: '__submitted_at', label: 'Submitted at' },
  { value: '__submitted_by', label: 'Submitted by (user ID)' },
];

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
  const options = [
    ...target.fields.map(f => ({ value: f.id, label: f.label })),
    ...SYSTEM_FIELDS,
  ];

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
            const field = target.fields.find(f => f.id === c.field);
            const choices = c.field === '__approval'
              ? [
                  { value: 'pending', label: 'Pending' },
                  { value: 'approved', label: 'Approved' },
                  { value: 'rejected', label: 'Rejected' },
                  { value: 'in_review', label: 'In Review' },
                ]
              : fieldOptions(field);
            const missing = Boolean(c.field && !options.some(o => o.value === c.field));
            const needsValue = !['is_empty', 'is_not_empty'].includes(c.operator);
            const inputType = ['number', 'currency'].includes(field?.field_type || '') && c.operator !== 'in'
              ? 'number'
              : field?.field_type === 'date' && c.operator !== 'in' ? 'date' : 'text';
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
                  onChange={next => update(i, { field: next, value: '' })}
                  options={missing ? [...options, { value: c.field, label: 'Unavailable field' }] : options}
                  placeholder="Select field" />
                <Choice label={`Condition ${i + 1} operator`} value={c.operator}
                  onChange={operator => update(i, { operator })} options={FILTER_OPERATORS} />
                {needsValue && (
                  <>
                    <Choice label={`Condition ${i + 1} compare with`} value={c.valueType || 'static'}
                      onChange={next => update(i, {
                        valueType: next === 'parent' ? 'parent' : 'static',
                        parentField: undefined,
                        value: '',
                      })}
                      options={[
                        { value: 'static', label: 'Fixed value' },
                        { value: 'parent', label: label === 'Filter Child Records (Optional)' ? 'Value from parent record' : 'Value from current record' },
                      ]} />
                    {c.valueType === 'parent' ? (
                      <Choice label={`Condition ${i + 1} parent field`} value={c.parentField || ''}
                        onChange={parentField => update(i, { parentField })}
                        options={[
                          ...parent.fields.map(f => ({ value: f.id, label: f.label })),
                          { value: '__ref', label: 'Parent Record ID' },
                        ]}
                        placeholder="Select parent field" />
                    ) : choices.length > 0 && ['equals', 'not_equals'].includes(c.operator) ? (
                      <Choice label={`Condition ${i + 1} value`} value={c.value || ''}
                        onChange={next => update(i, { value: next })}
                        options={c.value && !choices.some(o => o.value === c.value)
                          ? [...choices, { value: c.value, label: c.value }] : choices}
                        placeholder="Select value" />
                    ) : (
                      <div className="space-y-1">
                        <Label htmlFor={`${id}-${i}`} className="text-xs font-medium">Condition {i + 1} value</Label>
                        <Input id={`${id}-${i}`} type={inputType} className="h-9" value={c.value || ''}
                          placeholder={c.operator === 'in' ? 'Comma-separated values' : 'Value'}
                          onChange={e => update(i, { value: e.target.value })} />
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" disabled={conditions.length >= 30}
            onClick={() => onChange({
              ...filter,
              conditions: [...conditions, { field: target.fields[0]?.id || '__ref', operator: 'equals', value: '' }],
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
