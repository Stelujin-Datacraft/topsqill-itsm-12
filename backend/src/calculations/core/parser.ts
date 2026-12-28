// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */

export type Expr =
  | { k: 'lit'; v: any }
  | { k: 'field'; id: string }
  | { k: 'current'; id: string }
  | { k: 'linked'; id: string }
  | { k: 'option'; field: string; option: string }
  | { k: 'identity'; kind: 'user' | 'group'; id: string }
  | { k: 'var'; name: string }
  | { k: 'star' }
  | { k: 'bin'; op: string; l: Expr; r: Expr }
  | { k: 'not'; e: Expr }
  | { k: 'neg'; e: Expr }
  | { k: 'isnull'; e: Expr; negated: boolean }
  | { k: 'in'; e: Expr; list: Expr[]; sub?: Select; negated: boolean }
  | { k: 'like'; e: Expr; p: Expr; negated: boolean; ci: boolean }
  | { k: 'case'; base: Expr | null; branches: Array<{ when: Expr; then: Expr }>; otherwise: Expr }
  | { k: 'call'; name: string; args: Expr[]; distinct: boolean }
  | { k: 'sub'; q: Select }
  | { k: 'exists'; q: Select };

export interface Select {
  formId: string;
  columns: Array<{ e: Expr; alias?: string }>;
  where: Expr | null;
  groupBy: Expr[];
  having: Expr | null;
  orderBy: Array<{ e: Expr; desc: boolean }>;
  limit: number;
  offset: number;
  distinct: boolean;
}

export interface Calculation {
  formId: string;
  fieldId: string;
  value: Expr;
}

export class UnsupportedQuery extends Error {}

type Token = { t: 'str' | 'id' | 'word' | 'num' | 'op' | 'var'; v: any };

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tokenize(sql: string): Token[] {
  if (sql.length > 50000) throw new UnsupportedQuery('Query is too long');
  const out: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c <= ' ') { i++; continue; }
    if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      i = end < 0 ? sql.length : end + 1;
      continue;
    }
    if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end < 0) throw new UnsupportedQuery('Unclosed comment');
      i = end + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '“' || c === '‘') {
      const close = c === '“' ? '”' : c === '‘' ? '’' : c;
      let v = '';
      i++;
      let closed = false;
      while (i < sql.length) {
        const d = sql[i];
        if (d === '\\' && (sql[i + 1] === close || sql[i + 1] === '\\')) { v += sql[i + 1]; i += 2; continue; }
        if (d === close) {
          if (sql[i + 1] === close) { v += close; i += 2; continue; }
          i++; closed = true; break;
        }
        v += d; i++;
      }
      if (!closed) throw new UnsupportedQuery('Unclosed quote');
      out.push({ t: c === "'" || c === '‘' ? 'str' : 'id', v });
      continue;
    }
    const code = sql.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      let j = i + 1;
      while (j < sql.length && /[0-9.]/.test(sql[j])) j++;
      out.push({ t: 'num', v: Number(sql.slice(i, j)) });
      i = j;
      continue;
    }
    if (c === '@') {
      let j = i + 1;
      while (j < sql.length && /\w/.test(sql[j])) j++;
      out.push({ t: 'var', v: sql.slice(i + 1, j).toLowerCase() });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < sql.length && /\w/.test(sql[j])) j++;
      out.push({ t: 'word', v: sql.slice(i, j) });
      i = j;
      continue;
    }
    const two = sql.slice(i, i + 2);
    if (two === '<>' || two === '!=' || two === '<=' || two === '>=' || two === '||') {
      out.push({ t: 'op', v: two === '<>' ? '!=' : two });
      i += 2;
      continue;
    }
    if ('=<>+-*/%(),.;^'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new UnsupportedQuery(`Unsupported character "${c}"`);
  }
  while (out.length && out[out.length - 1].t === 'op' && out[out.length - 1].v === ';') out.pop();
  return out;
}

const VARIABLES = new Set(['current_user', 'current_user_email', 'today', 'now', 'form_id', 'submission_id',
  'yesterday', 'this_week_start', 'this_month_start', 'this_year_start']);
const CLAUSES = new Set(['WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET']);
const BARE_FUNCTIONS = new Set(['CURRENT_DATE', 'CURRENT_TIMESTAMP', 'CURRENT_TIME']);
const SYSTEM = new Set(['submission_id', 'submission_ref_id', 'submitted_by', 'submitted_at', 'id', 'approval_status']);

class Parser {
  i = 0;
  constructor(private tokens: Token[]) {}
  peek(o = 0): Token | undefined { return this.tokens[this.i + o]; }
  is(v: string, o = 0): boolean {
    const t = this.peek(o);
    return !!t && (t.t === 'op' ? t.v === v : t.t === 'word' && t.v.toUpperCase() === v);
  }
  take(v: string): boolean { if (this.is(v)) { this.i++; return true; } return false; }
  expect(v: string) { if (!this.take(v)) throw new UnsupportedQuery(`Expected ${v}${this.peek() ? ` near "${this.peek()!.v}"` : ''}`); }
  end() { if (this.peek()) throw new UnsupportedQuery(`Unexpected "${this.peek()!.v}"`); }
  name(): string {
    const t = this.tokens[this.i++];
    if (!t || (t.t !== 'id' && t.t !== 'str' && t.t !== 'word')) throw new UnsupportedQuery('Expected a name');
    return String(t.v);
  }
  uuid(): string {
    const n = this.name();
    if (!UUID_RE.test(n)) throw new UnsupportedQuery(`"${n}" is not a known form or field`);
    return n;
  }
  list<T>(f: () => T): T[] { const r = [f()]; while (this.take(',')) r.push(f()); return r; }

  select(): Select {
    this.expect('SELECT');
    const distinct = this.take('DISTINCT');
    const columns = this.list(() => {
      const e = this.expr();
      let alias: string | undefined;
      if (this.take('AS')) alias = this.name();
      else if (this.peek()?.t === 'word' && !this.is('FROM')) alias = this.name();
      return { e, alias };
    });
    this.expect('FROM');
    const formId = this.uuid();
    if (this.take('AS')) this.name();
    else if (this.peek()?.t === 'word' && !CLAUSES.has(String(this.peek()!.v).toUpperCase())
      && !['JOIN', 'LEFT', 'INNER', 'RIGHT'].includes(String(this.peek()!.v).toUpperCase())) this.name();
    const where = this.take('WHERE') ? this.expr() : null;
    let groupBy: Expr[] = [];
    if (this.take('GROUP')) { this.expect('BY'); groupBy = this.list(() => this.expr()); }
    const having = this.take('HAVING') ? this.expr() : null;
    let orderBy: Select['orderBy'] = [];
    if (this.take('ORDER')) {
      this.expect('BY');
      orderBy = this.list(() => {
        const e = this.expr();
        const desc = this.take('DESC');
        if (!desc) this.take('ASC');
        return { e, desc };
      });
    }
    const count = () => {
      const t = this.tokens[this.i++];
      if (!t || t.t !== 'num') throw new UnsupportedQuery('LIMIT and OFFSET need a number');
      return t.v as number;
    };
    const limit = this.take('LIMIT') ? count() : Infinity;
    const offset = this.take('OFFSET') ? count() : 0;
    return { formId, columns, where, groupBy, having, orderBy, limit, offset, distinct };
  }

  expr(): Expr { return this.or(); }
  or(): Expr { let l = this.and(); while (this.take('OR')) l = { k: 'bin', op: 'OR', l, r: this.and() }; return l; }
  and(): Expr { let l = this.not(); while (this.take('AND')) l = { k: 'bin', op: 'AND', l, r: this.not() }; return l; }
  not(): Expr { return this.take('NOT') ? { k: 'not', e: this.not() } : this.cmp(); }
  cmp(): Expr {
    const l = this.add();
    const t = this.peek();
    if (t?.t === 'op' && ['=', '!=', '<', '>', '<=', '>='].includes(t.v)) {
      this.i++;
      return { k: 'bin', op: t.v, l, r: this.add() };
    }
    if (this.take('IS')) {
      const negated = this.take('NOT');
      if (this.take('NULL')) return { k: 'isnull', e: l, negated };
      if (this.take('TRUE')) return { k: 'bin', op: negated ? '!=' : '=', l, r: { k: 'lit', v: true } };
      if (this.take('FALSE')) return { k: 'bin', op: negated ? '!=' : '=', l, r: { k: 'lit', v: false } };
      throw new UnsupportedQuery('Expected NULL after IS');
    }
    const save = this.i;
    const negated = this.take('NOT');
    if (this.is('LIKE') || this.is('ILIKE')) {
      const ci = this.take('ILIKE');
      if (!ci) this.i++;
      return { k: 'like', e: l, p: this.add(), negated, ci };
    }
    if (this.take('IN')) {
      this.expect('(');
      if (this.is('SELECT')) {
        const sub = this.select();
        this.expect(')');
        return { k: 'in', e: l, list: [], sub, negated };
      }
      const list = this.list(() => this.expr());
      this.expect(')');
      return { k: 'in', e: l, list, negated };
    }
    if (this.take('BETWEEN')) {
      const lo = this.add();
      this.expect('AND');
      const hi = this.add();
      const e: Expr = { k: 'bin', op: 'AND', l: { k: 'bin', op: '>=', l, r: lo }, r: { k: 'bin', op: '<=', l, r: hi } };
      return negated ? { k: 'not', e } : e;
    }
    this.i = save;
    return l;
  }
  add(): Expr {
    let l = this.mul();
    while (this.is('+') || this.is('-') || this.is('||')) { const op = this.tokens[this.i++].v; l = { k: 'bin', op, l, r: this.mul() }; }
    return l;
  }
  mul(): Expr {
    let l = this.unary();
    while (this.is('*') || this.is('/') || this.is('%') || this.is('^')) { const op = this.tokens[this.i++].v; l = { k: 'bin', op, l, r: this.unary() }; }
    return l;
  }
  unary(): Expr {
    if (this.take('-')) { const e = this.unary(); return e.k === 'lit' && typeof e.v === 'number' ? { k: 'lit', v: -e.v } : { k: 'neg', e }; }
    if (this.take('+')) return this.unary();
    return this.primary();
  }
  primary(): Expr {
    const t = this.tokens[this.i++];
    if (!t) throw new UnsupportedQuery('Expression is incomplete');
    switch (t.t) {
      case 'num': case 'str': return { k: 'lit', v: t.v };
      case 'var':
        if (!VARIABLES.has(t.v)) throw new UnsupportedQuery(`Unknown variable @${t.v}`);
        return { k: 'var', name: t.v };
      case 'id':
        if (UUID_RE.test(t.v)) return { k: 'field', id: t.v };
        if (SYSTEM.has(t.v)) return { k: 'field', id: t.v };
        return { k: 'lit', v: t.v };
      case 'op':
        if (t.v === '*') return { k: 'star' };
        if (t.v === '(') {
          if (this.is('SELECT')) { const q = this.select(); this.expect(')'); return { k: 'sub', q }; }
          const e = this.expr();
          this.expect(')');
          return e;
        }
        throw new UnsupportedQuery(`Unexpected "${t.v}"`);
    }
    const up = String(t.v).toUpperCase();
    if (up === 'NULL') return { k: 'lit', v: null };
    if (up === 'TRUE') return { k: 'lit', v: true };
    if (up === 'FALSE') return { k: 'lit', v: false };
    if (up === 'CASE') {
      const base = this.is('WHEN') ? null : this.expr();
      const branches: Array<{ when: Expr; then: Expr }> = [];
      while (this.take('WHEN')) { const when = this.expr(); this.expect('THEN'); branches.push({ when, then: this.expr() }); }
      if (!branches.length) throw new UnsupportedQuery('CASE needs a WHEN');
      const otherwise: Expr = this.take('ELSE') ? this.expr() : { k: 'lit', v: null };
      this.expect('END');
      return { k: 'case', base, branches, otherwise };
    }
    if (up === 'EXISTS') {
      this.expect('(');
      const q = this.select();
      this.expect(')');
      return { k: 'exists', q };
    }
    if (BARE_FUNCTIONS.has(up) && !this.is('(')) return { k: 'call', name: up, args: [], distinct: false };
    if (this.take('(')) {
      if (up === 'FIELD' || up === 'VALUE_OF' || up === 'CURRENT' || up === 'LINKED') {
        const id = this.name();
        this.expect(')');
        if (!UUID_RE.test(id) && !SYSTEM.has(id)) throw new UnsupportedQuery(`Unknown field "${id}"`);
        return { k: up === 'CURRENT' ? 'current' : up === 'LINKED' ? 'linked' : 'field', id };
      }
      if (up === 'OPTION') {
        const field = this.uuid(); this.expect(','); const option = this.name(); this.expect(')');
        return { k: 'option', field, option };
      }
      if (up === 'USER' || up === 'GROUP') {
        const id = this.name(); this.expect(')');
        return { k: 'identity', kind: up === 'USER' ? 'user' : 'group', id };
      }
      if (up === 'DATE_ADD' || up === 'DATE_SUB') {
        const date = this.expr(); this.expect(',');
        if (this.take('INTERVAL')) {
          const n = this.expr(); const unit = this.name(); this.expect(')');
          return { k: 'call', name: up, args: [date, n, { k: 'lit', v: unit }], distinct: false };
        }
        const n = this.expr(); this.expect(',');
        const unit = this.peek()?.t === 'word' ? { k: 'lit', v: this.name() } as Expr : this.expr();
        this.expect(')');
        return { k: 'call', name: up, args: [date, n, unit], distinct: false };
      }
      const args: Expr[] = [];
      let distinct = false;
      if (!this.take(')')) {
        distinct = this.take('DISTINCT');
        args.push(...this.list(() => this.expr()));
        this.expect(')');
      }
      return { k: 'call', name: up, args, distinct };
    }
    const low = String(t.v).toLowerCase();
    if (SYSTEM.has(low)) return { k: 'field', id: low };
    if (this.peek()?.t === 'op' && this.peek()!.v === '.') throw new UnsupportedQuery('Joined queries are evaluated by the query builder');
    throw new UnsupportedQuery(`Unknown name "${t.v}"`);
  }
}

export function parseCalculation(sql: string): Calculation {
  const p = new Parser(tokenize(sql));
  p.expect('UPDATE');
  p.expect('FORM');
  const formId = p.uuid();
  p.expect('SET');
  if (!p.take('FIELD')) p.expect('VALUE_OF');
  p.expect('(');
  const fieldId = p.uuid();
  p.expect(')');
  p.expect('=');
  const value = p.expr();
  p.expect('WHERE');
  const where = p.expr();
  p.end();
  if (where.k !== 'bin' || where.op !== '=' || where.l.k !== 'field' || !['submission_id', 'submission_ref_id', 'id'].includes(where.l.id)) {
    throw new UnsupportedQuery('Calculation must target the current record');
  }
  return { formId, fieldId, value };
}

export function parseSelect(sql: string): Select {
  const p = new Parser(tokenize(sql));
  const q = p.select();
  p.end();
  return q;
}

/** Visit every expression, including those inside subqueries. */
export function walk(e: Expr | null | undefined, visit: (e: Expr, depth: number) => void, depth = 0): void {
  if (!e) return;
  visit(e, depth);
  switch (e.k) {
    case 'bin': walk(e.l, visit, depth); walk(e.r, visit, depth); break;
    case 'not': case 'neg': case 'isnull': walk(e.e, visit, depth); break;
    case 'in': walk(e.e, visit, depth); e.list.forEach(x => walk(x, visit, depth)); if (e.sub) walkSelect(e.sub, visit, depth + 1); break;
    case 'like': walk(e.e, visit, depth); walk(e.p, visit, depth); break;
    case 'case':
      walk(e.base, visit, depth);
      e.branches.forEach(b => { walk(b.when, visit, depth); walk(b.then, visit, depth); });
      walk(e.otherwise, visit, depth);
      break;
    case 'call': e.args.forEach(x => walk(x, visit, depth)); break;
    case 'sub': case 'exists': walkSelect(e.q, visit, depth + 1); break;
  }
}

export function walkSelect(q: Select, visit: (e: Expr, depth: number) => void, depth = 0): void {
  q.columns.forEach(c => walk(c.e, visit, depth));
  walk(q.where, visit, depth);
  q.groupBy.forEach(x => walk(x, visit, depth));
  walk(q.having, visit, depth);
  q.orderBy.forEach(o => walk(o.e, visit, depth));
}
