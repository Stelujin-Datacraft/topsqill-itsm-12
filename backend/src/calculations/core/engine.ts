// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { acceptsMany, reverseFieldOf, type CalcField } from './fields';
import { parseCalculation, parseSelect, UnsupportedQuery, UUID_RE, walk, walkSelect, type Calculation, type Expr, type Select } from './parser';
import { compare, equals, Identity, idsOf, isAccess, isBlank, maybeJson, num, num0, plain, references, refIds, Rows, scalar, text, truthy } from './values';

export interface CalcRecord {
  id?: string;
  form_id?: string;
  submission_ref_id?: string;
  submitted_by?: string;
  submitted_at?: string;
  approval_status?: string;
  submission_data: Record<string, any>;
  /** Marks an earlier version of a record, used to find links that were removed. */
  previous?: boolean;
}

/** Where the engine reads forms and records. */
export interface CalcSource {
  fields(formId: string): Promise<Map<string, CalcField>>;
  field(id: string): Promise<CalcField | undefined>;
  byIds(formId: string, ids: string[]): Promise<CalcRecord[]>;
  byRefs(formId: string, refs: string[]): Promise<CalcRecord[]>;
  /** Records of formId whose cross-reference field points at one of the given records. */
  referencing(formId: string, fieldId: string, targets: CalcRecord[]): Promise<CalcRecord[]>;
  all(formId: string): Promise<CalcRecord[]>;
}

export interface CalcClock {
  now: Date;
  timezone: string;
  userId?: string;
  userEmail?: string;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
export function localDate(date: Date, timezone: string): string {
  let f = formatters.get(timezone);
  if (!f) {
    try { f = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }); }
    catch { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }); }
    formatters.set(timezone, f);
  }
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(date)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}`;
}

const DAY = 86400000;
const dayNumber = (v: any): number => {
  const s = text(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY;
  const t = Date.parse(s);
  return Number.isNaN(t) ? NaN : Math.floor(t / DAY);
};
const fromDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => fromDay(dayNumber(date) + n);

function shiftDate(v: any, n: number, unit: string): any {
  if (isBlank(v)) return null;
  const s = text(v);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const d = new Date(dateOnly ? `${s}T00:00:00Z` : s);
  if (Number.isNaN(d.getTime())) return null;
  switch (String(unit || 'DAY').toUpperCase().replace(/S$/, '')) {
    case 'DAY': d.setUTCDate(d.getUTCDate() + n); break;
    case 'WEEK': d.setUTCDate(d.getUTCDate() + 7 * n); break;
    case 'MONTH': d.setUTCMonth(d.getUTCMonth() + n); break;
    case 'YEAR': d.setUTCFullYear(d.getUTCFullYear() + n); break;
    case 'HOUR': d.setUTCHours(d.getUTCHours() + n); break;
    case 'MINUTE': d.setUTCMinutes(d.getUTCMinutes() + n); break;
    case 'SECOND': d.setUTCSeconds(d.getUTCSeconds() + n); break;
    default: throw new Error(`Unknown date unit "${unit}"`);
  }
  return dateOnly ? d.toISOString().slice(0, 10) : d.toISOString();
}

const datePart = (v: any, part: 'y' | 'm' | 'd' | 'h' | 'mi' | 's') => {
  if (isBlank(v)) return null;
  const s = text(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m) return null;
  const i = { y: 1, m: 2, d: 3, h: 4, mi: 5, s: 6 }[part];
  return Number(m[i] || 0);
};

function toList(v: any): any[] {
  v = maybeJson(v);
  if (isBlank(v)) return [];
  if (isAccess(v)) return [...idsOf(v.users).map(id => new Identity('user', id)), ...idsOf(v.groups).map(id => new Identity('group', id))];
  return Array.isArray(v) ? v : [v];
}
const keyOf = (v: any) => (v && typeof v === 'object' ? idsOf(v)[0] ?? JSON.stringify(v) : String(v));
export function uniqueList(list: any[]): any[] {
  const seen = new Set<string>();
  const out: any[] = [];
  for (const v of list) {
    if (isBlank(v)) continue;
    const k = keyOf(v);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

function jsonPath(v: any, path: string): any {
  let cur = maybeJson(v);
  for (const m of String(path).matchAll(/\[(\d+)\]|\.([^.[\]]+)/g)) {
    if (cur === null || cur === undefined) return null;
    cur = m[1] !== undefined ? cur[Number(m[1])] : cur[m[2]];
  }
  return cur ?? null;
}

type Fn = (args: any[], ctx: Ctx) => any;
const FUNCTIONS: Record<string, Fn> = {
  CONCAT: a => a.map(text).join(''),
  CONCAT_WS: ([sep, ...a]) => a.filter(x => !isBlank(x)).map(text).join(text(sep)),
  LENGTH: ([s]) => text(s).length,
  LOWER: ([s]) => text(s).toLowerCase(),
  UPPER: ([s]) => text(s).toUpperCase(),
  TRIM: ([s]) => text(s).trim(),
  LTRIM: ([s]) => text(s).trimStart(),
  RTRIM: ([s]) => text(s).trimEnd(),
  SUBSTRING: ([s, start, len]) => { const t = text(s); const i = Math.max(0, num0(start) - 1); return len === undefined ? t.slice(i) : t.slice(i, i + num0(len)); },
  REPLACE: ([s, a, b]) => text(s).split(text(a)).join(text(b)),
  LEFT: ([s, n]) => text(s).slice(0, num0(n)),
  RIGHT: ([s, n]) => { const t = text(s); return num0(n) <= 0 ? '' : t.slice(-num0(n)); },
  NOW: (_a, c) => c.clock.now.toISOString(),
  CURRENT_TIMESTAMP: (_a, c) => c.clock.now.toISOString(),
  TODAY: (_a, c) => c.today,
  CURDATE: (_a, c) => c.today,
  CURRENT_DATE: (_a, c) => c.today,
  CURTIME: (_a, c) => c.clock.now.toISOString().slice(11, 19),
  CURRENT_TIME: (_a, c) => c.clock.now.toISOString().slice(11, 19),
  DATEDIFF: ([a, b]) => {
    if (isBlank(a) || isBlank(b)) return null;
    const d = dayNumber(a) - dayNumber(b);
    return Number.isNaN(d) ? null : d;
  },
  DATE_ADD: ([d, n, u]) => shiftDate(d, num0(n), text(u)),
  DATE_SUB: ([d, n, u]) => shiftDate(d, -num0(n), text(u)),
  YEAR: ([d]) => datePart(d, 'y'),
  MONTH: ([d]) => datePart(d, 'm'),
  DAY: ([d]) => datePart(d, 'd'),
  HOUR: ([d]) => datePart(d, 'h'),
  MINUTE: ([d]) => datePart(d, 'mi'),
  SECOND: ([d]) => datePart(d, 's'),
  ABS: ([n]) => Math.abs(num0(n)),
  ROUND: ([n, d]) => { const f = 10 ** num0(d); return Math.round(num0(n) * f) / f; },
  CEIL: ([n]) => Math.ceil(num0(n)),
  CEILING: ([n]) => Math.ceil(num0(n)),
  FLOOR: ([n]) => Math.floor(num0(n)),
  MOD: ([a, b]) => num0(a) % (num0(b) || 1),
  POWER: ([a, b]) => num0(a) ** num0(b),
  SQRT: ([n]) => Math.sqrt(num0(n)),
  GREATEST: a => a.filter(x => !isBlank(x)).reduce((m, x) => (m === null || compare(x, m) > 0 ? x : m), null),
  LEAST: a => a.filter(x => !isBlank(x)).reduce((m, x) => (m === null || compare(x, m) < 0 ? x : m), null),
  COALESCE: a => a.find(x => !isBlank(x)) ?? null,
  IFNULL: ([a, b]) => (isBlank(a) ? b : a),
  NULLIF: ([a, b]) => (equals(a, b) ? null : a),
  ARRAY: a => uniqueList(a.flatMap(toList)),
  ARRAY_APPEND: ([list, ...v]) => uniqueList([...toList(list), ...v.flatMap(toList)]),
  ARRAY_REMOVE: ([list, ...v]) => { const drop = new Set(v.flatMap(toList).map(keyOf)); return toList(list).filter(x => !drop.has(keyOf(x))); },
  ARRAY_LENGTH: ([list]) => toList(list).length,
  ARRAY_CONTAINS: ([list, v]) => toList(list).some(x => equals(x, v)),
  ARRAY_TO_STRING: ([list, sep]) => toList(list).map(text).join(sep === undefined ? ', ' : text(sep)),
  JSON_EXTRACT: ([v, p]) => jsonPath(v, text(p)),
  JSON_UNQUOTE: ([v]) => v,
};
FUNCTIONS.SUBSTR = FUNCTIONS.SUBSTRING;

const AGGREGATES = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'ARRAY_AGG', 'STRING_AGG', 'GROUP_CONCAT']);
const DATE_FUNCTIONS = new Set(['TODAY', 'CURDATE', 'CURRENT_DATE', 'NOW', 'CURRENT_TIMESTAMP', 'CURTIME', 'CURRENT_TIME']);
const DATE_VARS = new Set(['today', 'now', 'yesterday', 'this_week_start', 'this_month_start', 'this_year_start']);

export function isAggregate(e: Expr): boolean {
  let found = false;
  walk(e, (x, depth) => { if (depth === 0 && x.k === 'call' && AGGREGATES.has(x.name)) found = true; });
  return found;
}

interface Ctx {
  row: CalcRecord;
  current: CalcRecord;
  fields: Map<string, CalcField>;
  clock: CalcClock;
  today: string;
  subs: Map<Select, any[][]>;
  group?: CalcRecord[];
  links: Map<string, Link>;
  formId: string;
}
interface Link { reverse?: string; ids: Set<string>; refs: Set<string> }
type Eval = (c: Ctx) => any;

function readField(rec: CalcRecord, id: string, fields: Map<string, CalcField>): any {
  switch (id) {
    case 'submission_id': return rec.submission_ref_id || rec.id || null;
    case 'submission_ref_id': return rec.submission_ref_id || null;
    case 'id': return rec.id || null;
    case 'submitted_by': return rec.submitted_by || null;
    case 'submitted_at': return rec.submitted_at || null;
    case 'approval_status': return rec.approval_status || null;
  }
  const v = rec.submission_data[id];
  if (v === undefined) return null;
  if (typeof v === 'string') {
    const f = fields.get(id);
    if (f && f.options.length) return f.optionByKey.get(v)?.value ?? v;
    if (f?.kind === 'group' && v) return new Identity('group', v);
    return v;
  }
  if (Array.isArray(v)) {
    const f = fields.get(id);
    if (f && f.kind === 'multi' && f.options.length) return v.map(x => f.optionByKey.get(x)?.value ?? x);
  }
  return v;
}

function variable(name: string, c: Ctx): any {
  switch (name) {
    case 'current_user': return c.clock.userId || null;
    case 'current_user_email': return c.clock.userEmail || null;
    case 'today': return c.today;
    case 'now': return c.clock.now.toISOString();
    case 'form_id': return c.formId;
    case 'submission_id': return c.current.submission_ref_id || c.current.id || null;
    case 'yesterday': return addDays(c.today, -1);
    case 'this_week_start': { const d = dayNumber(c.today); return fromDay(d - new Date(d * DAY).getUTCDay()); }
    case 'this_month_start': return `${c.today.slice(0, 8)}01`;
    case 'this_year_start': return `${c.today.slice(0, 5)}01-01`;
  }
  return null;
}

function aggregate(name: string, arg: Eval | null, sep: any, c: Ctx, distinct: boolean): any {
  const group = c.group || [];
  if (name === 'COUNT' && !arg) return group.length;
  const saved = c.row;
  let vals: any[] = [];
  for (const r of group) { c.row = r; vals.push(arg!(c)); }
  c.row = saved;
  if (distinct) vals = uniqueList(vals);
  switch (name) {
    case 'COUNT': return vals.filter(v => !isBlank(v)).length;
    case 'SUM': { let s = 0; for (const v of vals) s += num0(v); return s; }
    case 'AVG': { let s = 0, n = 0; for (const v of vals) { const x = num(v); if (Number.isFinite(x)) { s += x; n++; } } return n ? s / n : 0; }
    case 'MIN': case 'MAX': {
      let best: any = null;
      for (const v of vals) {
        if (isBlank(v)) continue;
        if (best === null || (name === 'MIN' ? compare(v, best) < 0 : compare(v, best) > 0)) best = v;
      }
      if (best === null) return null;
      const x = num(best);
      return Number.isFinite(x) ? x : scalar(best);
    }
    case 'ARRAY_AGG': return uniqueList(vals.flatMap(toList));
    default: return vals.filter(v => !isBlank(v)).map(text).join(sep === undefined ? ', ' : text(sep));
  }
}

function compile(e: Expr, options: Map<string, CalcField>): Eval {
  const C = (x: Expr) => compile(x, options);
  switch (e.k) {
    case 'lit': { const v = e.v; return () => v; }
    case 'field': { const id = e.id; return c => readField(c.row, id, c.fields); }
    case 'current': { const id = e.id; return c => readField(c.current, id, options); }
    case 'linked': {
      const id = e.id;
      return c => {
        const l = c.links.get(id);
        if (!l) return false;
        if (l.reverse) return references(c.row.submission_data[l.reverse], c.current);
        return (!!c.row.id && l.ids.has(c.row.id)) || (!!c.row.submission_ref_id && l.refs.has(c.row.submission_ref_id));
      };
    }
    case 'option': {
      const f = options.get(e.field);
      const o = f?.options.find(x => x.id === e.option) || f?.optionByKey.get(e.option);
      if (!o) throw new Error(`Option "${e.option}" was not found on ${f?.label || 'that field'}`);
      return () => o.value;
    }
    case 'identity': { const v = new Identity(e.kind, e.id); return () => v; }
    case 'var': { const n = e.name; return c => variable(n, c); }
    case 'star': throw new UnsupportedQuery('* is only valid in SELECT * or COUNT(*)');
    case 'not': { const x = C(e.e); return c => !truthy(x(c)); }
    case 'neg': { const x = C(e.e); return c => -num0(x(c)); }
    case 'isnull': { const x = C(e.e); const n = e.negated; return c => isBlank(x(c)) !== n; }
    case 'like': {
      const x = C(e.e), p = C(e.p), n = e.negated, ci = e.ci;
      let last: string | null = null, re: RegExp;
      return c => {
        const v = x(c);
        if (v === null) return false;
        const pat = text(p(c));
        if (pat !== last) {
          last = pat;
          re = new RegExp('^' + pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', ci ? 'is' : 's');
        }
        return re.test(text(v)) !== n;
      };
    }
    case 'in': {
      const x = C(e.e), n = e.negated;
      if (e.sub) {
        const q = e.sub;
        return c => { const v = x(c); return (c.subs.get(q) || []).some(r => equals(v, r[0])) !== n; };
      }
      const list = e.list.map(C);
      return c => { const v = x(c); for (const f of list) if (equals(v, f(c))) return !n; return n; };
    }
    case 'case': {
      const base = e.base ? C(e.base) : null;
      const br = e.branches.map(b => [C(b.when), C(b.then)] as const);
      const other = C(e.otherwise);
      return c => {
        const b = base ? base(c) : undefined;
        for (const [w, t] of br) if (base ? equals(b, w(c)) : truthy(w(c))) return t(c);
        return other(c);
      };
    }
    case 'exists': { const q = e.q; return c => (c.subs.get(q)?.length || 0) > 0; }
    case 'sub': {
      const q = e.q;
      return c => {
        const rows = c.subs.get(q) || [];
        if (!rows.length) return null;
        if (rows.length === 1) return rows[0][0] ?? null;
        return new Rows(rows.map(r => r[0]));
      };
    }
    case 'call': {
      if (AGGREGATES.has(e.name)) {
        const a0 = e.args[0];
        const arg = !a0 || a0.k === 'star' ? null : C(a0);
        const sep = e.args[1] ? C(e.args[1]) : null;
        if (!arg && e.name !== 'COUNT') throw new UnsupportedQuery(`${e.name} needs a field`);
        return c => aggregate(e.name, arg, sep ? sep(c) : undefined, c, e.distinct);
      }
      if (e.name === 'IF') {
        const [cond, a, b] = e.args.map(C);
        return c => (truthy(cond(c)) ? a(c) : b ? b(c) : null);
      }
      if (e.name === 'WEIGHTED_VALUE' || e.name === 'FIELD_WEIGHTAGE' || e.name === 'WEIGHTAGE') {
        const a0 = e.args[0];
        const id = a0?.k === 'field' ? a0.id : a0?.k === 'lit' ? String(a0.v) : '';
        const w = Number(options.get(id)?.config.weightage) || 1;
        if (e.name !== 'WEIGHTED_VALUE') return () => w;
        const x = C(a0);
        return c => num0(x(c)) * w;
      }
      const fn = FUNCTIONS[e.name];
      if (!fn) throw new UnsupportedQuery(`Unknown function ${e.name}`);
      const args = e.args.map(C);
      if (e.name.startsWith('ARRAY')) return c => fn(args.map(f => { const v = f(c); return v instanceof Rows ? v.values : v; }), c);
      return c => fn(args.map(f => one(f(c))), c);
    }
    case 'bin': {
      const l = C(e.l), r = C(e.r);
      switch (e.op) {
        case 'AND': return c => truthy(l(c)) && truthy(r(c));
        case 'OR': return c => truthy(l(c)) || truthy(r(c));
        case '=': return c => equals(one(l(c)), one(r(c)));
        case '!=': return c => !equals(one(l(c)), one(r(c)));
        case '<': return c => { const a = one(l(c)), b = one(r(c)); return !isBlank(a) && !isBlank(b) && compare(a, b) < 0; };
        case '>': return c => { const a = one(l(c)), b = one(r(c)); return !isBlank(a) && !isBlank(b) && compare(a, b) > 0; };
        case '<=': return c => { const a = one(l(c)), b = one(r(c)); return !isBlank(a) && !isBlank(b) && compare(a, b) <= 0; };
        case '>=': return c => { const a = one(l(c)), b = one(r(c)); return !isBlank(a) && !isBlank(b) && compare(a, b) >= 0; };
        case '+': return c => num0(one(l(c))) + num0(one(r(c)));
        case '-': return c => num0(one(l(c))) - num0(one(r(c)));
        case '*': return c => num0(one(l(c))) * num0(one(r(c)));
        case '/': return c => { const d = num0(one(r(c))); return d === 0 ? null : num0(one(l(c))) / d; };
        case '%': return c => { const d = num0(one(r(c))); return d === 0 ? null : num0(one(l(c))) % d; };
        case '^': return c => num0(one(l(c))) ** num0(one(r(c)));
        case '||': return c => text(one(l(c))) + text(one(r(c)));
      }
    }
  }
  throw new UnsupportedQuery('Unsupported expression');
}

function one(v: any): any {
  if (v instanceof Rows) throw new Error(`A subquery returned ${v.values.length} values where one was expected. Use COUNT, MAX, MIN, or LIMIT 1.`);
  return v;
}

/* ---------- Analysis ---------- */

export interface CalculationInfo {
  calc: Calculation;
  /** Fields of the current record this calculation reads. */
  inputs: string[];
  /** Cross-reference fields whose linked records this calculation reads. */
  links: Array<{ fieldId: string; formId: string }>;
  /** Forms read by subqueries. */
  sources: string[];
  optionFields: string[];
  usesDate: boolean;
  usesUser: boolean;
  /** True when every input is on the current record. */
  local: boolean;
}

function subqueries(e: Expr | null): Select[] {
  const out: Select[] = [];
  walk(e, (x, depth) => {
    if (depth !== 0) return;
    if (x.k === 'sub' || x.k === 'exists') out.push(x.q);
    if (x.k === 'in' && x.sub) out.push(x.sub);
  });
  return out;
}

function selectSubs(q: Select): Select[] {
  return [...q.columns.flatMap(c => subqueries(c.e)), ...subqueries(q.where), ...q.groupBy.flatMap(subqueries), ...subqueries(q.having), ...q.orderBy.flatMap(o => subqueries(o.e))];
}

function conjuncts(e: Expr | null, out: Expr[] = []): Expr[] {
  if (!e) return out;
  if (e.k === 'bin' && e.op === 'AND') { conjuncts(e.l, out); conjuncts(e.r, out); } else out.push(e);
  return out;
}

/** A condition that limits a subquery to specific records. */
type Narrow =
  | { kind: 'linked'; id: string }
  | { kind: 'key'; expr: Expr; owner?: string };

export function narrowOf(q: Select): Narrow | null {
  for (const c of conjuncts(q.where)) {
    if (c.k === 'linked') return { kind: 'linked', id: c.id };
    if (c.k === 'bin' && c.op === '=' && c.l.k === 'field' && ['submission_id', 'submission_ref_id', 'id'].includes(c.l.id)) {
      const r = c.r;
      if (r.k === 'lit' || r.k === 'var' || r.k === 'current') return { kind: 'key', expr: r };
      // Legacy copies read the first linked record through JSON_EXTRACT.
      const inner = r.k === 'call' && r.name === 'JSON_UNQUOTE' ? r.args[0] : r;
      if (inner?.k === 'call' && inner.name === 'JSON_EXTRACT' && inner.args[0]?.k === 'field') {
        const owner = inner.args[0].id;
        const fixed: Expr = { ...inner, args: [{ k: 'current', id: owner }, ...inner.args.slice(1)] };
        return { kind: 'key', expr: fixed, owner };
      }
    }
  }
  return null;
}

function checkSupported(e: Expr) {
  walk(e, (x, depth) => {
    if (x.k === 'call' && !FUNCTIONS[x.name] && !AGGREGATES.has(x.name) && !['IF', 'WEIGHTED_VALUE', 'FIELD_WEIGHTAGE', 'WEIGHTAGE'].includes(x.name)) {
      throw new UnsupportedQuery(`Unknown function ${x.name}`);
    }
    if (depth === 0 && x.k === 'call' && AGGREGATES.has(x.name)) throw new UnsupportedQuery(`${x.name} must be used inside a SELECT`);
    if (depth === 0 && x.k === 'linked') throw new UnsupportedQuery('LINKED must be used inside a SELECT');
  });
}

const infoCache = new Map<string, CalculationInfo | Error>();

export function analyzeCalculation(sql: string): CalculationInfo {
  const hit = infoCache.get(sql);
  if (hit) { if (hit instanceof Error) throw hit; return hit; }
  try {
    const calc = parseCalculation(sql);
    checkSupported(calc.value);
    const inputs = new Set<string>();
    const links = new Map<string, { fieldId: string; formId: string }>();
    const sources = new Set<string>();
    const optionFields = new Set<string>();
    let usesDate = false, usesUser = false;
    const visitSelect = (q: Select) => {
      sources.add(q.formId);
      const n = narrowOf(q);
      if (n?.kind === 'key' && n.owner) {
        inputs.add(n.owner);
        links.set(n.owner + q.formId, { fieldId: n.owner, formId: q.formId });
      }
      walkSelect(q, (x, depth) => {
        if (depth === 0 && x.k === 'linked') links.set(x.id + q.formId, { fieldId: x.id, formId: q.formId });
      });
      selectSubs(q).forEach(visitSelect);
    };
    subqueries(calc.value).forEach(visitSelect);
    walk(calc.value, (x, depth) => {
      if (x.k === 'field' && depth === 0 && UUID_RE.test(x.id)) inputs.add(x.id);
      if (x.k === 'current' || x.k === 'linked') inputs.add(x.id);
      if (x.k === 'option') optionFields.add(x.field);
      if (x.k === 'call' && DATE_FUNCTIONS.has(x.name)) usesDate = true;
      if (x.k === 'var') {
        if (DATE_VARS.has(x.name)) usesDate = true;
        if (x.name.startsWith('current_user')) usesUser = true;
      }
    });
    const info: CalculationInfo = {
      calc, inputs: [...inputs], links: [...links.values()], sources: [...sources],
      optionFields: [...optionFields], usesDate, usesUser, local: sources.size === 0,
    };
    if (infoCache.size > 500) infoCache.clear();
    infoCache.set(sql, info);
    return info;
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    if (infoCache.size > 500) infoCache.clear();
    infoCache.set(sql, e);
    throw e;
  }
}

export function tryAnalyze(sql: string): CalculationInfo | null {
  try { return analyzeCalculation(sql); } catch { return null; }
}

/** Warnings about subqueries that may return several values for a single-value field. */
export function calculationWarnings(info: CalculationInfo, target?: CalcField): string[] {
  const out: string[] = [];
  walk(info.calc.value, (x, depth) => {
    if (depth !== 0 || x.k !== 'sub') return;
    const q = x.q;
    if (q.limit <= 1 || (q.columns.some(c => isAggregate(c.e)) && !q.groupBy.length)) return;
    const n = narrowOf(q);
    if (n?.kind === 'key') return;
    if (acceptsMany(target) && info.calc.value === x) return;
    out.push(`This subquery can return more than one value${target ? ` for ${target.label}` : ''}. Use COUNT, MAX, MIN, SUM, or LIMIT 1 to pick one.`);
  });
  return [...new Set(out)];
}

/* ---------- Execution ---------- */

interface CompiledSelect {
  q: Select;
  cols: Eval[];
  where: Eval | null;
  group: Eval[];
  having: Eval | null;
  order: Array<{ f: Eval; desc: boolean }>;
  agg: boolean;
  narrow: Narrow | null;
  key: Eval | null;
  subs: CompiledSelect[];
  linkIds: string[];
}

interface Compiled {
  info: CalculationInfo;
  value: Eval;
  subs: CompiledSelect[];
  fields: Map<string, CalcField>;
}

function compileSelect(q: Select, options: Map<string, CalcField>): CompiledSelect {
  const C = (x: Expr) => compile(x, options);
  const narrow = narrowOf(q);
  let where = q.where;
  if (narrow?.kind === 'key') {
    // The narrowed fetch already applies this lookup.
    const rest = conjuncts(q.where).filter(c => !(c.k === 'bin' && c.op === '=' && c.l.k === 'field' && ['submission_id', 'submission_ref_id', 'id'].includes(c.l.id)));
    where = rest.reduce<Expr | null>((a, b) => (a ? { k: 'bin', op: 'AND', l: a, r: b } : b), null);
  }
  const linkIds = new Set<string>();
  walkSelect(q, (x, d) => { if (d === 0 && x.k === 'linked') linkIds.add(x.id); });
  return {
    q,
    cols: q.columns.map(c => (c.e.k === 'star' ? (ctx: Ctx) => ctx.row.id || null : C(c.e))),
    where: where ? C(where) : null,
    group: q.groupBy.map(C),
    having: q.having ? C(q.having) : null,
    order: q.orderBy.map(o => ({ f: C(o.e), desc: o.desc })),
    agg: q.columns.some(c => isAggregate(c.e)),
    narrow,
    key: narrow?.kind === 'key' ? C(narrow.expr) : null,
    subs: selectSubs(q).map(s => compileSelect(s, options)),
    linkIds: [...linkIds],
  };
}

/** Evaluates calculations for one or many records, sharing fetched data. */
export class CalcRunner {
  private compiled = new Map<string, Promise<Compiled>>();
  private options = new Map<string, CalcField>();
  private loadedForms = new Set<string>();
  readonly today: string;

  constructor(public source: CalcSource, public clock: CalcClock) {
    this.today = localDate(clock.now, clock.timezone);
  }

  async loadForm(formId: string): Promise<Map<string, CalcField>> {
    const fields = await this.source.fields(formId);
    if (!this.loadedForms.has(formId)) {
      this.loadedForms.add(formId);
      fields.forEach((f, id) => this.options.set(id, f));
    }
    return fields;
  }

  field(id: string) { return this.options.get(id); }

  prepare(sql: string): Promise<Compiled> {
    let p = this.compiled.get(sql);
    if (!p) {
      p = (async () => {
        const info = analyzeCalculation(sql);
        const [fields] = await Promise.all([this.loadForm(info.calc.formId), ...info.sources.map(s => this.loadForm(s))]);
        for (const id of info.optionFields) {
          if (!this.options.has(id)) { const f = await this.source.field(id); if (f) this.options.set(id, f); }
        }
        return { info, fields, value: compile(info.calc.value, this.options), subs: subqueries(info.calc.value).map(q => compileSelect(q, this.options)) };
      })();
      this.compiled.set(sql, p);
      p.catch(() => this.compiled.delete(sql));
    }
    return p;
  }

  private ctx(rec: CalcRecord, formId: string, fields: Map<string, CalcField>): Ctx {
    return { row: rec, current: rec, fields, clock: this.clock, today: this.today, subs: new Map(), links: new Map(), formId };
  }

  /** Load every record the given calculations will read for these records, in as few requests as possible. */
  async prefetch(sqls: string[], records: CalcRecord[]): Promise<void> {
    const byId = new Map<string, Set<string>>();
    const byRef = new Map<string, Set<string>>();
    const reverse = new Map<string, { formId: string; fieldId: string }>();
    const whole = new Set<string>();
    const push = (m: Map<string, Set<string>>, k: string, v: string) => { let s = m.get(k); if (!s) m.set(k, s = new Set()); s.add(v); };
    const compiled = await Promise.all(sqls.map(s => this.prepare(s)));
    const visit = (s: CompiledSelect, c: Compiled) => {
      const form = s.q.formId;
      if (s.narrow?.kind === 'linked') {
        const rev = reverseFieldOf(this.options.get(s.narrow.id));
        if (rev) reverse.set(form + rev, { formId: form, fieldId: rev });
        else for (const r of records) {
          const { ids, refs } = refIds(r.submission_data[s.narrow.id]);
          ids.forEach(i => push(byId, form, i));
          refs.forEach(i => push(byRef, form, i));
        }
      } else if (s.narrow?.kind === 'key') {
        for (const r of records) {
          const k = s.key!(this.ctx(r, c.info.calc.formId, c.fields));
          if (isBlank(k)) continue;
          const v = text(k);
          push(UUID_RE.test(v) ? byId : byRef, form, v);
        }
      } else whole.add(form);
      s.subs.forEach(x => visit(x, c));
    };
    compiled.forEach(c => c.subs.forEach(s => visit(s, c)));
    await Promise.all([
      ...[...whole].map(f => this.source.all(f)),
      ...[...byId].filter(([f]) => !whole.has(f)).map(([f, ids]) => this.source.byIds(f, [...ids])),
      ...[...byRef].filter(([f]) => !whole.has(f)).map(([f, refs]) => this.source.byRefs(f, [...refs])),
      ...[...reverse.values()].filter(r => !whole.has(r.formId)).map(r => this.source.referencing(r.formId, r.fieldId, records)),
    ]);
  }

  private async runSelect(s: CompiledSelect, outer: Ctx): Promise<any[][]> {
    const q = s.q;
    const fields = await this.source.fields(q.formId);
    const c: Ctx = { ...outer, fields, group: undefined, links: new Map(outer.links), subs: new Map(outer.subs) };
    for (const id of s.linkIds) {
      if (c.links.has(id)) continue;
      const { ids, refs } = refIds(outer.current.submission_data[id]);
      c.links.set(id, { reverse: reverseFieldOf(this.options.get(id)), ids: new Set(ids), refs: new Set(refs) });
    }
    let rows: CalcRecord[];
    if (s.narrow?.kind === 'linked') {
      const l = c.links.get(s.narrow.id)!;
      if (l.reverse) rows = outer.current.id ? await this.source.referencing(q.formId, l.reverse, [outer.current]) : [];
      else {
        const [a, b] = await Promise.all([
          l.ids.size ? this.source.byIds(q.formId, [...l.ids]) : [],
          l.refs.size ? this.source.byRefs(q.formId, [...l.refs]) : [],
        ]);
        rows = b.length ? [...a, ...b] : a;
      }
    } else if (s.narrow?.kind === 'key') {
      const k = s.key!(outer);
      if (isBlank(k)) rows = [];
      else {
        const v = text(k);
        rows = UUID_RE.test(v) ? await this.source.byIds(q.formId, [v]) : await this.source.byRefs(q.formId, [v]);
      }
    } else rows = await this.source.all(q.formId);

    if (s.subs.length) {
      const res = await Promise.all(s.subs.map(x => this.runSelect(x, outer)));
      s.subs.forEach((x, i) => c.subs.set(x.q, res[i]));
    }

    let matched = rows;
    if (s.where) {
      matched = [];
      for (const r of rows) { c.row = r; if (truthy(s.where(c))) matched.push(r); }
    }

    if (s.agg || s.group.length) {
      const groups = new Map<string, CalcRecord[]>();
      if (!s.group.length) groups.set('', matched);
      else for (const r of matched) {
        c.row = r;
        const k = s.group.map(g => text(g(c))).join('\u0000');
        const g = groups.get(k);
        if (g) g.push(r); else groups.set(k, [r]);
      }
      let out: Array<{ v: any[]; o: any[] }> = [];
      for (const g of groups.values()) {
        c.group = g;
        c.row = g[0] || { submission_data: {} };
        if (s.having && !truthy(s.having(c))) continue;
        out.push({ v: s.cols.map(f => f(c)), o: s.order.map(o => o.f(c)) });
      }
      if (s.order.length) out.sort((a, b) => { for (let i = 0; i < s.order.length; i++) { const d = compare(a.o[i], b.o[i]); if (d) return s.order[i].desc ? -d : d; } return 0; });
      out = out.slice(q.offset, q.offset + q.limit);
      return out.map(x => x.v);
    }

    if (s.order.length) {
      const keyed = matched.map(r => { c.row = r; return { r, o: s.order.map(o => o.f(c)) }; });
      keyed.sort((a, b) => { for (let i = 0; i < s.order.length; i++) { const d = compare(a.o[i], b.o[i]); if (d) return s.order[i].desc ? -d : d; } return 0; });
      matched = keyed.map(k => k.r);
    }
    const result: any[][] = [];
    const seen = q.distinct ? new Set<string>() : null;
    let skipped = 0;
    for (const r of matched) {
      c.row = r;
      const v = s.cols.map(f => f(c));
      if (seen) { const k = JSON.stringify(v); if (seen.has(k)) continue; seen.add(k); }
      if (skipped < q.offset) { skipped++; continue; }
      result.push(v);
      if (result.length >= q.limit) break;
    }
    return result;
  }

  /** Calculate the raw value for one record. */
  async evaluate(sql: string, rec: CalcRecord): Promise<any> {
    const p = await this.prepare(sql);
    const c = this.ctx(rec, p.info.calc.formId, p.fields);
    if (p.subs.length) {
      const res = await Promise.all(p.subs.map(s => this.runSelect(s, c)));
      p.subs.forEach((s, i) => c.subs.set(s.q, res[i]));
    }
    return p.value(c);
  }

  /** Synchronous evaluation for calculations that read only the current record. */
  evaluateLocal(sql: string, rec: CalcRecord, compiled: Compiled): any {
    return compiled.value(this.ctx(rec, compiled.info.calc.formId, compiled.fields));
  }

  async select(sql: string, current: CalcRecord, formId: string): Promise<{ columns: string[]; rows: any[][] }> {
    const q = parseSelect(sql);
    await Promise.all([this.loadForm(formId), this.loadForm(q.formId)]);
    const s = compileSelect(q, this.options);
    const fields = await this.source.fields(formId);
    const rows = await this.runSelect(s, this.ctx(current, formId, fields));
    return { columns: q.columns.map(c => c.alias || (c.e.k === 'field' ? this.options.get(c.e.id)?.label || c.e.id : 'value')), rows: rows.map(r => r.map(plain)) };
  }
}

export type { Compiled as CompiledCalculation };

/**
 * When a calculation only compares one date field with today, return the dates of that field
 * whose result can change between two days. Other records keep their result.
 */
export function changingDateWindow(info: CalculationInfo, fromDay: string, toDay: string): { fieldId: string; from: string; to: string } | null {
  if (!info.local || info.inputs.length !== 1) return null;
  const e = info.calc.value;
  if (e.k !== 'case' || e.base) return null;
  const fieldId = info.inputs[0];
  const isToday = (x: Expr) => (x.k === 'call' && ['TODAY', 'CURDATE', 'CURRENT_DATE'].includes(x.name)) || (x.k === 'var' && x.name === 'today');
  const isField = (x: Expr) => (x.k === 'field' || x.k === 'current') && x.id === fieldId;
  const offsets: number[] = [];
  const visit = (c: Expr): boolean => {
    if (c.k === 'isnull') return isField(c.e);
    if (c.k === 'not') return visit(c.e);
    if (c.k !== 'bin') return false;
    if (c.op === 'AND' || c.op === 'OR') return visit(c.l) && visit(c.r);
    if ((isField(c.l) && isToday(c.r)) || (isToday(c.l) && isField(c.r))) { offsets.push(0); return true; }
    const d = c.l, n = c.r;
    if (d.k === 'call' && d.name === 'DATEDIFF' && n.k === 'lit' && typeof n.v === 'number') {
      if (isField(d.args[0]) && isToday(d.args[1])) { offsets.push(n.v); return true; }
      if (isToday(d.args[0]) && isField(d.args[1])) { offsets.push(-n.v); return true; }
    }
    return false;
  };
  for (const b of e.branches) if (!visit(b.when) || (b.then.k !== 'lit' && b.then.k !== 'option')) return null;
  if (e.otherwise.k !== 'lit' && e.otherwise.k !== 'option') return null;
  if (!offsets.length) return null;
  return {
    fieldId,
    from: addDays(fromDay, Math.min(...offsets) - 1),
    to: addDays(toDay, Math.max(...offsets) + 1),
  };
}
