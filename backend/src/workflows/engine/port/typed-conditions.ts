/* eslint-disable @typescript-eslint/no-explicit-any -- Workflow records contain heterogeneous form values. */
import {
  evaluateTypedFilter, filterCategory, filterIsRange,   filterNeedsIdentity, filterNeedsNoValue, filterSupportsSource,
  isFilterValueEmpty, FilterIdentity,
} from '../../automation/typed-filters';
import { loadFilterIdentity } from '../../automation/filter-identity';

export interface TypedConditionResult {
  result: boolean;
  waiting: boolean;
  waitingField?: string;
}

export interface PreparedTypedConditions {
  results: Map<object, TypedConditionResult>;
}

const LEGACY = new Set([
  '==', '!=', '<', '>', '<=', '>=', '=', '===', '!==',
  'equals', 'not_equals', 'contains', 'not_contains', 'includes', 'excludes',
  'in', 'not_in', 'exists', 'not_exists', 'starts_with', 'ends_with',
  'greater_than', 'less_than', 'greater_than_or_equal', 'less_than_or_equal',
  'greater_than_or_equals', 'less_than_or_equals',
  'after', 'before', 'on_or_after', 'on_or_before', 'between',
  'is_today', 'is_yesterday', 'is_tomorrow',
  'is_current_week', 'is_last_week', 'is_next_week',
  'is_current_month', 'is_last_month', 'is_next_month',
  'is_current_year', 'is_last_year', 'last_n_days', 'next_n_days',
]);

const MAPPING: Record<string, string> = {
  '==': 'equals', '=': 'equals', '===': 'equals',
  '!=': 'not_equals', '!==': 'not_equals',
  '>': 'greater_than', '<': 'less_than',
  '>=': 'greater_or_equal', '<=': 'less_or_equal',
  exists: 'is_not_empty', not_exists: 'is_empty',
  includes: 'contains', excludes: 'not_contains',
};

const NEW_OPERATORS = new Set([
  'not_between', 'current_day', 'yesterday', 'tomorrow',
  'current_week', 'last_week', 'next_week', 'current_month', 'last_month', 'next_month',
  'current_quarter', 'last_quarter', 'next_quarter', 'current_year', 'last_year', 'next_year',
  'last_days', 'last_weeks', 'last_months', 'last_years',
  'next_days', 'next_weeks', 'next_months', 'next_years',
  'more_than_days_ago', 'in_past', 'in_future', 'same_month', 'same_year',
  'count_equals', 'count_greater_than', 'count_less_than',
  'contains_any', 'contains_all', 'contains_none',
  'is_true', 'is_false', 'is_current_user', 'is_not_current_user', 'is_record_submitter',
  'user_in_group', 'user_not_in_group', 'in_current_user_groups', 'not_in_current_user_groups',
  'group_contains_user', 'is_current_record', 'is_not_current_record',
  'file_extension', 'email_domain', 'url_domain', 'is_empty', 'is_not_empty',
]);

export function toTypedConditionOperator(operator: string): string {
  return MAPPING[operator] || operator;
}

export function isNewConditionOperator(operator: string): boolean {
  return NEW_OPERATORS.has(operator) && !LEGACY.has(operator);
}

function parse(value: any): any {
  if (typeof value === 'string') {
    const s = value.trim();
    if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
      try { return JSON.parse(s); } catch { return value; }
    }
  }
  return value;
}

function aiReference(c: any): string | undefined {
  const v = c?.value;
  if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.__formFieldRef === 'string' && v.__formFieldRef) {
    return v.__formFieldRef;
  }
  return undefined;
}

export function isTypedWorkflowCondition(c: any): boolean {
  if (!c || typeof c !== 'object') return false;
  return c.typed === true || c.valueType === 'field' || isNewConditionOperator(c.operator);
}

function collect(root: any): any[] {
  const out: any[] = [];
  const seen = new Set<object>();
  const visit = (node: any) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (node.fieldId !== undefined && node.operator !== undefined && !node.leftOperand) out.push(node);
    else if (node.leftOperand && node.operator !== undefined) out.push(node);
    else if (node.field !== undefined && typeof node.field === 'string' && node.operator !== undefined) out.push(node);
    for (const key of ['condition', 'conditions', 'enhancedCondition', 'conditionConfig', 'fieldLevelCondition', 'fieldCondition']) {
      if (node[key]) visit(node[key]);
    }
  };
  visit(root);
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = 'id, form_id, submission_ref_id, submission_data, approval_status, submitted_at, submitted_by';

function references(input: any): string[] {
  const value = parse(input);
  if (value === undefined || value === null || value === '') return [];
  if (Array.isArray(value)) return value.flatMap(references);
  if (typeof value === 'object') {
    return [value.id, value.submission_ref_id, value.refId, value.value]
      .filter(v => typeof v === 'string' || typeof v === 'number')
      .map(String).filter(Boolean);
  }
  return [String(value)];
}

function dataOf(record: any): Record<string, any> {
  const data = parse(record?.submission_data);
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

function checked(response: any, action: string): any {
  if (response?.error) throw new Error(`Failed to ${action}: ${response.error.message}`);
  return response?.data;
}

function readField(record: any, field: string | undefined): any {
  if (!record || !field) return undefined;
  switch (field) {
    case '__id': return record.id;
    case '__ref': return record.submission_ref_id;
    case '__submitted_by': return record.submitted_by;
    case '__submitted_at': return record.submitted_at;
    case '__approval': return record.approval_status;
    default: {
      const data = dataOf(record);
      if (Object.prototype.hasOwnProperty.call(data, field)) return data[field];
      return undefined;
    }
  }
}

function range(c: any): [any, any] {
  if (c.valueTo !== undefined && c.valueTo !== null) return [c.value, c.valueTo];
  const v = parse(c.value);
  if (Array.isArray(v)) return [v[0], v[1]];
  if (typeof v === 'string' && v.includes(',')) {
    const i = v.indexOf(',');
    return [v.slice(0, i).trim(), v.slice(i + 1).trim()];
  }
  return [c.value, undefined];
}

/** Evaluate one value; comparison fields must already be resolved. */
export function evaluateTypedConditionValue(
  actual: any,
  c: any,
  identity: FilterIdentity = {},
  resolved?: { value: any; valueTo?: any },
): boolean {
  const operator = toTypedConditionOperator(String(c.operator || '=='));
  const fromField = c.valueType === 'field' || Boolean(aiReference(c));
  let value = resolved ? resolved.value : c.value;
  let valueTo = resolved ? resolved.valueTo : c.valueTo;
  if (!fromField && filterIsRange(operator)) [value, valueTo] = range(c);
  if (fromField && filterIsRange(operator)) {
    if (isFilterValueEmpty(value) || isFilterValueEmpty(valueTo)) return false;
  }
  return evaluateTypedFilter(actual, {
    operator,
    value,
    valueTo,
    fieldType: c.fieldType,
    timezone: c.timezone,
    valueType: fromField ? 'parent' : 'static',
  }, identity);
}

/** Support operators that an older runtime's comparison switch does not implement. */
export function evaluateFallbackCondition(actual: any, expected: any, operator: string): boolean {
  const op = toTypedConditionOperator(operator);
  let fieldType = 'text';
  const a = actual instanceof Date ? actual.toISOString() : actual;
  if (typeof a === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a)) fieldType = 'date';
  else if (typeof a === 'string' && /^\d{4}-\d{2}-\d{2}[T\s]/.test(a)) fieldType = 'datetime';
  else if (typeof a === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(a)) fieldType = 'time';
  else if (typeof a === 'number' || (typeof a === 'string' && a.trim() !== '' && Number.isFinite(Number(a)))) fieldType = 'number';
  else if (Array.isArray(a)) fieldType = 'multi-select';
  else if (a && typeof a === 'object' && ('users' in a || 'groups' in a)) fieldType = 'submission-access';
  if (filterIsRange(op) || /^(is_(today|yesterday|tomorrow|current_|last_|next_)|(last|next)_n_days|before|after|on_or_)/.test(op)) {
    if (!['date', 'datetime', 'time', 'number'].includes(fieldType)) fieldType = 'date';
  }
  return evaluateTypedConditionValue(actual, { operator: op, value: expected, fieldType });
}

export interface TypedConditionRuntime {
  formData: Record<string, any>;
  triggerData?: any;
  submissionId?: string;
  submitterId?: string;
  workflowId?: string;
  executionId?: string;
}

/**
 * Load the records and identity needed by typed conditions, then evaluate them.
 * Legacy conditions are left to each runtime's existing evaluator.
 */
export async function prepareTypedConditions(
  getDb: () => any,
  root: any,
  runtime: TypedConditionRuntime,
): Promise<PreparedTypedConditions | undefined> {
  const conditions = collect(root).filter(c => isTypedWorkflowCondition(c));
  if (!conditions.length) return undefined;
  const db = getDb();
  const trigger = runtime.triggerData || {};
  const submissionId = runtime.submissionId || trigger.submissionId || trigger.submission_id;
  const normalized = conditions.map(c => {
    if (c.leftOperand) {
      return { original: c, c: simpleCondition(c) };
    }
    if (c.fieldId === undefined && c.field !== undefined) {
      return { original: c, c: { ...c, fieldId: c.field } };
    }
    return { original: c, c };
  });

  let current: any = {
    id: submissionId,
    form_id: trigger.formId,
    submission_ref_id: trigger.submission_ref_id,
    submitted_by: runtime.submitterId || trigger.submitterId,
    submitted_at: trigger.submitted_at,
    approval_status: trigger.approvalStatus,
    submission_data: runtime.formData || {},
  };
  if (submissionId) {
    const row = checked(await db.from('form_submissions').select(COLUMNS).eq('id', submissionId).maybeSingle(), 'load the current record');
    if (row) current = { ...row, submission_data: runtime.formData || dataOf(row) };
  }

  const identityConditions = normalized.map(({ c }) => ({ field: '', operator: toTypedConditionOperator(c.operator) }));

  const needsMetadata = normalized.some(({ c }) =>
    c.operator === 'is_record_submitter'
    || [c.compareField, c.compareFieldTo].some(ref => ref?.fieldId?.startsWith('__')));
  if (needsMetadata) identityConditions.push({ field: '', operator: 'is_current_record' });

  const needsIdentity = identityConditions.some(c => filterNeedsIdentity(c.operator));
  let loaded: any = {};
  if (needsIdentity) {
    loaded = await loadFilterIdentity(db, { conditions: identityConditions }, {
      ...runtime,
      submissionId,
      triggerData: trigger,
    });
  }
  const identity: FilterIdentity = {
    ...loaded,
    userId: loaded.userId || runtime.submitterId || trigger.actorId || trigger.submitterId || current.submitted_by,
    recordId: submissionId,
    recordRef: current.submission_ref_id || loaded.submission_ref_id,
    recordSubmittedBy: current.submitted_by || loaded.submitted_by,
    now: new Date(),
  };
  if (needsIdentity) {
    current.submission_ref_id ??= loaded.submission_ref_id;
    current.submitted_by ??= loaded.submitted_by;
    current.submitted_at ??= loaded.submitted_at;
    current.approval_status ??= loaded.approval_status;
  }

  let workflow: any;
  let workflowLoaded = false;
  const allowedForms = new Map<string, boolean>();
  const checkForm = async (formId: string): Promise<void> => {
    if (allowedForms.has(formId)) return;
    if (!workflowLoaded) {
      workflowLoaded = true;
      if (runtime.workflowId) {
        workflow = checked(await db.from('workflows').select('id, project_id, organization_id')
          .eq('id', runtime.workflowId).maybeSingle(), 'load the workflow');
      }
    }
    const form = checked(await db.from('forms').select('id, project_id, organization_id')
      .eq('id', formId).maybeSingle(), 'load the condition form');
    if (!form) throw new Error('The form selected for the workflow condition was not found.');
    if (workflow?.project_id && form.project_id !== workflow.project_id) {
      throw new Error('The form selected for the workflow condition does not belong to this project.');
    }
    if (!workflow?.project_id && workflow?.organization_id && form.organization_id !== workflow.organization_id) {
      throw new Error('The form selected for the workflow condition does not belong to this organization.');
    }
    allowedForms.set(formId, true);
  };

  const fieldCache = new Map<string, any[]>();
  const formFields = async (formId?: string): Promise<any[]> => {
    if (!formId) return [];
    if (!fieldCache.has(formId)) {
      fieldCache.set(formId, checked(await db.from('form_fields').select('id, field_type, custom_config')
        .eq('form_id', formId), 'load condition fields') || []);
    }
    return fieldCache.get(formId)!;
  };

  const fetchReferences = async (input: any, formId?: string): Promise<any[]> => {
    const refs = [...new Set(references(input))];
    const rows = new Map<string, any>();
    for (let i = 0; i < refs.length; i += 100) {
      const chunk = refs.slice(i, i + 100);
      const ids = chunk.filter(r => UUID.test(r));
      for (const [column, values] of [['id', ids], ['submission_ref_id', chunk]] as Array<[string, string[]]>) {
        if (!values.length) continue;
        let query = db.from('form_submissions').select(COLUMNS).in(column, values);
        if (formId) query = query.eq('form_id', formId);
        const data = checked(await query, 'load linked records') || [];
        for (const row of data) rows.set(String(row.id), row);
      }
    }
    const result = [...rows.values()];
    for (const id of new Set(result.map(r => r.form_id).filter(Boolean))) await checkForm(String(id));
    return result;
  };

  const isReference = (type: string) => filterCategory(type) === 'reference';
  const relatedCache = new Map<string, any[]>();

  const relatedRecords = async (formId: string): Promise<any[]> => {
    if (relatedCache.has(formId)) return relatedCache.get(formId)!;
    await checkForm(formId);
    if (current.form_id === formId) {
      relatedCache.set(formId, [current]);
      return [current];
    }
    const found = new Map<string, any>();
    const add = (rows: any[]) => {
      for (const row of rows) if (row.form_id === formId) found.set(String(row.id), row);
    };

    if (trigger.parentSubmissionId) {
      add(await fetchReferences([trigger.parentSubmissionId], formId));
    }

    const currentFields = await formFields(current.form_id);
    for (const field of currentFields) {
      if (isReference(field.field_type)) {
        add(await fetchReferences(dataOf(current)[field.id], formId));
      }
    }

    // Also follow links from the other form back to the current record.
    const reverseFields = (await formFields(formId)).filter(f => {
      if (!isReference(f.field_type)) return false;
      const cfg = parse(f.custom_config);
      const target = cfg && typeof cfg === 'object' ? (cfg.targetFormId || cfg.linkedFormId || cfg.target_form_id) : undefined;
      return !target || target === current.form_id;
    });
    const currentIds = new Set([current.id, current.submission_ref_id].filter(Boolean).map(String));
    if (reverseFields.length && currentIds.size) {
      for (let offset = 0; ;) {
        const rows = checked(await db.from('form_submissions').select(COLUMNS)
          .eq('form_id', formId).order('id').range(offset, offset + 499), 'load related records') || [];
        for (const row of rows) {
          if (reverseFields.some(f => references(dataOf(row)[f.id]).some(ref => currentIds.has(ref)))) {
            found.set(String(row.id), row);
          }
        }
        if (!rows.length) break;
        offset += rows.length;
      }
    }

    // Records created earlier by this workflow execution.
    if (runtime.executionId) {
      const logs = checked(await db.from('workflow_instance_logs').select('output_data')
        .eq('execution_id', runtime.executionId).eq('status', 'completed'), 'load records created by the workflow') || [];
      const created: any[] = [];
      for (const log of logs) {
        const out = parse(log.output_data);
        if (!out || typeof out !== 'object') continue;
        for (const key of ['createdRecordIds', 'childRecords', 'createdRecords']) {
          if (out[key]) created.push(...references(out[key]));
        }
      }
      if (created.length) add(await fetchReferences(created, formId));
    }

    const result = [...found.values()];
    relatedCache.set(formId, result);
    return result;
  };

  const results = new Map<object, TypedConditionResult>();

  for (const { original, c } of normalized) {
    if (!c.fieldId || String(c.fieldId).trim() === '') {
      results.set(original, { result: true, waiting: false });
      continue;
    }
    const operator = toTypedConditionOperator(c.operator);
    let targets: any[] = [current];
    let multiple = false;

    if (c.source === 'linkedRecords') {
      multiple = true;
      if (!c.crossRefFieldId) {
        results.set(original, { result: false, waiting: false });
        continue;
      }
      let source = current;
      if (c.formId && current.form_id && c.formId !== current.form_id) {
        const sources = await relatedRecords(c.formId);
        const rows: any[] = [];
        for (const s of sources) rows.push(...await fetchReferences(dataOf(s)[c.crossRefFieldId], c.linkedFormId));
        targets = [...new Map(rows.map(r => [String(r.id), r])).values()];
        source = null;
      }
      if (source) targets = await fetchReferences(dataOf(source)[c.crossRefFieldId], c.linkedFormId);
    } else if (c.formId && current.form_id && c.formId !== current.form_id) {
      const related = await relatedRecords(c.formId);
      const data = dataOf(current);
      if (related.length || !Object.prototype.hasOwnProperty.call(data, c.fieldId)) {
        targets = related;
        multiple = true;
      }
    }

    const legacyRef = aiReference(c);
    const fromField = (c.valueType === 'field' || Boolean(legacyRef)) && filterSupportsSource(operator);
    const firstRef = c.valueType === 'field' ? c.compareField : legacyRef ? { fieldId: legacyRef, source: 'current' } : undefined;

    const resolveComparison = async (ref: any, target: any): Promise<any> => {
      if (!ref?.fieldId) return undefined;
      if (ref.source === 'target') return readField(target, ref.fieldId);
      if (ref.source === 'form' && ref.formId && ref.formId !== current.form_id) {
        if (target.form_id === ref.formId) return readField(target, ref.fieldId);
        const records = await relatedRecords(ref.formId);
        // An ambiguous comparison across several records must not choose an arbitrary value.
        if (records.length === 1) return readField(records[0], ref.fieldId);
        if (records.length > 1) {
          const values = records.map(r => readField(r, ref.fieldId));
          if (values.every(v => JSON.stringify(v) === JSON.stringify(values[0]))) return values[0];
        }
        return undefined;
      }
      return readField(current, ref.fieldId);
    };

    const evaluated: TypedConditionResult[] = [];
    for (const target of targets) {
      let actual = readField(target, c.fieldId);
      if (c.systemOperand) actual = c.systemOperand.value;

      let resolved: { value: any; valueTo?: any } | undefined;
      if (fromField) {
        resolved = {
          value: await resolveComparison(firstRef, target),
          ...(filterIsRange(operator) ? { valueTo: await resolveComparison(c.compareFieldTo, target) } : {}),
        };
      }

      const localIdentity: FilterIdentity = {
        ...identity,
        recordSubmittedBy: target.submitted_by || (target === current ? identity.recordSubmittedBy : undefined),
      };
      const result = evaluateTypedConditionValue(actual, c, localIdentity, resolved);
      let waiting = false;
      let waitingField: string | undefined;
      const checksEmpty = ['is_empty', 'is_not_empty', 'count_equals', 'count_greater_than', 'count_less_than'].includes(operator);
      if (!result && !multiple && !checksEmpty) {
        if (isFilterValueEmpty(actual)) {
          waiting = true;
          waitingField = c.fieldId;
        } else if (fromField && isFilterValueEmpty(resolved?.value)) {
          waiting = true;
          waitingField = firstRef?.fieldId || c.fieldId;
        } else if (fromField && filterIsRange(operator) && isFilterValueEmpty(resolved?.valueTo)) {
          waiting = true;
          waitingField = c.compareFieldTo?.fieldId || c.fieldId;
        }
      }
      evaluated.push({ result, waiting, ...(waitingField ? { waitingField } : {}) });
    }

    if (!multiple) {
      results.set(original, evaluated[0] || { result: false, waiting: false });
      continue;
    }

    const matches = evaluated.filter(r => r.result).length;
    const total = evaluated.length;
    const quantifier = c.quantifier || 'ANY';
    let result: boolean;
    switch (quantifier) {
      case 'ALL': result = matches === total; break;
      case 'NONE': result = matches === 0; break;
      case 'COUNT_GTE': result = matches >= Number(c.quantifierCount ?? 1); break;
      default: result = matches > 0;
    }
    results.set(original, { result, waiting: false });
  }

  return { results };

  function simpleCondition(c: any): any {
    const readPath = (path: any): any => {
      if (!path) return undefined;
      if (path.type === 'static') return 'value' in path ? path.value : path.path;
      let obj: any;
      if (path.type === 'form') obj = runtime.formData;
      else if (path.type === 'user') obj = { id: runtime.submitterId, user_id: runtime.submitterId, role: trigger.userRole, email: trigger.userEmail };
      else if (path.type === 'system') obj = { currentUserId: runtime.submitterId, submissionId, approvalStatus: trigger.approvalStatus };
      if (!obj || !path.path) return undefined;
      if (Object.prototype.hasOwnProperty.call(obj, path.path)) return obj[path.path];
      return String(path.path).split('.').reduce((v: any, key: string) => v == null ? undefined : v[key], obj);
    };
    const left = c.leftOperand || {};
    const right = c.rightOperand;
    const dynamic = right && typeof right === 'object' && right.type !== 'static' && right.path;
    return {
      ...c,
      fieldId: left.path || left.type,
      formId: undefined,
      value: dynamic ? readPath(right) : right && typeof right === 'object' ? right.value : right,
      ...(dynamic ? { valueType: 'field', compareField: right.type === 'form'
        ? { fieldId: right.path, source: 'current' }
        : c.compareField } : {}),
      ...(dynamic && right.type !== 'form' ? { valueType: 'static' } : {}),
      ...(left.type !== 'form' ? { systemOperand: { value: readPath(left) } } : {}),
    };
  }
}

/** Synchronous fallback for callers that evaluate without preparing a runtime context. */
export function evaluateTypedConditionSync(
  c: any,
  context: any,
): TypedConditionResult {
  const prepared: PreparedTypedConditions | undefined = context?.preparedConditions;
  const existing = prepared?.results.get(c);
  if (existing) return existing;

  const data = context?.formData || {};
  const identity: FilterIdentity = context?.filterIdentity || {
    userId: context?.systemData?.currentUserId || context?.userProperties?.id,
    recordId: context?.systemData?.submissionId,
    recordSubmittedBy: context?.systemData?.currentUserId,
  };
  const actual = data[c.fieldId];
  const legacyRef = aiReference(c);
  const fromField = c.valueType === 'field' || Boolean(legacyRef);
  const read = (ref: any) => ref?.fieldId ? data[ref.fieldId] : undefined;
  const resolved = fromField ? {
    value: c.valueType === 'field' ? read(c.compareField) : data[legacyRef!],
    valueTo: read(c.compareFieldTo),
  } : undefined;
  const result = evaluateTypedConditionValue(actual, c, identity, resolved);
  const op = toTypedConditionOperator(c.operator);
  const checksEmpty = ['is_empty', 'is_not_empty', 'count_equals', 'count_greater_than', 'count_less_than'].includes(op);
  if (!result && !checksEmpty && isFilterValueEmpty(actual)) {
    return { result: false, waiting: true, waitingField: c.fieldId };
  }
  return { result, waiting: false };
}

