/* eslint-disable @typescript-eslint/no-explicit-any -- Database client shared by workflow runtimes. */
import { compileLinkedRecordFilter, compileLogic, validateLinkedRecordFilter, WorkflowFilter } from './workflow-filters.ts';
import { filterNeedsNoValue, filterSupportsSource } from './typed-filters.ts';
import { filterNeedsContext, loadFilterIdentity } from './filter-identity.ts';

export const RECORD_COLUMNS = 'id, form_id, submission_ref_id, submission_data, approval_status, submitted_at, submitted_by';

export function hasRecordFilter(filter?: WorkflowFilter | null): boolean {
  return Boolean(filter && (filter.conditions?.length || filter.logic?.trim()));
}

export function getLinkRecordFilter(config: any): WorkflowFilter {
  if (config?.linkRecordFilter) return config.linkRecordFilter;
  const mappings = Array.isArray(config?.fieldMappings) ? config.fieldMappings : [];
  return {
    conditions: mappings
      .filter((m: any) => m?.sourceFieldId && m?.targetFieldId)
      .map((m: any) => ({
        field: m.targetFieldId,
        operator: 'equals',
        valueType: 'parent' as const,
        parentField: m.sourceFieldId,
        value: '',
      })),
    logic: '',
  };
}

export async function loadFormRecords(db: any, formId: string): Promise<any[]> {
  const records: any[] = [];
  const size = 500;
  for (let offset = 0; ;) {
    const { data, error } = await db.from('form_submissions')
      .select(RECORD_COLUMNS)
      .eq('form_id', formId)
      .order('id', { ascending: true })
      .range(offset, offset + size - 1);
    if (error) throw new Error(`Failed to load records for filtering: ${error.message}`);
    if (!data?.length) break;
    records.push(...data);
    offset += data.length;
  }
  return records;
}

export async function prepareActionFilter(
  db: any,
  filter: WorkflowFilter,
  formId: string | undefined,
  context: any,
): Promise<(record: any) => boolean> {
  validateLinkedRecordFilter(filter);
  if (!formId) throw new Error('Select the form containing the records to filter');

  const { data: fields, error: fieldsError } = await db.from('form_fields').select('id').eq('form_id', formId);
  if (fieldsError) throw new Error(`Failed to load filter fields: ${fieldsError.message}`);
  const allowed = new Set<string>([
    ...(fields || []).map((field: { id: string }) => field.id),
    '__id', '__ref', '__approval', '__submitted_at', '__submitted_by',
  ]);
  for (const condition of filter.conditions || []) {
    if (!allowed.has(condition.field)) {
      throw new Error('A filter field was not found in the selected form. Select the record filters again.');
    }
  }

  const parentId = context.submissionId || context.triggerData?.submissionId || context.triggerData?.submission_id;
  let parentData = context.triggerData?.submissionData || context.triggerData?.submission_data;
  let parentRef: string | undefined = context.triggerData?.submission_ref_id;
  const usesParent = (filter.conditions || []).some(c =>
    c.valueType === 'parent' && c.operator !== 'is_empty' && c.operator !== 'is_not_empty');
  const needsRef = (filter.conditions || []).some(c =>
    c.valueType === 'parent' && c.parentField === '__ref' && c.operator !== 'is_empty' && c.operator !== 'is_not_empty');

  if (usesParent && parentId && (!parentData || (needsRef && !parentRef))) {
    const { data: parent, error } = await db.from('form_submissions')
      .select('submission_data, submission_ref_id').eq('id', parentId).maybeSingle();
    if (error || !parent) throw new Error(error?.message || 'Could not load the current record for the filter.');
    parentData = parentData || parent.submission_data || {};
    parentRef = parentRef || parent.submission_ref_id;
  }
  if (!parentData && !parentId) parentData = context.triggerData || {};

  const identity = filterNeedsContext(filter) ? await loadFilterIdentity(db, filter, context) : {};
  const parentInfo = {
    ...identity,
    id: parentId,
    submission_ref_id: parentRef || identity.submission_ref_id,
  };

  // Linking must not match records merely because both compared values are empty.
  if (context.config?.actionType === 'link_existing_record') {
    const missing = new Set<number>();
    const resolved = { ...(parentData || {}) };
    const read = (field?: string): any => {
      if (field === '__ref') return parentInfo.submission_ref_id;
      if (field === '__id') return parentId;
      if (field === '__submitted_by') return parentInfo.submitted_by;
      if (field === '__submitted_at') return parentInfo.submitted_at;
      if (field === '__approval') return parentInfo.approval_status;
      return resolved[field || ''];
    };
    const isMissing = (value: any) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
    (filter.conditions || []).forEach((c, i) => {
      if (c.valueType !== 'parent' || filterNeedsNoValue(c.operator) || !filterSupportsSource(c.operator)) return;
      if (isMissing(read(c.parentField)) || (c.parentFieldTo && isMissing(read(c.parentFieldTo)))) {
        missing.add(i);
      }
    });
    if (missing.size) {
      // Evaluate each condition independently so OR and NOT retain their meaning.
      const values = (filter.conditions || []).map((c, i) => missing.has(i)
        ? () => false
        : compileLinkedRecordFilter({ conditions: [c], logic: '' }, resolved, parentInfo));
      const logic = filter.logic?.trim() || values.map((_, i) => i + 1).join(' AND ');
      const evaluate = compileLogic(logic, values.length);
      return record => record?.form_id === formId && evaluate(values.map(v => v(record)));
    }
  }

  const match = compileLinkedRecordFilter(filter, parentData || {}, parentInfo);
  return record => record?.form_id === formId && match(record);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function filterSourceRecords<T extends { refId: string; formId: string }>(
  db: any,
  records: T[],
  filter: WorkflowFilter | null | undefined,
  formId: string | undefined,
  context: any,
): Promise<T[]> {
  if (!hasRecordFilter(filter)) return records;
  const match = await prepareActionFilter(db, filter!, formId, context);
  if (!records.length) return [];

  const refs = [...new Set(records.map(r => r.refId))];
  const loaded: any[] = [];
  for (let i = 0; i < refs.length; i += 100) {
    const chunk = refs.slice(i, i + 100);
    const { data, error } = await db.from('form_submissions').select(RECORD_COLUMNS)
      .eq('form_id', formId).in('submission_ref_id', chunk);
    if (error) throw new Error(`Failed to load source records for filtering: ${error.message}`);
    loaded.push(...(data || []));
    const ids = chunk.filter(ref => UUID.test(ref));
    if (ids.length) {
      const result = await db.from('form_submissions').select(RECORD_COLUMNS)
        .eq('form_id', formId).in('id', ids);
      if (result.error) throw new Error(`Failed to load source records for filtering: ${result.error.message}`);
      loaded.push(...(result.data || []));
    }
  }
  return records.filter(record => {
    if (record.formId && record.formId !== formId) return false;
    const found = loaded.find(r => r.submission_ref_id === record.refId) || loaded.find(r => r.id === record.refId);
    return Boolean(found && match(found));
  });
}

export async function updateFilteredRecords(
  db: any,
  config: any,
  fieldValueMap: Record<string, unknown>,
  context: any,
) {
  const match = await prepareActionFilter(db, config.recordFilter, config.targetFormId, context);
  const different = config.targetFormId !== context.triggerData?.formId;
  let candidates: any[];
  if (different) {
    candidates = await loadFormRecords(db, config.targetFormId);
  } else {
    if (!context.submissionId) throw new Error('No submission ID available to update');
    const { data, error } = await db.from('form_submissions').select(RECORD_COLUMNS)
      .eq('id', context.submissionId).maybeSingle();
    if (error || !data) throw new Error(error?.message || 'Could not load the current record to update');
    candidates = [data];
  }
  const selected = candidates.filter(match);
  const patch = Object.fromEntries(Object.entries(fieldValueMap).map(([key, value]) => [key, value ?? null]));
  let updatedCount = 0;
  for (const record of selected) {
    const current = record.submission_data && typeof record.submission_data === 'object' ? record.submission_data : {};
    const { data, error } = await db.from('form_submissions')
      .update({ submission_data: { ...current, ...patch } })
      .eq('id', record.id).eq('form_id', config.targetFormId).select('id');
    if (error || !data?.length) {
      throw new Error(`Failed to update ${record.submission_ref_id || record.id}: ${error?.message || 'record not writable or no longer exists'}`);
    }
    updatedCount++;
  }
  return {
    success: true,
    updatedCount,
    skippedCount: candidates.length - selected.length,
    targetFormId: config.targetFormId,
    fieldsUpdated: updatedCount ? Object.keys(fieldValueMap).length : 0,
  };
}
