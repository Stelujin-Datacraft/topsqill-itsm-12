/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import {
  evaluateTypedFilter, filterCategory, filterIsRange, filterNeedsGroups, filterNeedsIdentity,
  filterNeedsNoValue, filterSupportsSource, isFilterValueEmpty, normalizeFieldType,
  EXTRA_FILTER_OPERATORS, type FilterIdentity,
} from './typed-filters';
import { ensureRecordFilterIdentity, getRecordFilterIdentity } from './record-filter-identity';

export interface RecordFilterOptions {
  /** Marks filters created or edited with field-type-specific operators. */
  typed?: boolean;
  /** Distinguishes report/table filters from cross-reference filters configured against the current form. */
  filterScope?: 'record';
  fieldType?: string;
  valueTo?: string;
  /** 'parent' compares with another field of the same record; 'current' with the current form. */
  valueType?: 'static' | 'parent' | 'current';
  parentField?: string;
  parentFieldTo?: string;
}

export interface RecordFilter extends RecordFilterOptions {
  field: string;
  operator: string;
  value?: any;
}

export const RECORD_METADATA_TYPES: Record<string, string> = {
  id: 'text',
  submitted_at: 'datetime',
  created_at: 'datetime',
  updated_at: 'datetime',
  submitted_by: 'user-picker',
  submission_ref_id: 'text',
  approval_status: 'status',
  approved_by: 'user-picker',
  approval_timestamp: 'datetime',
};

const submissionByData = new WeakMap<object, any>();

/** Remember the submission that owns a submission_data object. */
export function rememberSubmission(submission: any): any {
  const data = submission?.submission_data;
  if (data && typeof data === 'object') submissionByData.set(data, submission);
  return submission;
}

export function isTypedRecordFilter(filter: any): boolean {
  return Boolean(filter && (filter.typed === true || filter.valueType === 'parent' || filter.valueType === 'current'));
}

export function recordFilterNeedsNoValue(operator: string): boolean {
  return filterNeedsNoValue(operator) || ['last_day', 'exists', 'not_exists'].includes(operator);
}

const missing = (v: any) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

export function isRecordFilterComplete(filter: RecordFilter): boolean {
  if (!filter?.field) return false;
  if (recordFilterNeedsNoValue(filter.operator)) return true;
  if (filter.valueType === 'parent' || filter.valueType === 'current') {
    return Boolean(filter.parentField && (!filterIsRange(filter.operator) || filter.parentFieldTo));
  }
  if (filterIsRange(filter.operator)) {
    if (filter.valueTo !== undefined && filter.valueTo !== null) return !missing(filter.value) && !missing(filter.valueTo);
    if (Array.isArray(filter.value)) return !missing(filter.value[0]) && !missing(filter.value[1]);
    if (typeof filter.value === 'string') {
      const [a, b] = filter.value.split(',');
      return !missing(a) && !missing(b);
    }
    return false;
  }
  return !missing(filter.value);
}

function parseData(data: any): any {
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch { return {}; }
  }
  return data;
}

export function recordParts(row: any): { record: any; data: any } {
  if (!row || typeof row !== 'object') return { record: row, data: {} };
  if (Object.prototype.hasOwnProperty.call(row, 'submission_data')) {
    return { record: row, data: parseData(row.submission_data) || {} };
  }
  const owner = submissionByData.get(row);
  if (owner) return { record: owner, data: row };
  return { record: null, data: row };
}

export function getRecordFilterValue(row: any, fieldId?: string): any {
  if (!fieldId) return undefined;
  const { record, data } = recordParts(row);
  if (data && Object.prototype.hasOwnProperty.call(data, fieldId) && data[fieldId] !== undefined) {
    return data[fieldId];
  }
  if (record) {
    const metadata = fieldId.startsWith('metadata_') ? fieldId.slice('metadata_'.length) : fieldId;
    if (metadata === 'submission_id') return record.id;
    if (metadata === 'created_at' && record.created_at === undefined) return record.submitted_at;
    if (Object.prototype.hasOwnProperty.call(RECORD_METADATA_TYPES, metadata)) return record[metadata];
  }
  if (data && typeof data === 'object') {
    if (fieldId.includes('.')) {
      const raw = fieldId.split('.').pop()!;
      if (data[raw] !== undefined) return data[raw];
    }
    const lower = fieldId.toLowerCase();
    const key = Object.keys(data).find(k => k.toLowerCase() === lower);
    if (key) return data[key];
  }
  return undefined;
}

export function metadataFilterType(fieldId?: string): string | undefined {
  if (!fieldId) return undefined;
  const key = fieldId.startsWith('metadata_') ? fieldId.slice(9) : fieldId;
  if (key === 'submission_id') return 'text';
  return Object.prototype.hasOwnProperty.call(RECORD_METADATA_TYPES, key) ? RECORD_METADATA_TYPES[key] : undefined;
}

export function inferFilterType(value: any): string {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (value instanceof Date) return 'datetime';
  if (Array.isArray(value)) return 'multi-select';
  if (value && typeof value === 'object') {
    if ('users' in value || 'groups' in value) return 'submission-access';
    if ('amount' in value) return 'currency';
    if ('hours' in value || 'minutes' in value) return 'time';
  }
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'date';
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) return 'datetime';
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(value)) return 'time';
  }
  return 'text';
}

/** Convert stored composite values into a form the shared evaluator understands. */
export function normalizeRecordFilterValue(value: any, type?: string): any {
  if (value === null || value === undefined) return value;
  const t = normalizeFieldType(type);
  const category = filterCategory(t);
  if (Array.isArray(value)) {
    return value.map(v => normalizeRecordFilterValue(v, type));
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    if (category === 'number') {
      if ('amount' in value) return value.amount;
      if ('value' in value) return value.value;
    }
    if (category === 'text') {
      if (t === 'address' || 'street' in value || 'city' in value || 'zipCode' in value || 'postalCode' in value) {
        return [value.street, value.street2, value.city, value.state, value.country, value.zipCode || value.postalCode || value.postal]
          .filter(Boolean).join(', ');
      }
      if (t === 'phone' || t === 'phone-number' || 'phoneNumber' in value || 'countryCode' in value) {
        return [value.countryCode || value.dialCode || value.code, value.number || value.phoneNumber].filter(Boolean).join(' ');
      }
      if ('firstName' in value || 'lastName' in value) {
        return [value.prefix, value.firstName, value.middleName, value.lastName, value.suffix].filter(Boolean).join(' ');
      }
    }
    if ((category === 'date' || category === 'datetime') && !('date' in value) && !('value' in value)) {
      if ('start' in value) return value.start;
      if ('from' in value) return value.from;
    }
  }
  if (typeof value === 'string') {
    if (category === 'number' && /^[A-Z]{3}\s+-?[\d.]+$/.test(value.trim())) return value.trim().split(/\s+/)[1];
    if (category === 'time') {
      const dt = value.match(/^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2}(?::\d{2})?)/);
      if (dt) return dt[1];
    }
  }
  return value;
}

const KNOWN = new Set([
  ...EXTRA_FILTER_OPERATORS.map(o => o.value),
  'greater_equal', 'less_equal', 'before', 'after', 'on_or_before', 'on_or_after',
  'last_day', 'is_today', 'is_yesterday', 'is_tomorrow', 'is_current_week', 'is_current_month',
  'is_current_year', 'is_last_week', 'is_last_month', 'is_last_year', 'is_next_week', 'is_next_month',
  'last_n_days', 'next_n_days', 'exists', 'not_exists',
]);

export const FILTER_OPERATOR_ALIASES: Record<string, string> = {
  '==': 'equals', '=': 'equals', '===': 'equals', eq: 'equals',
  '!=': 'not_equals', '!==': 'not_equals', neq: 'not_equals',
  '>': 'greater_than', gt: 'greater_than',
  '<': 'less_than', lt: 'less_than',
  '>=': 'greater_or_equal', gte: 'greater_or_equal',
  '<=': 'less_or_equal', lte: 'less_or_equal',
  startsWith: 'starts_with', endsWith: 'ends_with',
};

export function canonicalFilterOperator(operator: string): string {
  return Object.prototype.hasOwnProperty.call(FILTER_OPERATOR_ALIASES, operator)
    ? FILTER_OPERATOR_ALIASES[operator] : operator;
}

export function isKnownTypedOperator(operator: string): boolean {
  return KNOWN.has(canonicalFilterOperator(operator));
}

export interface RecordFilterContext {
  fieldType?: string;
  currentData?: Record<string, any>;
  currentRecordId?: string;
  currentRecordRef?: string;
  identity?: FilterIdentity;
}

export function evaluateRecordFilter(row: any, filter: RecordFilter, context: RecordFilterContext = {}): boolean {
  const { record } = recordParts(row);
  const operator = canonicalFilterOperator(filter.operator);
  if (!isKnownTypedOperator(operator)) return false;

  const raw = getRecordFilterValue(row, filter.field);
  const fieldType = context.fieldType || filter.fieldType || metadataFilterType(filter.field) || inferFilterType(raw);
  const actual = normalizeRecordFilterValue(raw, fieldType);

  let value = filter.value;
  let valueTo: any = filter.valueTo;
  const comparing = filter.valueType === 'parent' || filter.valueType === 'current';
  if (comparing) {
    if (!filterSupportsSource(operator) || !filter.parentField) return false;
    const read = (id?: string) => {
      if (!id) return undefined;
      if (filter.valueType === 'current') return context.currentData?.[id];
      return getRecordFilterValue(row, id);
    };
    value = normalizeRecordFilterValue(read(filter.parentField), fieldType);
    valueTo = filterIsRange(operator)
      ? normalizeRecordFilterValue(read(filter.parentFieldTo), fieldType)
      : undefined;
    if (filterIsRange(operator) && (!filter.parentFieldTo || isFilterValueEmpty(valueTo))) return false;
  } else if (filterIsRange(operator) && (valueTo === undefined || valueTo === null)) {
    if (Array.isArray(value)) {
      [value, valueTo] = value;
    } else if (typeof value === 'string' && value.includes(',')) {
      const parts = value.split(',');
      value = parts[0].trim();
      valueTo = parts.slice(1).join(',').trim();
    }
  }

  const needsGroups = filterNeedsGroups(operator);
  const needsIdentity = filterNeedsIdentity(operator)
    && operator !== 'is_current_record' && operator !== 'is_not_current_record';
  const base: FilterIdentity = context.identity
    || (needsIdentity ? getRecordFilterIdentity(needsGroups, record?.organization_id) : {});

  // Negative group filters must not match while membership data is unavailable.
  if (needsGroups && (!base.userId || !base.groupMembers)) return false;

  const identity: FilterIdentity = {
    ...base,
    recordSubmittedBy: record?.submitted_by ? String(record.submitted_by) : undefined,
    recordId: context.currentRecordId,
    recordRef: context.currentRecordRef,
  };

  if (operator === 'exists') return !isFilterValueEmpty(actual);
  if (operator === 'not_exists') return isFilterValueEmpty(actual);

  return evaluateTypedFilter(actual, {
    field: filter.field,
    operator,
    value,
    valueTo,
    valueType: comparing ? 'parent' : 'static',
    fieldType,
  }, identity);
}

export async function prepareRecordFilters(filters: any[] | null | undefined): Promise<void> {
  const list: any[] = [];
  for (const f of filters || []) {
    if (f && Array.isArray(f.conditions)) list.push(...f.conditions);
    else if (f) list.push(f);
  }
  const relevant = list.filter(f => f && filterNeedsIdentity(f.operator)
    && f.operator !== 'is_current_record' && f.operator !== 'is_not_current_record');
  if (relevant.length) {
    await ensureRecordFilterIdentity(relevant.some(f => filterNeedsGroups(f.operator)));
  }
}
