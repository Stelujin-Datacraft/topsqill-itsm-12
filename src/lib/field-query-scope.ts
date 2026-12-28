import type { FieldDefinition, FormDefinition } from '@/services/schemaCache';
import { resolveCrossRefLinkedForm } from '@/utils/crossRefConfig';
import { isLayoutFieldType } from '@/lib/typed-filters';
import { parseOptionList } from '@/lib/query-field-values';

export interface QueryScopeField {
  id: string;
  label: string;
  type: string;
  required?: boolean;
  options?: unknown;
  customConfig?: unknown;
}

export interface QueryScopeCrossRef {
  field: FieldDefinition;
  linkedForm: FormDefinition | null;
  /** For child cross-references, the field on the linked form that points back here. */
  reverseFieldId?: string;
}

export interface FieldQueryScope {
  currentForm: FormDefinition;
  fields: FieldDefinition[];
  crossRefs: QueryScopeCrossRef[];
  linkedForms: FormDefinition[];
  formIds: Set<string>;
}

export const QUERY_SYSTEM_COLUMNS: FormDefinition['systemColumns'] = {
  submission_id: { id: 'submission_id', label: 'Submission ID', type: 'text' },
  submitted_by: { id: 'submitted_by', label: 'Submitted By', type: 'text' },
  submitted_at: { id: 'submitted_at', label: 'Submitted At', type: 'datetime' },
};

export function isCrossReferenceType(type?: string | null): boolean {
  return type === 'cross-reference' || type === 'child-cross-reference';
}

function configOf(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try { return JSON.parse(value) || {}; } catch { return {}; }
  }
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export function queryableFields(form: FormDefinition): FieldDefinition[] {
  return Object.values(form.fields).filter(f => !isLayoutFieldType(f.type));
}

/** The current form, its cross-references, and only the forms those cross-references link to. */
export function buildFieldQueryScope(
  current: { id: string; name: string; fields: QueryScopeField[] },
  forms: Record<string, FormDefinition>,
): FieldQueryScope {
  const all: Record<string, FieldDefinition> = {};
  for (const f of current.fields) {
    all[f.id] = {
      id: f.id,
      label: f.label || 'Untitled Field',
      type: f.type,
      required: f.required,
      options: parseOptionList(f.options),
      customConfig: configOf(f.customConfig),
    };
  }
  const currentForm: FormDefinition = { id: current.id, name: current.name, fields: all, systemColumns: QUERY_SYSTEM_COLUMNS };
  const usable = queryableFields(currentForm);
  const formIds = new Set([current.id]);
  const crossRefs: QueryScopeCrossRef[] = usable.filter(f => isCrossReferenceType(f.type)).map(field => {
    const cfg = configOf(field.customConfig);
    const child = field.type === 'child-cross-reference';
    const targetId = (child && typeof cfg.parentFormId === 'string' && cfg.parentFormId)
      || resolveCrossRefLinkedForm(cfg, field.type).targetFormId;
    if (targetId) formIds.add(targetId);
    const linkedForm = targetId ? (targetId === current.id ? currentForm : forms[targetId] || null) : null;
    return {
      field,
      linkedForm,
      reverseFieldId: child && typeof cfg.parentFieldId === 'string' ? cfg.parentFieldId : undefined,
    };
  });
  const linked = new Map<string, FormDefinition>();
  for (const ref of crossRefs) if (ref.linkedForm) linked.set(ref.linkedForm.id, ref.linkedForm);
  return {
    currentForm,
    fields: usable.filter(f => !isCrossReferenceType(f.type)),
    crossRefs,
    linkedForms: [...linked.values()],
    formIds,
  };
}

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const SYSTEM_TABLES = ['user_profiles', 'organizations', 'projects', 'forms', 'form_fields', 'form_submissions',
  'workflows', 'reports', 'project_users', 'asset_permissions', 'project_permissions'];

/** Sources in a query that are outside the current form and its cross-referenced forms. */
export function outOfScopeSources(query: string, scope: Pick<FieldQueryScope, 'formIds'>): string[] {
  const found = new Set<string>();
  const source = new RegExp(`\\b(?:FROM|JOIN|UPDATE\\s+FORM|INSERT\\s+(?:INTO\\s+)?(?:FORM\\s+)?)\\s*["']?(${UUID})["']?`, 'gi');
  for (const m of query.matchAll(source)) {
    if (!scope.formIds.has(m[1])) found.add(m[1]);
  }
  for (const m of query.matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_]\w*)\b/gi)) {
    if (SYSTEM_TABLES.includes(m[1].toLowerCase())) found.add(m[1]);
  }
  return [...found];
}

export function isQueryInScope(query: string, scope: Pick<FieldQueryScope, 'formIds'>): boolean {
  return outOfScopeSources(query, scope).length === 0;
}

export const fieldRef = (id: string) => `FIELD("${id}")`;
export const currentRef = (id: string) => `CURRENT("${id}")`;
export const linkedRef = (id: string) => `LINKED("${id}")`;

export function selectFieldQuery(formId: string, fieldId: string, via?: QueryScopeCrossRef): string {
  const where = via ? `\nWHERE ${linkedRef(via.field.id)}` : '';
  return `SELECT ${fieldRef(fieldId)}\nFROM "${formId}"${where}`;
}

export function linkedRecordsQuery(ref: QueryScopeCrossRef): string {
  const form = ref.linkedForm;
  if (!form) return '';
  const cfg = configOf(ref.field.customConfig);
  const nested = configOf(cfg.crossRefConfig || cfg);
  const preferred = [cfg.tableDisplayFields, cfg.displayColumns, nested.tableDisplayFields, nested.displayColumns]
    .find(v => Array.isArray(v) && v.length) as string[] | undefined;
  const available = queryableFields(form).filter(f => f.type !== 'query-field' && !isCrossReferenceType(f.type));
  const chosen = (preferred || []).filter(id => form.fields[id]);
  const ids = chosen.length ? chosen : available.slice(0, 5).map(f => f.id);
  const columns = ids.length ? ids.map(fieldRef).join(', ') : 'submission_id';
  return `SELECT ${columns}\nFROM "${form.id}"\nWHERE ${linkedRef(ref.field.id)}`;
}

export function crossRefJoin(ref: QueryScopeCrossRef, alias = 'linked'): string {
  const form = ref.linkedForm;
  if (!form) return '';
  const on = ref.reverseFieldId
    ? `submission_id = ${alias}.${fieldRef(ref.reverseFieldId)}`
    : `${fieldRef(ref.field.id)} = ${alias}.submission_id`;
  return ` LEFT JOIN "${form.id}" AS ${alias} ON ${on} `;
}

/** Insert a JOIN clause before WHERE and later clauses. */
export function insertJoinClause(query: string, join: string, currentFormId: string): string {
  if (!query.trim()) return `SELECT *\nFROM "${currentFormId}"\n${join.trim()}`;
  let depth = 0;
  for (let i = 0; i < query.length; i++) {
    const c = query[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0 && /\s/.test(c) && /^(WHERE|GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET)\b/i.test(query.slice(i + 1))) {
      return `${query.slice(0, i).trimEnd()}\n${join.trim()}\n${query.slice(i + 1)}`;
    }
  }
  return `${query.trimEnd().replace(/;$/, '')}\n${join.trim()}`;
}

export function nextJoinAlias(query: string): string {
  let n = 1;
  while (new RegExp(`\\bAS\\s+linked${n === 1 ? '' : n}\\b`, 'i').test(query)) n++;
  return `linked${n === 1 ? '' : n}`;
}

/** Add a field to an existing SELECT on the same form, or start a new query for it. */
export function addFieldToQuery(query: string, formId: string, fieldId: string, via?: QueryScopeCrossRef): string | null {
  if (!query.trim()) return selectFieldQuery(formId, fieldId, via);
  const match = query.match(/^(\s*SELECT\s+(?:DISTINCT\s+)?)([\s\S]*?)(\s+FROM\s+["']?([0-9a-fA-F-]{36}))/i);
  if (!match) return null;
  const source = match[4];
  const join = query.match(new RegExp(`JOIN\\s+["']?${formId}["']?\\s+(?:AS\\s+)?(\\w+)\\s+ON`, 'i'));
  if (source !== formId && !join) return null;
  const ref = source !== formId || (via && join) ? `${join![1]}.${fieldRef(fieldId)}` : fieldRef(fieldId);
  const columns = match[2].trim() === '*' ? ref : `${match[2].trimEnd()}, ${ref}`;
  return `${match[1]}${columns}${query.slice(match[1].length + match[2].length)}`;
}

/* ---------- Runtime helpers ---------- */

const CURRENT_CALL = /\bCURRENT\s*\(\s*["']([^"']+)["']\s*\)/gi;
const LINKED_CALL = /\bLINKED\s*\(\s*["']([^"']+)["']\s*\)/gi;

export function usesCurrentRecord(query: string): boolean {
  return new RegExp(CURRENT_CALL.source, 'i').test(query) || new RegExp(LINKED_CALL.source, 'i').test(query);
}

export function currentRecordRefs(query: string): { current: string[]; linked: string[] } {
  return {
    current: [...new Set([...query.matchAll(CURRENT_CALL)].map(m => m[1]))],
    linked: [...new Set([...query.matchAll(LINKED_CALL)].map(m => m[1]))],
  };
}

export const currentKey = (id: string) => `__current_${id}`;
export const linkedKey = (id: string) => `__linked_${id}`;

/** Rewrite CURRENT() and LINKED() into row lookups that the SELECT engine understands. */
export function rewriteCurrentRecordRefs(expr: string): string {
  return expr
    .replace(CURRENT_CALL, (_m, id) => `FIELD("${currentKey(id)}")`)
    .replace(LINKED_CALL, (_m, id) => `FIELD("${linkedKey(id)}") = 'true'`);
}

/** Every identifier stored for the records in a cross-reference value. */
export function crossRefIds(value: unknown): Set<string> {
  const ids = new Set<string>();
  const visit = (v: unknown) => {
    if (v === null || v === undefined || v === '') return;
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (typeof v === 'string') {
      const s = v.trim();
      if (s.startsWith('[') || s.startsWith('{')) {
        try { visit(JSON.parse(s)); return; } catch { /* plain text */ }
      }
      ids.add(s);
      return;
    }
    if (typeof v === 'object') {
      const o = v as Record<string, unknown>;
      for (const key of ['id', 'submission_id', 'submissionId', 'submission_ref_id', 'submissionRefId']) {
        if (typeof o[key] === 'string' && o[key]) ids.add(o[key] as string);
      }
    }
  };
  visit(value);
  return ids;
}

export function rowIsReferenced(ids: Set<string>, row: Record<string, unknown>): boolean {
  return ['id', 'submission_ref_id', 'submission_id'].some(k => typeof row[k] === 'string' && ids.has(row[k] as string));
}

export function currentValue(value: unknown): unknown {
  if (value === null || value === undefined || value === '') return null;
  if (Array.isArray(value)) {
    if (!value.length) return null;
    return value.map(v => {
      if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        return String(o.submission_ref_id ?? o.label ?? o.value ?? o.id ?? '');
      }
      return String(v);
    }).join(', ');
  }
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if ('result' in o) return null;
    return o.value ?? o.label ?? o.id ?? JSON.stringify(o);
  }
  return value;
}
