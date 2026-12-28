import type { FieldDefinition, FormDefinition } from '@/services/schemaCache';
import { queryableFields } from '@/lib/field-query-scope';
import { findSubqueries } from '@/lib/update-subqueries';
import { queryOptions, queryValueKind, type QueryOption } from '@/lib/query-field-values';

export interface QueryIdentity {
  id: string;
  name: string;
  email?: string;
}

interface NamedField {
  field: FieldDefinition;
  form: FormDefinition;
  name: string;
  options: Array<QueryOption & { name: string }>;
}

export interface QueryNameCatalog {
  forms: Map<string, FormDefinition>;
  formNames: Map<string, string>;
  fields: Map<string, NamedField>;
  users: Map<string, QueryIdentity & { label: string }>;
  groups: Map<string, QueryIdentity & { label: string }>;
  /** Forms that typed names and suggestions may resolve to. */
  writable: FormDefinition[];
  currentFormId?: string;
}

export type QueryRefKind = 'form' | 'field' | 'current' | 'linked' | 'option-field' | 'option' | 'user' | 'group';

export interface QueryRef {
  kind: QueryRefKind;
  /** Range covering the quotes. */
  from: number;
  to: number;
  value: string;
  quote: string;
  alias?: string;
  /** For option values, the field argument of the same OPTION() call. */
  owner?: QueryRef;
}

const clean = (s: string) => s.replace(/["'\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
const key = (s: string) => clean(s).toLowerCase();

function uniqueNames<T>(items: T[], label: (item: T) => string, fallback: (item: T) => string = () => ''): string[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(label(item)), (counts.get(key(label(item))) || 0) + 1);
  const seen = new Map<string, number>();
  return items.map(item => {
    const base = clean(label(item)) || 'Untitled';
    const k = key(label(item));
    if ((counts.get(k) || 0) < 2) return base;
    const extra = clean(fallback(item));
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return extra ? `${base} (${extra})` : n === 1 ? base : `${base} (${n})`;
  });
}

function identities(list: QueryIdentity[]) {
  const unique = [...new Map(list.map(i => [i.id, i])).values()];
  const names = uniqueNames(unique, i => i.name || i.email || i.id, i => (i.email && i.email !== i.name ? i.email : ''));
  return new Map(unique.map((i, n) => [i.id, { ...i, label: names[n] }]));
}

export function buildQueryNameCatalog(input: {
  forms: Record<string, FormDefinition>;
  writable?: FormDefinition[];
  currentFormId?: string;
  users?: QueryIdentity[];
  groups?: QueryIdentity[];
}): QueryNameCatalog {
  const forms = new Map(Object.entries(input.forms));
  for (const form of input.writable || []) forms.set(form.id, form);
  const writable = input.writable || [...forms.values()];
  const writableIds = new Set(writable.map(f => f.id));
  const writableNames = uniqueNames(writable, f => f.name);
  const formNames = new Map<string, string>();
  writable.forEach((f, i) => formNames.set(f.id, writableNames[i]));
  const fields = new Map<string, NamedField>();
  for (const form of forms.values()) {
    if (!writableIds.has(form.id)) formNames.set(form.id, clean(form.name) || 'Untitled');
    const list = Object.values(form.fields);
    const names = uniqueNames(list, f => f.label);
    list.forEach((field, i) => {
      const options = queryValueKind(field.type) === 'option' ? queryOptions(field.options) : [];
      const optionNames = uniqueNames(options, o => o.label);
      fields.set(field.id, { field, form, name: names[i], options: options.map((o, n) => ({ ...o, name: optionNames[n] })) });
    });
  }
  return {
    forms, formNames, fields, writable,
    users: identities(input.users || []),
    groups: identities(input.groups || []),
    currentFormId: input.currentFormId,
  };
}

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const CALL = /(?:\b(\w+)\.)?\b(FIELD|CURRENT|LINKED|USER|GROUP)\s*\(\s*(["'])([^"'\n]*)\3/gi;
const OPTION = /\bOPTION\s*\(\s*(["'])([^"'\n]*)\1\s*,\s*(["'])([^"'\n]*)\3/gi;
const SOURCE = /\b(FROM|JOIN|UPDATE\s+FORM|INSERT(?:\s+INTO)?(?:\s+FORM)?)\s+(?:(["'])([^"'\n]+)\2|([0-9a-fA-F-]{36}))/gi;
const ALIAS = /^\s+(?:AS\s+)?(?!(?:WHERE|GROUP|HAVING|ORDER|LIMIT|OFFSET|JOIN|INNER|LEFT|RIGHT|FULL|CROSS|OUTER|ON|SET|VALUES|SELECT|AS)\b)(\w+)/i;

const CALL_KIND: Record<string, QueryRefKind> = { FIELD: 'field', CURRENT: 'current', LINKED: 'linked', USER: 'user', GROUP: 'group' };

function quoted(start: number, quote: string, value: string, kind: QueryRefKind): QueryRef {
  return { kind, from: start, to: start + value.length + 2, value, quote };
}

interface Source { ref: QueryRef; keyword: string; alias?: string }

function sources(query: string): Source[] {
  const out: Source[] = [];
  for (const m of query.matchAll(SOURCE)) {
    const end = m.index! + m[0].length;
    const ref = m[2]
      ? quoted(end - m[3].length - 2, m[2], m[3], 'form')
      : { kind: 'form' as const, from: end - m[4].length, to: end, value: m[4], quote: '' };
    out.push({ ref, keyword: m[1].toUpperCase().split(/\s/)[0], alias: ALIAS.exec(query.slice(end))?.[1]?.toLowerCase() });
  }
  return out;
}

/** Every place in a query that holds a form, field, option, user, or group reference. */
export function queryRefs(query: string, catalog?: QueryNameCatalog): QueryRef[] {
  const refs: QueryRef[] = sources(query).map(s => s.ref);
  for (const m of query.matchAll(CALL)) {
    const start = m.index! + m[0].indexOf(m[3], m[0].indexOf('('));
    refs.push({ ...quoted(start, m[3], m[4], CALL_KIND[m[2].toUpperCase()]), alias: m[1]?.toLowerCase() });
  }
  for (const m of query.matchAll(OPTION)) {
    const first = m.index! + m[0].indexOf(m[1], m[0].indexOf('('));
    const owner = quoted(first, m[1], m[2], 'option-field');
    const second = query.indexOf(m[3], owner.to);
    refs.push(owner, { ...quoted(second, m[3], m[4], 'option'), owner });
  }
  if (catalog) {
    const taken = new Set(refs.map(r => r.from));
    for (const m of query.matchAll(/(?:\b(\w+)\.)?\b(FIELD|CURRENT|LINKED|USER|GROUP|OPTION)\s*\(\s*(["'])([^"'\n]+)\3/gi)) {
      const start = m.index! + m[0].length - m[4].length - 2;
      if (taken.has(start)) continue;
      const fn = m[2].toUpperCase();
      refs.push({ ...quoted(start, m[3], m[4], fn === 'OPTION' ? 'option-field' : CALL_KIND[fn]), alias: m[1]?.toLowerCase() });
      taken.add(start);
    }
    for (const m of query.matchAll(/"([0-9a-fA-F-]{36})"/g)) {
      if (!taken.has(m.index!) && catalog.forms.has(m[1])) refs.push(quoted(m.index!, '"', m[1], 'form'));
    }
  }
  return refs.sort((a, b) => a.from - b.from);
}

function only<T>(list: T[]): T | undefined {
  return list.length === 1 ? list[0] : undefined;
}

function pick<T>(list: T[], value: string, ...names: Array<(item: T) => string | undefined>): T | undefined {
  const k = key(value);
  if (!k) return undefined;
  for (const name of names) {
    const hits = list.filter(item => { const n = name(item); return n !== undefined && key(n) === k; });
    if (hits.length) return only(hits);
  }
  return undefined;
}

function resolveForm(value: string, catalog: QueryNameCatalog): string | undefined {
  if (catalog.forms.has(value)) return value;
  if (UUID.test(value)) return undefined;
  return pick(catalog.writable, value, f => catalog.formNames.get(f.id), f => f.name)?.id;
}

export interface QueryContext {
  sources: string[];
  aliases: Map<string, string>;
  subqueries?: Array<{ start: number; end: number; ctx: QueryContext }>;
  outer?: string;
}

export function queryContext(query: string, catalog: QueryNameCatalog): QueryContext {
  const subs = findSubqueries(query);
  const ids: string[] = [];
  const aliases = new Map<string, string>();
  for (const s of sources(query)) {
    if (subs.some(sub => s.ref.from > sub.start && s.ref.to <= sub.end)) continue;
    const id = resolveForm(s.ref.value, catalog);
    if (!id) continue;
    if (!ids.includes(id)) ids.push(id);
    if (s.alias) aliases.set(s.alias, id);
  }
  const subqueries = subs.map(sub => {
    const open = query.indexOf('(', sub.start);
    return { start: open, end: sub.end, ctx: queryContext(query.slice(open + 1, sub.end - 1), catalog) };
  });
  return { sources: ids, aliases, subqueries };
}

/** The context of the innermost SELECT that contains a position. */
export function contextAt(ctx: QueryContext, pos: number): QueryContext {
  const sub = ctx.subqueries?.find(s => pos > s.start && pos < s.end);
  if (!sub) return ctx;
  const inner = contextAt(sub.ctx, pos - sub.start - 1);
  return inner.sources.length ? { ...inner, outer: ctx.outer || ctx.sources[0] } : ctx;
}

/** Forms whose fields a reference most likely belongs to, nearest first. */
export function fieldForms(kind: QueryRefKind, ctx: QueryContext, catalog: QueryNameCatalog, alias?: string): FormDefinition[] {
  const writable = new Map(catalog.writable.map(f => [f.id, f]));
  const order: string[] = [];
  const aliased = alias ? ctx.aliases.get(alias) : undefined;
  if (aliased) order.push(aliased);
  if (kind === 'current' || kind === 'linked') {
    const owner = catalog.currentFormId || ctx.outer;
    if (owner) order.push(owner);
  }
  order.push(...ctx.sources);
  if (catalog.currentFormId) order.push(catalog.currentFormId);
  return [...new Set(order)].map(id => writable.get(id)).filter((f): f is FormDefinition => !!f);
}

function fieldsOf(form: FormDefinition, catalog: QueryNameCatalog, kind: QueryRefKind): NamedField[] {
  return queryableFields(form)
    .map(f => catalog.fields.get(f.id)!)
    .filter(f => f && (kind !== 'option-field' || f.options.length > 0)
      && (kind !== 'linked' || f.field.type === 'cross-reference' || f.field.type === 'child-cross-reference'));
}

function fieldIn(list: NamedField[], value: string) {
  return pick(list, value, f => f.name, f => f.field.label);
}

function resolveField(ref: QueryRef, ctx: QueryContext, catalog: QueryNameCatalog): string | undefined {
  if (catalog.fields.has(ref.value)) return ref.value;
  if (UUID.test(ref.value)) return undefined;
  const near = fieldForms(ref.kind, ctx, catalog, ref.alias);
  for (const form of near) {
    const hit = fieldIn(fieldsOf(form, catalog, ref.kind), ref.value);
    if (hit) return hit.field.id;
  }
  const k = key(ref.value);
  for (const form of catalog.writable) {
    const prefix = `${key(catalog.formNames.get(form.id)!)}.`;
    if (k.startsWith(prefix)) {
      const hit = fieldIn(fieldsOf(form, catalog, ref.kind), k.slice(prefix.length));
      if (hit) return hit.field.id;
    }
  }
  if (near.length && ref.kind !== 'option-field') return undefined;
  return fieldIn(catalog.writable.flatMap(f => fieldsOf(f, catalog, ref.kind)), ref.value)?.field.id;
}

function resolveIdentity(map: QueryNameCatalog['users'], value: string): string | undefined {
  if (map.has(value)) return value;
  if (UUID.test(value)) return undefined;
  return pick([...map.values()], value, i => i.label, i => i.name, i => i.email)?.id;
}

function resolveRef(ref: QueryRef, ctx: QueryContext, catalog: QueryNameCatalog): string | undefined {
  switch (ref.kind) {
    case 'form': return resolveForm(ref.value, catalog);
    case 'user': return resolveIdentity(catalog.users, ref.value);
    case 'group': return resolveIdentity(catalog.groups, ref.value);
    case 'option': {
      const fieldId = resolveField(ref.owner!, ctx, catalog);
      const options = fieldId ? catalog.fields.get(fieldId)?.options || [] : [];
      if (options.some(o => o.id === ref.value)) return ref.value;
      return pick(options, ref.value, o => o.name, o => o.label, o => o.value)?.id;
    }
    default: return resolveField(ref, ctx, catalog);
  }
}

export interface QueryNameChange { from: number; to: number; insert: string }

/** Changes that turn typed names into the IDs the query engine uses. */
export function queryNameChanges(query: string, catalog: QueryNameCatalog): QueryNameChange[] {
  const ctx = queryContext(query, catalog);
  const changes: QueryNameChange[] = [];
  for (const ref of queryRefs(query)) {
    if (!ref.value.trim()) continue;
    const id = resolveRef(ref, contextAt(ctx, ref.from), catalog);
    if (id && id !== ref.value) changes.push({ from: ref.from + 1, to: ref.to - 1, insert: id });
  }
  return changes;
}

export function applyQueryChanges(query: string, changes: QueryNameChange[]): string {
  let out = query;
  for (const c of [...changes].sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  return out;
}

export function resolveQueryNames(query: string, catalog: QueryNameCatalog): string {
  return applyQueryChanges(query, queryNameChanges(query, catalog));
}

export interface QueryNameLabel extends QueryRef {
  label: string;
  detail: string;
}

/** Readable labels for the IDs in a query. */
export function queryNameLabels(query: string, catalog: QueryNameCatalog): QueryNameLabel[] {
  const root = queryContext(query, catalog);
  const out: QueryNameLabel[] = [];
  for (const ref of queryRefs(query, catalog)) {
    const ctx = contextAt(root, ref.from);
    let label: string | undefined;
    let detail = '';
    if (ref.kind === 'form') {
      label = catalog.formNames.get(ref.value);
      detail = 'Form';
    } else if (ref.kind === 'user' || ref.kind === 'group') {
      const who = (ref.kind === 'user' ? catalog.users : catalog.groups).get(ref.value);
      label = who?.label;
      detail = ref.kind === 'user' ? `User${who?.email ? ` · ${who.email}` : ''}` : 'Group';
    } else if (ref.kind === 'option') {
      const owner = catalog.fields.get(resolveField(ref.owner!, ctx, catalog) || '');
      label = owner?.options.find(o => o.id === ref.value)?.name;
      detail = owner ? `${owner.name} value` : 'Value';
    } else {
      const f = catalog.fields.get(ref.value);
      if (f) {
        label = f.name;
        detail = `${f.form.name} field`;
        const resolved = resolveField({ ...ref, value: f.name }, ctx, catalog);
        if (resolved !== ref.value) label = `${catalog.formNames.get(f.form.id)}.${f.name}`;
      }
    }
    if (label) out.push({ ...ref, label, detail: `${detail} · ID ${ref.value}` });
  }
  return out;
}

export function readableQuery(query: string, catalog: QueryNameCatalog): string {
  return applyQueryChanges(query, queryNameLabels(query, catalog).map(l => ({ from: l.from, to: l.to, insert: `"${l.label}"` })));
}

/** Replace known IDs inside a message with their names. */
export function readableMessage(message: string, catalog: QueryNameCatalog): string {
  return message.replace(/"form_uuid"/g, '"Form Name"').replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g, id =>
    catalog.formNames.get(id) || catalog.fields.get(id)?.name || catalog.users.get(id)?.label || catalog.groups.get(id)?.label || id);
}

export function identityIds(query: string, kind: 'USER' | 'GROUP'): string[] {
  const re = new RegExp(`\\b${kind}\\s*\\(\\s*["']([0-9a-fA-F-]{36})["']`, 'gi');
  return [...new Set([...query.matchAll(re)].map(m => m[1]))].sort();
}

export function catalogFields(form: FormDefinition, catalog: QueryNameCatalog, kind: QueryRefKind = 'field') {
  return fieldsOf(form, catalog, kind);
}
