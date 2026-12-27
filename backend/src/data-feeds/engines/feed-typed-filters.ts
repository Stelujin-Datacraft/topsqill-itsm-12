/* eslint-disable @typescript-eslint/no-explicit-any -- Feed values vary by source and field type. */
import {
  evaluateTypedFilter, filterCategory, filterIsRange, filterNeedsIdentity, filterSupportsSource,
} from '../../workflows/automation/typed-filters';
import type { FilterIdentity } from '../../workflows/automation/typed-filters';
import { loadFilterIdentity } from '../../workflows/automation/filter-identity';

export interface FeedTypedFilter {
  id?: string;
  fieldId: string;
  fieldType?: string;
  operator: string;
  value: string;
  typed?: boolean;
  valueTo?: string;
  compareToField?: string;
  compareToFieldTo?: string;
  compareSource?: 'source' | 'target';
  timezone?: string;
}

export interface FeedFilterContext {
  identity: FilterIdentity;
  fieldTypes: Record<string, string>;
  normalizeDate?: (value: any, fieldId: string, type: string) => any;
  externalSource?: boolean;
}

export function feedFilterType(type?: string): string {
  const t = String(type || 'text');
  switch (t.toLowerCase()) {
    case 'string': return 'text';
    case 'array': return 'multi-select';
    case 'lifecycle': return 'select';
    case 'int': case 'float': case 'double': return 'number';
    default: return t;
  }
}

export function isTypedFeedFilter(filter: any): boolean {
  return Boolean(filter && filter.typed === true);
}

export function feedFilterUsesTarget(filter: FeedTypedFilter): boolean {
  return isTypedFeedFilter(filter) && filter.compareSource === 'target'
    && Boolean(filter.compareToField) && filterSupportsSource(filter.operator);
}

export function feedRecordValue(record: any, data: Record<string, any>, field: string, external = false): any {
  if (external) return data?.[field];
  switch (field) {
    case '__submission_id__': return record?.id;
    case '__submission_ref_id__': return record?.submission_ref_id;
    case '__submitted_at__': return record?.submitted_at;
    case '__submitted_by__': return record?.submitted_by;
    case '__approval_status__': return record?.approval_status;
    default: return data?.[field];
  }
}

export async function loadFeedFilterContext(
  db: any,
  feed: any,
  actorId?: string,
): Promise<FeedFilterContext | null> {
  const filters: FeedTypedFilter[] = [
    ...(Array.isArray(feed.source_filters) ? feed.source_filters : []),
    ...(Array.isArray(feed.conditional_delete_filters) ? feed.conditional_delete_filters : []),
  ].filter(isTypedFeedFilter);
  if (!filters.length) return null;

  const externalSource = (feed.source_type || 'form') !== 'form';
  const fieldTypes: Record<string, string> = {};
  if ((feed.source_type || 'form') === 'form' && feed.source_form_id) {
    const { data, error } = await db.from('form_fields').select('id, field_type').eq('form_id', feed.source_form_id);
    if (error) throw new Error(`Failed to load source fields for data feed filters: ${error.message}`);
    for (const f of data || []) fieldTypes[f.id] = f.field_type;
  }

  let identity: FilterIdentity = {};
  const userId = actorId || feed.created_by || undefined;
  identity.userId = userId;
  const identityFilters = filters.filter(f => filterNeedsIdentity(f.operator));
  if (identityFilters.length) {
    let organizationId = feed.organization_id;
    if (!organizationId && feed.target_form_id) {
      const { data, error } = await db.from('forms').select('organization_id')
        .eq('id', feed.target_form_id).maybeSingle();
      if (error) throw new Error(`Failed to load the organization for data feed filters: ${error.message}`);
      organizationId = data?.organization_id || undefined;
    }
    const loaded = await loadFilterIdentity(
      db,
      { conditions: identityFilters.map(f => ({ field: f.fieldId, operator: f.operator })) },
      { organizationId },
      userId,
    );
    identity = { ...loaded, userId };
  }
  identity.now = new Date();
  return { identity, fieldTypes, externalSource };
}

export function evaluateTypedFeedFilter(
  filter: FeedTypedFilter,
  sourceData: Record<string, any>,
  record: any,
  context: FeedFilterContext,
  target?: any,
): boolean {
  const metadata: Record<string, string> = {
    __submission_id__: 'text',
    __submission_ref_id__: 'text',
    __submitted_at__: 'datetime',
    __submitted_by__: 'user-picker',
    __approval_status__: 'approval',
  };
  const type = feedFilterType(context.fieldTypes[filter.fieldId] || (!context.externalSource && metadata[filter.fieldId]) || filter.fieldType);
  const normalize = (value: any, fieldId: string, source: boolean): any => {
    if (value && typeof value === 'object' && !Array.isArray(value)
        && value.number !== undefined && value.countryCode !== undefined) {
      return `${value.countryCode} ${value.number}`.trim();
    }
    if (source && context.normalizeDate && ['date', 'datetime', 'time'].includes(filterCategory(type))) {
      return context.normalizeDate(value, fieldId, filterCategory(type));
    }
    return value;
  };

  let value: any = filter.value;
  let valueTo: any = filter.valueTo;
  const comparing = Boolean(filter.compareToField) && filterSupportsSource(filter.operator);
  if (comparing) {
    const fromTarget = filter.compareSource === 'target';
    if (fromTarget && !target) return false;
    const read = (id: string) => fromTarget
      ? feedRecordValue(target, parseData(target.submission_data), id)
      : normalize(feedRecordValue(record, parseData(sourceData), id, context.externalSource), id, true);
    value = read(filter.compareToField!);
    if (filterIsRange(filter.operator)) {
      if (!filter.compareToFieldTo) return false;
      valueTo = read(filter.compareToFieldTo);
      if (valueTo === undefined || valueTo === null || valueTo === '') return false;
    }
  }

  return evaluateTypedFilter(
    normalize(feedRecordValue(record, parseData(sourceData), filter.fieldId, context.externalSource), filter.fieldId, true),
    {
      operator: filter.operator,
      value,
      valueTo,
      valueType: comparing ? 'parent' : 'static',
      fieldType: type,
      timezone: filter.timezone,
    },
    {
      ...context.identity,
      recordId: record?.id,
      recordRef: record?.submission_ref_id || undefined,
      recordSubmittedBy: record?.submitted_by || undefined,
    },
  );
}

function parseData(data: any): Record<string, any> {
  if (typeof data === 'string') {
    try { return JSON.parse(data) || {}; } catch { return {}; }
  }
  return data || {};
}
