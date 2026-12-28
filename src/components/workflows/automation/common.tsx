import React, { useEffect, useId, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { backend as supabase } from '@/services/api';
import { compileFilter, FILTER_OPERATORS, WorkflowFilter, WorkflowFilterCondition } from '@/lib/workflow-filters';
import {
  EXTRA_FILTER_OPERATORS, filterCategory, filterNeedsNoValue, isLayoutFieldType,
  localFilterTimezone, operatorsForFieldType, validateTypedFilter,
} from '@/lib/typed-filters';
import { TypedFilterValueInput } from '@/components/filters/TypedFilterValueInput';

export async function workflowApi<T = any>(operation: string, body: Record<string, any> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('manage-workflows', {
    body: { ...body, operation },
  });
  if (error) throw new Error(error.message || 'Workflow request failed');
  if (!data) throw new Error('The workflow service returned no response');
  if ((data as any).success === false) throw new Error((data as any).error || 'Workflow request failed');
  return data as T;
}

export interface FilterField {
  id: string;
  label: string;
  field_type?: string;
  options?: unknown;
  custom_config?: unknown;
}

export function useFormFieldList(formId?: string | null) {
  const [fields, setFields] = useState<FilterField[]>([]);
  useEffect(() => {
    let cancelled = false;
    setFields([]);
    if (!formId) return;
    void (async () => {
      const { data } = await supabase.from('form_fields')
        .select('id, label, field_type, options, custom_config').eq('form_id', formId).order('field_order');
      if (!cancelled) setFields((data || []) as FilterField[]);
    })();
    return () => { cancelled = true; };
  }, [formId]);
  return fields;
}

export function Choice({ label, value, onChange, options, placeholder, disabled, className = '' }: {
  label: string;
  value: string | number | null | undefined;
  onChange: (value: string) => void;
  options: Array<{ value: string | number; label: string; disabled?: boolean }>;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={`space-y-1 min-w-0 ${className}`}>
      <Label htmlFor={id} className="text-xs font-medium">{label}</Label>
      <select
        id={id}
        aria-label={label}
        className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        value={value ?? ''}
        disabled={disabled}
        onChange={e => onChange(e.target.value)}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map(o => <option key={String(o.value)} value={o.value} disabled={o.disabled}>{o.label}</option>)}
      </select>
    </div>
  );
}

export function WorkflowFilterEditor({ value, onChange, fields, includeJobStatus = false }: {
  value?: WorkflowFilter | null;
  onChange: (filter: WorkflowFilter) => void;
  fields: FilterField[];
  includeJobStatus?: boolean;
}) {
  const filter: WorkflowFilter = value || { conditions: [], logic: '' };
  const conditions = filter.conditions || [];
  const logicId = useId();
  const error = useMemo(() => {
    try {
      compileFilter(filter);
      (filter.conditions || []).forEach((c, i) => { if (c.fieldType) validateTypedFilter(c, i, false); });
      return '';
    } catch (e) { return e instanceof Error ? e.message : String(e); }
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (index: number, patch: Partial<WorkflowFilterCondition>) => {
    onChange({ ...filter, conditions: conditions.map((c, i) => i === index ? { ...c, ...patch } : c) });
  };
  const allFields: FilterField[] = [
    { id: '__ref', label: 'Record ID', field_type: 'text' },
    ...fields.filter(f => !isLayoutFieldType(f.field_type)),
    { id: '__approval', label: 'Approval status', field_type: 'approval', options: [
      { value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' },
      { value: 'rejected', label: 'Rejected' }, { value: 'in_review', label: 'In review' },
    ] },
    { id: '__submitted_at', label: 'Submitted at', field_type: 'datetime' },
    { id: '__submitted_by', label: 'Submitted by', field_type: 'user-picker' },
    ...(includeJobStatus ? [{
      id: '__job_status', label: 'Latest workflow status', field_type: 'select',
      options: ['completed', 'failed', 'waiting', 'running', 'paused', 'cancelled', 'never_run'].map(s => ({ value: s, label: humanize(s) })),
    }] : []),
  ];
  const options = allFields.map(f => ({ value: f.id, label: f.label }));
  const initialField = fields.find(f => !isLayoutFieldType(f.field_type)) || allFields[0];

  return (
    <div className="space-y-2">
      {conditions.length === 0 && <p className="text-xs text-muted-foreground">No filters. All records match.</p>}
      {conditions.map((c, i) => {
        const field = allFields.find(f => f.id === c.field);
        const fieldType = field?.field_type || c.fieldType || 'text';
        const operators = operatorsForFieldType(fieldType)
          .filter(o => o.value !== 'is_current_record' && o.value !== 'is_not_current_record');
        if (!operators.some(o => o.value === c.operator)) {
          const previous = [...FILTER_OPERATORS, ...EXTRA_FILTER_OPERATORS].find(o => o.value === c.operator);
          operators.push({ value: c.operator, label: previous?.label || c.operator });
        }
        const timezone = ['date', 'datetime'].includes(filterCategory(fieldType)) ? localFilterTimezone() : undefined;
        return (
        <div key={i} className="rounded-md border bg-background p-2 space-y-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-primary/10 px-1 text-xs font-semibold text-primary">{i + 1}</span>
            <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label={`Remove condition ${i + 1}`}
              onClick={() => onChange({ conditions: conditions.filter((_, index) => index !== i), logic: '' })}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Choice className="flex-1 min-w-[120px]" label={`Condition ${i + 1} field`} value={c.field}
              onChange={next => {
                const type = allFields.find(f => f.id === next)?.field_type || 'text';
                update(i, {
                  field: next, operator: operatorsForFieldType(type).some(o => o.value === 'equals') ? 'equals' : operatorsForFieldType(type)[0].value,
                  value: '', valueTo: undefined, fieldType: type,
                  timezone: ['date', 'datetime'].includes(filterCategory(type)) ? localFilterTimezone() : undefined,
                });
              }} options={options} placeholder="Select field" />
            <Choice className="flex-1 min-w-[120px]" label={`Condition ${i + 1} operator`} value={c.operator}
              onChange={operator => update(i, { operator, value: '', valueTo: undefined, fieldType, timezone })} options={operators} />
            {!filterNeedsNoValue(c.operator) && (
              <div className="flex-1 min-w-[120px]">
                <TypedFilterValueInput label={`Condition ${i + 1} value`} field={field || { field_type: fieldType }}
                  operator={c.operator} value={c.value || ''} valueTo={c.valueTo || ''}
                  onChange={next => update(i, { value: next, fieldType })}
                  onChangeTo={next => update(i, { valueTo: next, fieldType })} />
              </div>
            )}
          </div>
          {['is_current_user', 'is_not_current_user', 'in_current_user_groups', 'not_in_current_user_groups'].includes(c.operator) && (
            <p className="text-xs text-muted-foreground">The current user is the person running this action. Scheduled workflows use the workflow creator.</p>
          )}
        </div>
        );
      })}
      <Button type="button" variant="outline" size="sm" disabled={conditions.length >= 30}
        onClick={() => {
        const type = initialField.field_type || 'text';
        const available = operatorsForFieldType(type);
        const operator = available.some(o => o.value === 'equals') ? 'equals' : available[0].value;
        onChange({ ...filter, conditions: [...conditions, {
          field: initialField.id, operator, value: '', fieldType: type,
          timezone: ['date', 'datetime'].includes(filterCategory(type)) ? localFilterTimezone() : undefined,
        }] });
      }}>
        <Plus className="h-3.5 w-3.5 mr-1" /> Add condition
      </Button>
      {conditions.length > 0 && (
        <div className="space-y-1">
          <Label htmlFor={logicId} className="text-xs font-medium">Logic expression</Label>
          <Input id={logicId} value={filter.logic || ''} className="font-mono"
            placeholder={conditions.map((_, i) => i + 1).join(' AND ')}
            onChange={e => onChange({ ...filter, logic: e.target.value })} />
          <p className="text-xs text-muted-foreground">
            Use condition numbers with AND, OR, NOT, and parentheses, for example (1 AND 2) OR 3. Leave empty to require every condition.
          </p>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </div>
      )}
    </div>
  );
}

export function humanize(value?: string | null): string {
  if (!value) return '—';
  const s = String(value).replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function formatDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

export function duration(start?: string | null, end?: string | null): string {
  if (!start || !end) return '—';
  return formatDuration(new Date(end).getTime() - new Date(start).getTime());
}

export function formatDuration(ms?: number | null): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)} min ${Math.floor((ms % 60000) / 1000)} s`;
  return `${Math.floor(ms / 3600000)} h ${Math.floor((ms % 3600000) / 60000)} min`;
}

export function StatusBadge({ status }: { status?: string | null }) {
  const colors: Record<string, string> = {
    completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    failed: 'bg-red-50 text-red-700 border-red-200',
    processing: 'bg-blue-50 text-blue-700 border-blue-200',
    running: 'bg-blue-50 text-blue-700 border-blue-200',
    pending: 'bg-amber-50 text-amber-700 border-amber-200',
    waiting: 'bg-violet-50 text-violet-700 border-violet-200',
    paused: 'bg-violet-50 text-violet-700 border-violet-200',
    skipped: 'bg-orange-50 text-orange-700 border-orange-200',
    cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
  };
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${colors[status || ''] || 'bg-muted text-muted-foreground'}`}>
      {humanize(status)}
    </span>
  );
}

export function displayValue(value: any): string {
  if (value === null || value === undefined || value === '') return '';
  if (Array.isArray(value)) return value.map(displayValue).filter(Boolean).join(', ');
  if (typeof value === 'object') {
    return String(value.submission_ref_id ?? value.label ?? value.name ?? value.value ?? JSON.stringify(value));
  }
  return String(value);
}

export const SOURCE_OPTIONS = [
  { value: 'form_submission', label: 'Form submission' },
  { value: 'manual', label: 'Manual' },
  { value: 'workflow', label: 'Another workflow' },
  { value: 'schedule', label: 'Schedule' },
  { value: 'restart', label: 'Restart' },
  { value: 'node_change', label: 'Move to node' },
  { value: 'node_skip', label: 'Skip node' },
  { value: 'api', label: 'API' },
  { value: 'bulk', label: 'Bulk' },
];

export function sourceLabel(source?: string) {
  return SOURCE_OPTIONS.find(s => s.value === source)?.label || humanize(source);
}
