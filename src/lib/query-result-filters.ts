/* eslint-disable @typescript-eslint/no-explicit-any -- Query results contain arbitrary column values. */
import { evaluateFormCondition, normalizeConditionValue } from './form-conditions';
import type { FormCondition } from './form-conditions';
import { filterItems, filterText, validateTypedFilter } from './typed-filters';
import type { FilterIdentity } from './typed-filters';

export interface QueryResultCondition extends FormCondition {
  typed: true;
  field: string;
  operator: string;
}

export const QUERY_FILTER_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'email', label: 'Email' },
  { value: 'url', label: 'URL' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'datetime', label: 'Date and time' },
  { value: 'time', label: 'Time' },
  { value: 'select', label: 'Select' },
  { value: 'multi-select', label: 'Multiple values' },
  { value: 'toggle', label: 'Yes / No' },
  { value: 'user-picker', label: 'User' },
  { value: 'group-picker', label: 'Group' },
  { value: 'submission-access', label: 'Submission access' },
  { value: 'cross-reference', label: 'Cross-reference' },
  { value: 'file', label: 'File' },
];

function parse(value: any): any {
  if (typeof value === 'string') {
    const s = value.trim();
    if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
      try { return JSON.parse(s); } catch { return value; }
    }
  }
  return value;
}

export function inferQueryColumnType(column: string, values: any[]): string {
  const name = column.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
  const sample = values.map(parse).filter(v => v !== undefined && v !== null && v !== '').slice(0, 100);
  const all = (test: (v: any) => boolean) => sample.length > 0 && sample.every(test);

  if (all(v => typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && ('users' in v || 'groups' in v))) {
    return 'submission-access';
  }
  if (/(^|_)(groups?|assigned_group|group_id|group_ids)($|_)/.test(name)) return 'group-picker';
  if (/(^|_)(users?|assignee|assigned_to|submitted_by|created_by|updated_by|owner|requested_by)($|_)/.test(name)) {
    return 'user-picker';
  }
  if (/(^|_)(files?|attachments?|images?)($|_)/.test(name)) return 'file';
  if (/(^|_)(cross_ref|cross_reference|linked_records?)($|_)/.test(name)) return 'cross-reference';

  if (all(v => typeof v === 'boolean')) return 'toggle';
  if (all(v => v instanceof Date)) return 'datetime';
  if (all(v => Array.isArray(v))) return 'multi-select';
  if (all(v => typeof v === 'number' || (typeof v === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim())))) {
    return 'number';
  }
  if (all(v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v))) return 'date';
  if (all(v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v))) return 'datetime';
  if (all(v => typeof v === 'string' && /^\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?$/i.test(v))) return 'time';
  if (all(v => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) return 'email';
  if (all(v => typeof v === 'string' && /^https?:\/\/\S+$/i.test(v))) return 'url';
  if (/(^|_)(status|priority|severity|category|state)$/.test(name)) return 'select';
  if (/(^|_)(date|due_date)$/.test(name)) return 'date';
  if (/(^|_)(created_at|updated_at|submitted_at|timestamp)$/.test(name)) return 'datetime';
  return 'text';
}

export function queryColumnOptions(values: any[]): { value: string; label: string }[] {
  const result = new Map<string, { value: string; label: string }>();
  for (const value of values) {
    for (const item of filterItems(value)) {
      const text = filterText(item);
      if (text && !result.has(text)) result.set(text, { value: text, label: text });
      if (result.size >= 200) return [...result.values()];
    }
  }
  return [...result.values()];
}

export function queryConditionReady(c: QueryResultCondition): boolean {
  try {
    validateTypedFilter({
      operator: c.operator,
      value: c.value,
      valueTo: c.valueTo,
      valueType: c.compareToField ? 'parent' : 'static',
      parentField: c.compareToField,
      parentFieldTo: c.compareToFieldTo,
      fieldType: c.fieldType,
      timezone: c.timezone,
    });
    return true;
  } catch {
    return false;
  }
}

export function evaluateQueryCondition(
  c: QueryResultCondition,
  row: Record<string, any>,
  formData: Record<string, any> = {},
  identity: FilterIdentity = {},
): boolean {
  // Incomplete conditions do not hide results while the user is entering a value.
  if (!queryConditionReady(c)) return true;
  const decode = (id?: string): any => {
    if (!id) return undefined;
    if (id.startsWith('form:')) return normalizeConditionValue(formData[id.slice(5)]);
    if (id.startsWith('column:')) return parse(row[id.slice(7)]);
    return undefined;
  };
  return evaluateFormCondition(
    c,
    parse(row[c.field]),
    {
      ...(c.compareToField ? { [c.compareToField]: decode(c.compareToField) } : {}),
      ...(c.compareToFieldTo ? { [c.compareToFieldTo]: decode(c.compareToFieldTo) } : {}),
    },
    identity,
    c.fieldType,
  );
}
