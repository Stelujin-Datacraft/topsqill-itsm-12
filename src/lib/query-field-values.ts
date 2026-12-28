import { filterCategory, normalizeFieldType } from '@/lib/typed-filters';

export interface QueryOption {
  id: string;
  value: string;
  label: string;
  color?: string;
}

export type QueryValueKind = 'option' | 'user' | 'group' | 'access';

const OPTION_TYPES = new Set(['select', 'dropdown', 'multi-select', 'multiselect', 'radio', 'checkbox', 'multi-checkbox', 'status', 'tags']);

export function queryValueKind(type?: string | null): QueryValueKind | null {
  const t = normalizeFieldType(type);
  if (OPTION_TYPES.has(t)) return 'option';
  const category = filterCategory(t);
  if (category === 'user' || category === 'group' || category === 'access') return category;
  return null;
}

export function parseOptionList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Normalize dropdown options, giving every option a stable id that is unique within its field. */
export function queryOptions(raw: unknown): QueryOption[] {
  const seen = new Set<string>();
  const out: QueryOption[] = [];
  for (const item of parseOptionList(raw)) {
    if (item === null || item === undefined || item === '') continue;
    const o = typeof item === 'object' ? item as Record<string, unknown> : { value: item, label: item };
    const value = String(o.value ?? o.label ?? o.id ?? '');
    const label = String(o.label ?? o.value ?? o.id ?? '');
    if (!value && !label) continue;
    const base = String(o.id || `opt-${value || label}`).replace(/["']/g, '');
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
    seen.add(id);
    out.push({ id, value: value || label, label: label || value, color: typeof o.color === 'string' ? o.color : undefined });
  }
  return out;
}

export const optionRef = (fieldId: string, optionId: string) => `OPTION("${fieldId}", "${optionId}")`;
export const userRef = (id: string) => `USER("${id}")`;
export const groupRef = (id: string) => `GROUP("${id}")`;

export type ValueConditionOperator = 'any' | 'none' | 'all';

export function valueCondition(fieldExpr: string, refs: string[], operator: ValueConditionOperator = 'any'): string {
  if (!refs.length) return '';
  if (operator === 'all') return refs.length === 1 ? `${fieldExpr} = ${refs[0]}` : `(${refs.map(r => `${fieldExpr} = ${r}`).join(' AND ')})`;
  if (refs.length === 1) return `${fieldExpr} ${operator === 'none' ? '!=' : '='} ${refs[0]}`;
  return `${fieldExpr} ${operator === 'none' ? 'NOT IN' : 'IN'} (${refs.join(', ')})`;
}

function topLevelKeyword(query: string, pattern: RegExp, from = 0): number {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < query.length; i++) {
    const c = query[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (i >= from && depth === 0 && (i === 0 || /\s/.test(query[i - 1])) && pattern.test(query.slice(i))) return i;
  }
  return -1;
}

/** Add a WHERE condition to a SELECT on the given form, or start a new query. */
export function addWhereCondition(query: string, condition: string, formId: string, fieldId: string): string {
  const fresh = `SELECT FIELD("${fieldId}")\nFROM "${formId}"\nWHERE ${condition}`;
  const source = query.match(/^\s*SELECT\s[\s\S]*?\sFROM\s+["']?([0-9a-fA-F-]{36})/i)?.[1];
  if (!source) return fresh;
  const joined = new RegExp(`JOIN\\s+["']?${formId}["']?\\s+(?:AS\\s+)?(\\w+)\\s+ON`, 'i').exec(query);
  if (source !== formId && !joined) return fresh;
  const cond = source !== formId && joined
    ? condition.split(`FIELD("${fieldId}")`).join(`${joined[1]}.FIELD("${fieldId}")`)
    : condition;
  const body = query.trimEnd().replace(/;$/, '');
  const where = topLevelKeyword(body, /^WHERE\b/i);
  const tail = topLevelKeyword(body, /^(GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET)\b/i);
  const head = (tail >= 0 ? body.slice(0, tail) : body).trimEnd();
  const rest = tail >= 0 ? `\n${body.slice(tail)}` : '';
  if (where >= 0 && (tail < 0 || where < tail)) {
    const existing = head.slice(where + 5).trim();
    const left = topLevelKeyword(existing, /^OR\b/i) >= 0 ? `(${existing})` : existing;
    return `${head.slice(0, where)}WHERE ${left}\nAND ${cond}${rest}`;
  }
  return `${head}\nWHERE ${cond}${rest}`;
}

/* ---------- Runtime ---------- */

const OPTION_CALL = /\bOPTION\s*\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)/gi;
const IDENTITY_CALL = /\b(USER|GROUP)\s*\(\s*["']([^"']+)["']\s*\)/gi;

export function optionFieldIds(query: string): string[] {
  return [...new Set([...query.matchAll(OPTION_CALL)].map(m => m[1]))];
}

const literal = (value: string) => `'${value.replace(/'/g, "\\'")}'`;

/** Replace OPTION(), USER(), and GROUP() with the values stored on records. */
export function resolveValueRefs(expr: string, options: Record<string, QueryOption[]>): string {
  return expr
    .replace(OPTION_CALL, (_m, fieldId: string, optionId: string) => {
      const option = options[fieldId]?.find(o => o.id === optionId);
      if (!option) throw new Error(`Option "${optionId}" was not found on field "${fieldId}".`);
      return literal(option.value);
    })
    .replace(IDENTITY_CALL, (_m, _kind: string, id: string) => literal(id));
}

/** Map a stored option id or label onto the option's value. */
export function normalizeOptionValue(value: unknown, options: QueryOption[]): unknown {
  const v = parseMaybe(value);
  if (Array.isArray(v)) return v.map(item => normalizeOptionValue(item, options));
  if (typeof v !== 'string' || options.some(o => o.value === v)) return v;
  return options.find(o => o.id === v || o.label === v)?.value ?? v;
}

function parseMaybe(value: unknown): unknown {
  if (typeof value === 'string') {
    const s = value.trim();
    if (s.startsWith('[') || s.startsWith('{')) {
      try { return JSON.parse(s); } catch { return value; }
    }
  }
  return value;
}

function itemIds(value: unknown): string[] {
  const v = parseMaybe(value);
  if (v === null || v === undefined || v === '') return [];
  if (Array.isArray(v)) return v.flatMap(itemIds);
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('users' in o || 'groups' in o) return [...itemIds(o.users), ...itemIds(o.groups)];
    const id = o.id ?? o.user_id ?? o.group_id ?? o.value;
    return id === undefined || id === null ? [] : [String(id)];
  }
  return [String(v).replace(/^(user|group):/, '')];
}

function isMultiValue(value: unknown): boolean {
  const v = parseMaybe(value);
  return Array.isArray(v) || (!!v && typeof v === 'object' && ('users' in v || 'groups' in v));
}

const FIELD_EXPR = String.raw`FIELD\s*\(\s*['"]([^'"]+)['"]\s*\)`;
const STR = String.raw`'(?:[^'\\]|\\.)*'`;
const COMPARE = new RegExp(String.raw`${FIELD_EXPR}\s*(!=|<>|=)\s*(${STR})`, 'gi');
const MEMBER = new RegExp(String.raw`${FIELD_EXPR}\s+(NOT\s+)?IN\s*\(\s*(${STR}(?:\s*,\s*${STR})*)\s*\)`, 'gi');
const unquote = (s: string) => s.slice(1, -1).replace(/\\'/g, "'");

/** Evaluate comparisons on multi-select and access values, which hold several entries. */
export function resolveMultiValueConditions(condition: string, row: Record<string, unknown>): string {
  return condition
    .replace(MEMBER, (match, id: string, negated: string | undefined, list: string) => {
      if (!isMultiValue(row[id])) return match;
      const held = itemIds(row[id]);
      const wanted = (list.match(new RegExp(STR, 'g')) || []).map(unquote);
      const hit = wanted.some(w => held.includes(w));
      return String(negated ? !hit : hit);
    })
    .replace(COMPARE, (match, id: string, op: string, value: string) => {
      if (!isMultiValue(row[id])) return match;
      const hit = itemIds(row[id]).includes(unquote(value));
      return String(op === '=' ? hit : !hit);
    });
}
