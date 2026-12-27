import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FormConditionOperator, FormConditionValue } from '@/components/rules/FormConditionEditor';
import type { ConditionEditorField } from '@/components/rules/FormConditionEditor';
import { compatibleConditionFields, typedConditionPatch } from '@/lib/form-conditions';
import type { FormCondition } from '@/lib/form-conditions';
import { QUERY_FILTER_TYPES, queryConditionReady } from '@/lib/query-result-filters';
import type { QueryResultCondition } from '@/lib/query-result-filters';

export interface QueryTypedFiltersProps {
  filters: QueryResultCondition[];
  onChange: (filters: QueryResultCondition[]) => void;
  logic: 'and' | 'or';
  onLogicChange: (logic: 'and' | 'or') => void;
  fields: ConditionEditorField[];
  formFields?: ConditionEditorField[];
}

export function QueryTypedFilters({
  filters, onChange, logic, onLogicChange, fields, formFields = [],
}: QueryTypedFiltersProps) {
  const update = (index: number, patch: Partial<FormCondition>) => {
    onChange(filters.map((f, i) => i === index ? { ...f, ...patch, typed: true } : f));
  };
  const create = (field: ConditionEditorField, id?: string): QueryResultCondition => ({
    ...typedConditionPatch(field.field_type),
    id: id || `query-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    field: field.id,
  });

  return (
    <div className="space-y-2 pt-2 border-t border-border/50">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          disabled={fields.length === 0}
          onClick={() => { if (fields[0]) onChange([...filters, create(fields[0])]); }}
        >
          <Plus className="h-3 w-3 mr-1" /> Add condition
        </Button>
        {filters.length > 1 && (
          <Select value={logic} onValueChange={v => onLogicChange(v as 'and' | 'or')}>
            <SelectTrigger aria-label="Combine conditions" className="w-[190px] h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="and">Match all conditions</SelectItem>
              <SelectItem value="or">Match any condition</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      {filters.map((filter, index) => {
        const column = fields.find(f => f.id === filter.field);
        const type = filter.fieldType || column?.field_type || 'text';
        const field: ConditionEditorField = {
          ...column,
          id: filter.field,
          label: column?.label || filter.field,
          field_type: type,
        };
        const comparisons: ConditionEditorField[] = [
          ...fields.filter(f => f.id !== filter.field).map(f => ({
            ...f, id: `column:${f.id}`, label: `Column: ${f.label}`,
          })),
          ...formFields,
        ];
        return (
          <div key={filter.id || index} className="flex flex-wrap items-start gap-2 rounded-md border bg-background p-2">
            <Select
              value={filter.field}
              onValueChange={value => {
                const next = fields.find(f => f.id === value);
                if (next) update(index, create(next, filter.id));
              }}
            >
              <SelectTrigger aria-label="Condition column" className="w-[150px] h-9 text-xs">
                <SelectValue placeholder="Column" />
              </SelectTrigger>
              <SelectContent>
                {!column && <SelectItem value={filter.field}>{filter.field}</SelectItem>}
                {fields.map(f => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}
              </SelectContent>
            </Select>

            <Select
              value={type}
              onValueChange={value => {
                const patch = typedConditionPatch(value, filter.operator);
                const keep = patch.operator === filter.operator;
                update(index, {
                  ...patch,
                  ...(keep ? {
                    value: filter.value,
                    valueTo: filter.valueTo,
                    compareToField: filter.compareToField,
                    compareToFieldTo: filter.compareToFieldTo,
                  } : {}),
                });
              }}
            >
              <SelectTrigger aria-label="Column type" className="w-[140px] h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {QUERY_FILTER_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
              </SelectContent>
            </Select>

            <FormConditionOperator
              condition={filter}
              field={field}
              className="w-[190px] h-9 text-xs"
              onChange={patch => {
                const next = { ...patch };
                if (next.compareToField && !compatibleConditionFields(
                  comparisons.filter(c => c.id === next.compareToField), type, next.operator || '',
                ).length) {
                  next.compareToField = undefined;
                  next.compareToFieldTo = undefined;
                }
                update(index, next);
              }}
            />

            <div className="flex-1 min-w-[200px]">
              <FormConditionValue
                key={`${filter.field}:${type}:${filter.operator}`}
                condition={filter}
                field={field}
                sourceFields={comparisons}
                sourceLabel="Another column or current form field"
                onChange={patch => update(index, patch)}
              />
              {!queryConditionReady(filter) && (
                <p className="text-xs text-muted-foreground mt-1">Complete this condition to apply it.</p>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              aria-label="Remove condition"
              onClick={() => onChange(filters.filter((_, i) => i !== index))}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
