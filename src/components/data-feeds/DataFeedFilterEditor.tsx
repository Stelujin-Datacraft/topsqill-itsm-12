/* eslint-disable @typescript-eslint/no-explicit-any -- Field options vary by field type. */
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Trash2 } from 'lucide-react';
import { FormConditionOperator, FormConditionValue } from '@/components/rules/FormConditionEditor';
import type { ConditionEditorField } from '@/components/rules/FormConditionEditor';
import { FilterValueInput } from './FilterValueInput';
import { FILTER_OPERATORS, getOperatorsForFieldType } from '@/types/dataFeed';
import type { FilterOperator, SourceFilter } from '@/types/dataFeed';
import { filterCategory, filterNeedsIdentity, isLayoutFieldType } from '@/lib/typed-filters';
import { isConditionField, typedConditionPatch } from '@/lib/form-conditions';
import type { FormCondition } from '@/lib/form-conditions';

export interface FeedFilterField {
  id: string;
  label: string;
  field_type: string;
  options?: { label: string; value: string }[];
  custom_config?: any;
}

export const FEED_METADATA_FIELDS: FeedFilterField[] = [
  { id: '__submitted_at__', label: 'Submitted at', field_type: 'datetime' },
  { id: '__submitted_by__', label: 'Submitted by', field_type: 'user-picker' },
  { id: '__approval_status__', label: 'Approval status', field_type: 'approval' },
];

export function feedFilterFieldType(type?: string): string {
  const t = String(type || 'text');
  switch (t.toLowerCase()) {
    case 'string': return 'text';
    case 'array': return 'multi-select';
    case 'lifecycle': return 'select';
    case 'int': case 'float': case 'double': return 'number';
    default: return t;
  }
}

export function feedFilterFields(fields: FeedFilterField[], isForm: boolean): FeedFilterField[] {
  const result: FeedFilterField[] = fields.filter(f => !isLayoutFieldType(f.field_type)).map(f => {
    let options = f.options;
    if ((!options || !Array.isArray(options) || options.length === 0)
        && f.field_type === 'lifecycle' && Array.isArray(f.custom_config?.stages)) {
      options = f.custom_config.stages.map((stage: any) => typeof stage === 'string'
        ? { label: stage, value: stage }
        : {
            label: String(stage.label || stage.name || stage.value || stage.id || ''),
            value: String(stage.value || stage.id || stage.label || stage.name || ''),
          });
    }
    return { ...f, field_type: feedFilterFieldType(f.field_type), options };
  });
  if (isForm) {
    for (const meta of FEED_METADATA_FIELDS) {
      if (!result.some(f => f.id === meta.id)) result.push(meta);
    }
  }
  return result;
}

export function feedFilterPatch(patch: Partial<FormCondition>): Partial<SourceFilter> {
  return patch as Partial<SourceFilter>;
}

export function DataFeedFilterEditor({
  filter, index, sourceFields, targetFields, onChange, onRemove,
}: {
  filter: SourceFilter;
  index: number;
  sourceFields: FeedFilterField[];
  targetFields: FeedFilterField[];
  onChange: (patch: Partial<SourceFilter>) => void;
  onRemove: () => void;
}) {
  const selected = sourceFields.find(f => f.id === filter.fieldId);
  const field = selected || (filter.fieldId
    ? { id: filter.fieldId, label: filter.fieldName || filter.fieldId, field_type: feedFilterFieldType(filter.fieldType) }
    : undefined);
  const fieldType = field?.field_type || filter.fieldType || 'text';
  const legacyOperator = getOperatorsForFieldType(fieldType).find(op => op.value === filter.operator);

  const comparisons: ConditionEditorField[] = [
    ...sourceFields.filter(f => f.id !== filter.fieldId && isConditionField(f))
      .map(f => ({ ...f, id: `source:${f.id}`, label: `Source: ${f.label}` })),
    ...targetFields.filter(isConditionField)
      .map(f => ({ ...f, id: `target:${f.id}`, label: `Matched target: ${f.label}` })),
  ];
  const origin = filter.compareSource || 'source';

  const updateValue = (patch: Partial<FormCondition>) => {
    const next: Partial<SourceFilter> = feedFilterPatch({ ...patch });
    let nextOrigin = filter.compareSource;
    for (const key of ['compareToField', 'compareToFieldTo'] as const) {
      const value = patch[key];
      if (typeof value === 'string' && (value.startsWith('source:') || value.startsWith('target:'))) {
        const split = value.indexOf(':');
        const chosen = value.slice(0, split) as 'source' | 'target';
        next[key] = value.slice(split + 1);
        if (chosen !== (nextOrigin || 'source')) {
          const other = key === 'compareToField' ? 'compareToFieldTo' : 'compareToField';
          next[other] = undefined;
        }
        nextOrigin = chosen;
        next.compareSource = chosen;
      }
    }
    if ('compareToField' in patch && !patch.compareToField) next.compareSource = undefined;
    onChange(next);
  };

  return (
    <div className="flex flex-wrap items-start gap-2 p-3 border rounded-lg bg-muted/30">
      <Badge variant="secondary" className="shrink-0 w-6 h-6 flex items-center justify-center p-0 text-xs font-bold mt-2">
        {filter.id || index + 1}
      </Badge>

      <Select
        value={filter.fieldId}
        onValueChange={value => {
          const f = sourceFields.find(item => item.id === value);
          if (!f) return;
          onChange({
            ...feedFilterPatch(typedConditionPatch(f.field_type)),
            fieldId: value,
            fieldName: f.label,
            fieldType: f.field_type,
            compareSource: undefined,
          });
        }}
      >
        <SelectTrigger aria-label="Filter field" className="w-[180px]">
          <SelectValue placeholder="Select field" />
        </SelectTrigger>
        <SelectContent>
          {filter.fieldId && !selected && (
            <SelectItem value={filter.fieldId}>{filter.fieldName || filter.fieldId}</SelectItem>
          )}
          {sourceFields.map(f => (
            <SelectItem key={f.id} value={f.id}>
              <span className="flex items-center gap-2">
                {f.label}
                <span className="text-xs text-muted-foreground">({f.field_type})</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <FormConditionOperator
        condition={{ ...filter, field: filter.fieldId }}
        field={field}
        legacyOperators={FILTER_OPERATORS as { value: FilterOperator; label: string }[]}
        className="w-[190px]"
        onChange={patch => onChange({
          ...feedFilterPatch(patch),
          compareSource: patch.compareToField ? filter.compareSource : undefined,
        })}
      />

      {filter.typed && filter.fieldId ? (
        <div className="flex-1 min-w-[220px] space-y-1">
          <FormConditionValue
            key={`${filter.fieldId}:${filter.operator}`}
            condition={{
              ...filter,
              field: filter.fieldId,
              compareToField: filter.compareToField ? `${origin}:${filter.compareToField}` : undefined,
              compareToFieldTo: filter.compareToFieldTo ? `${origin}:${filter.compareToFieldTo}` : undefined,
            }}
            field={field}
            sourceFields={comparisons}
            sourceLabel="Source or target form field"
            onChange={updateValue}
          />
          {filter.compareSource === 'target' && filter.compareToField && (
            <p className="text-xs text-muted-foreground">Compared with each matched target record.</p>
          )}
          {filterNeedsIdentity(filter.operator) && ['user', 'group', 'access'].includes(filterCategory(fieldType)) && (
            <p className="text-xs text-muted-foreground">
              Uses the user running the feed, or the feed creator for scheduled runs.
            </p>
          )}
        </div>
      ) : legacyOperator?.requiresValue !== false && filter.fieldId ? (
        <FilterValueInput
          fieldType={fieldType}
          value={filter.value}
          onChange={value => onChange({ value })}
          field={field}
          operator={filter.operator}
          className="flex-1 min-w-[150px]"
        />
      ) : null}

      <Button type="button" variant="ghost" size="icon" aria-label="Remove filter" onClick={onRemove}>
        <Trash2 className="h-4 w-4 text-module-compliance" />
      </Button>
    </div>
  );
}
