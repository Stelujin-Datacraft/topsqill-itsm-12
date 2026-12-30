import type { FormField } from '@/types/form';

export const DUMMY_RECORD_DEFAULT = 5;
export const DUMMY_RECORD_MIN = 1;
export const DUMMY_RECORD_MAX = 20;

const SKIPPED_TYPES = new Set<string>([
  'header',
  'description',
  'section-break',
  'horizontal-line',
  'full-width-container',
  'conditional-section',
  'workflow-trigger',
  'query-field',
  'calculated',
  'child-cross-reference',
  'file',
  'image',
  'signature',
  'record-table',
  'approval',
]);

export type DummyLinkedRecord = {
  id: string;
  submission_ref_id?: string;
  form_id: string;
};

export type DummyLookups = {
  currentUserId?: string | null;
  groupId?: string | null;
  linkedRecords?: Record<string, DummyLinkedRecord[]>;
  /** Distinguishes one load from the next so unique fields do not repeat. */
  token?: string;
};

export function clampDummyCount(value: number): number {
  if (!Number.isFinite(value)) return DUMMY_RECORD_DEFAULT;
  return Math.min(DUMMY_RECORD_MAX, Math.max(DUMMY_RECORD_MIN, Math.round(value)));
}

function optionValue(field: FormField, index: number): string | null {
  const options = (field.options || []).filter((option) => option.value || option.label);
  if (!options.length) return null;
  const option = options[index % options.length];
  return option.value || option.label;
}

function boundedNumber(field: FormField, index: number, fallback: number): number {
  const min = field.validation?.min ?? field.customConfig?.min;
  const max = field.validation?.max ?? field.customConfig?.max;
  let value = fallback + index;
  if (typeof min === 'number') value = Math.max(min, value);
  if (typeof max === 'number') value = Math.min(max, value);
  return value;
}

function sampleText(field: FormField, index: number, token?: string): string {
  const suffix = field.validation?.unique && token ? ` ${token}` : '';
  const base = `Sample ${field.label || 'value'} ${index + 1}${suffix}`;
  const minLength = field.validation?.minLength;
  if (typeof minLength === 'number' && base.length < minLength) {
    return base.padEnd(minLength, 'x');
  }
  const maxLength = field.validation?.maxLength;
  if (typeof maxLength === 'number' && base.length > maxLength) {
    return base.slice(0, maxLength);
  }
  return base;
}

export function dummyValueForField(field: FormField, index: number, lookups: DummyLookups = {}): unknown {
  const type = field.type as string;
  if (SKIPPED_TYPES.has(type)) return undefined;

  switch (type) {
    case 'text':
    case 'textarea':
    case 'rich-text':
    case 'lookup':
    case 'barcode':
    case 'password':
      return sampleText(field, index, lookups.token);
    case 'email':
      return lookups.token
        ? `sample.${index + 1}.${lookups.token}@example.com`
        : `sample.${index + 1}@example.com`;
    case 'url':
      return `https://example.com/sample-${index + 1}`;
    case 'phone':
      return `+1 555 010${String(index + 1).padStart(2, '0')}`;
    case 'number':
    case 'currency':
      return boundedNumber(field, index, 10);
    case 'rating':
      return boundedNumber(field, index, 3);
    case 'slider':
      return boundedNumber(field, index, field.customConfig?.min ?? 1);
    case 'select':
    case 'radio':
    case 'dynamic-dropdown':
      return optionValue(field, index);
    case 'multi-select':
    case 'tags': {
      const value = optionValue(field, index);
      return value ? [value] : [`Sample ${index + 1}`];
    }
    case 'checkbox':
    case 'toggle-switch':
      return index % 2 === 0;
    case 'date': {
      const date = new Date(Date.UTC(2026, 0, 1 + index));
      return date.toISOString().slice(0, 10);
    }
    case 'time':
      return `${String(9 + (index % 8)).padStart(2, '0')}:30`;
    case 'datetime': {
      const date = new Date(Date.UTC(2026, 0, 1 + index, 9, 30));
      return date.toISOString().slice(0, 16);
    }
    case 'color':
      return ['#2563eb', '#16a34a', '#dc2626', '#ca8a04', '#7c3aed'][index % 5];
    case 'address':
      return {
        street: `${10 + index} Sample Street`,
        city: 'Sample City',
        state: 'CA',
        postal: `9000${index}`,
        country: 'US',
      };
    case 'country':
      return index % 2 === 0 ? 'IN' : 'US';
    case 'ip-address':
      return `192.0.2.${index + 1}`;
    case 'geo-location':
      return {
        latitude: 12.97 + index * 0.01,
        longitude: 77.59 + index * 0.01,
        accuracy: 25,
        timestamp: Date.UTC(2026, 0, 1 + index),
        address: `${10 + index} Sample Street, Sample City`,
      };
    case 'user-picker': {
      if (!lookups.currentUserId) return undefined;
      const multiple = Boolean(field.customConfig?.allowMultiple || (field.customConfig?.maxSelections || 1) > 1);
      return multiple ? [lookups.currentUserId] : lookups.currentUserId;
    }
    case 'group-picker':
      return lookups.groupId || undefined;
    case 'submission-access':
      return lookups.currentUserId ? { users: [lookups.currentUserId], groups: [] } : undefined;
    case 'cross-reference': {
      const targetFormId = field.customConfig?.targetFormId;
      const records = targetFormId ? lookups.linkedRecords?.[targetFormId] || [] : [];
      if (!records.length) return undefined;
      const record = records[index % records.length];
      return [{
        id: record.id,
        submission_ref_id: record.submission_ref_id,
        form_id: record.form_id,
      }];
    }
    case 'matrix-grid': {
      const rawRows = field.customConfig?.rows as unknown;
      const rowCount = Array.isArray(rawRows) ? rawRows.length : typeof rawRows === 'number' ? rawRows : 0;
      if (rowCount < 1) return undefined;
      const value: Record<string, string> = {};
      for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
        value[String(rowIndex)] = `Sample ${rowIndex + 1}`;
      }
      return value;
    }
    default:
      return sampleText(field, index);
  }
}

export function buildDummySubmissionData(
  fields: FormField[],
  index: number,
  lookups: DummyLookups = {},
): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const field of fields) {
    const value = dummyValueForField(field, index, lookups);
    if (value !== undefined && value !== null && value !== '') data[field.id] = value;
  }
  return data;
}

export function crossReferenceTargetIds(fields: FormField[]): string[] {
  return [...new Set(
    fields
      .filter((field) => field.type === 'cross-reference' && field.customConfig?.targetFormId)
      .map((field) => field.customConfig!.targetFormId as string),
  )];
}
