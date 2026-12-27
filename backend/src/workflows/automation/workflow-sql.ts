type Token = { type: 'string' | 'quoted' | 'word' | 'number' | 'op' | 'param' | 'template'; value: any };
type Expr = any;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tokenize(sql: string): Token[] {
  if (sql.length > 20000) throw new Error('SQL query is too long');
  const tokens: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (/\s/.test(c)) { i++; continue; }
    if (sql.startsWith('--', i)) {
      const end = sql.indexOf('\n', i);
      i = end < 0 ? sql.length : end + 1;
      continue;
    }
    if (sql.startsWith('/*', i)) {
      const end = sql.indexOf('*/', i + 2);
      if (end < 0) throw new Error('Unclosed SQL comment');
      i = end + 2;
      continue;
    }
    if (sql.startsWith('{{', i)) {
      const end = sql.indexOf('}}', i + 2);
      if (end < 0) throw new Error('Unclosed SQL parameter');
      tokens.push({ type: 'param', value: sql.slice(i + 2, end).trim() });
      i = end + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      let value = '';
      let closed = false;
      i++;
      while (i < sql.length) {
        if (sql[i] === c) {
          if (sql[i + 1] === c) { value += c; i += 2; continue; }
          i++; closed = true; break;
        }
        value += sql[i++];
      }
      if (!closed) throw new Error('Unclosed quote in SQL query');
      if (c === "'") {
        const whole = /^\{\{\s*([^{}]+?)\s*\}\}$/.exec(value);
        if (whole) tokens.push({ type: 'param', value: whole[1].trim() });
        else if (value.includes('{{')) tokens.push({ type: 'template', value });
        else tokens.push({ type: 'string', value });
      } else tokens.push({ type: 'quoted', value });
      continue;
    }
    const rest = sql.slice(i);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(rest);
    if (uuid) { tokens.push({ type: 'word', value: uuid[0] }); i += uuid[0].length; continue; }
    const num = /^\d+(?:\.\d+)?/.exec(rest);
    if (num) { tokens.push({ type: 'number', value: Number(num[0]) }); i += num[0].length; continue; }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (word) { tokens.push({ type: 'word', value: word[0] }); i += word[0].length; continue; }
    const op = /^(<>|!=|<=|>=|\|\||[=<>+\-*/(),.;%])/.exec(rest);
    if (op) { tokens.push({ type: 'op', value: op[0] }); i += op[0].length; continue; }
    throw new Error(`Unexpected character in SQL query: ${c}`);
  }
  if (tokens.length && tokens[tokens.length - 1].type === 'op' && tokens[tokens.length - 1].value === ';') tokens.pop();
  if (tokens.some(t => t.type === 'op' && t.value === ';')) throw new Error('Use one SQL statement per action');
  return tokens;
}

class Parser {
  i = 0;
  constructor(public tokens: Token[]) {}
  peek(offset = 0): Token | undefined { return this.tokens[this.i + offset]; }
  is(value: string, offset = 0): boolean {
    const t = this.peek(offset);
    return !!t && (t.type === 'word' || t.type === 'op') && String(t.value).toUpperCase() === value;
  }
  take(value: string): boolean {
    if (!this.is(value)) return false;
    this.i++;
    return true;
  }
  expect(value: string) {
    if (!this.take(value)) throw new Error(`Expected ${value} in SQL query${this.peek() ? ` near "${this.peek().value}"` : ''}`);
  }
  end() {
    if (this.peek()) throw new Error(`Unsupported or unexpected SQL near "${this.peek().value}"`);
  }
  name(): string {
    const t = this.tokens[this.i++];
    if (!t || !['word', 'quoted', 'string'].includes(t.type)) throw new Error('Expected a form or field name in SQL query');
    return String(t.value);
  }
  list(parse: () => Expr): Expr[] {
    const out = [parse()];
    while (this.take(',')) out.push(parse());
    return out;
  }
  expr(): Expr { return this.or(); }
  or(): Expr {
    let left = this.and();
    while (this.take('OR')) left = { kind: 'or', left, right: this.and() };
    return left;
  }
  and(): Expr {
    let left = this.not();
    while (this.take('AND')) left = { kind: 'and', left, right: this.not() };
    return left;
  }
  not(): Expr {
    if (this.take('NOT')) return { kind: 'not', value: this.not() };
    return this.comparison();
  }
  comparison(): Expr {
    let left = this.add();
    for (const op of ['=', '!=', '<>', '<=', '>=', '<', '>']) {
      if (this.take(op)) return { kind: 'binary', op, left, right: this.add() };
    }
    if (this.take('IS')) {
      const negated = this.take('NOT');
      if (this.take('NULL')) return { kind: 'null', value: left, negated };
      throw new Error('Expected NULL after IS');
    }
    const save = this.i;
    const negated = this.take('NOT');
    let result: Expr;
    if (this.take('LIKE')) result = { kind: 'like', left, right: this.add() };
    else if (this.take('ILIKE')) result = { kind: 'like', left, right: this.add() };
    else if (this.take('IN')) {
      this.expect('(');
      const values = this.list(() => this.expr());
      this.expect(')');
      result = { kind: 'in', left, values };
    } else if (this.take('BETWEEN')) {
      const low = this.add();
      this.expect('AND');
      const high = this.add();
      result = { kind: 'and', left: { kind: 'binary', op: '>=', left, right: low }, right: { kind: 'binary', op: '<=', left, right: high } };
    }
    if (result) return negated ? { kind: 'not', value: result } : result;
    this.i = save;
    return left;
  }
  add(): Expr {
    let left = this.mul();
    while (this.is('+') || this.is('-') || this.is('||')) {
      const op = this.tokens[this.i++].value;
      left = { kind: 'binary', op, left, right: this.mul() };
    }
    return left;
  }
  mul(): Expr {
    let left = this.unary();
    while (this.is('*') || this.is('/') || this.is('%')) {
      const op = this.tokens[this.i++].value;
      left = { kind: 'binary', op, left, right: this.unary() };
    }
    return left;
  }
  unary(): Expr {
    if (this.take('-')) return { kind: 'binary', op: '-', left: { kind: 'literal', value: 0 }, right: this.unary() };
    return this.primary();
  }
  primary(): Expr {
    const t = this.tokens[this.i++];
    if (!t) throw new Error('SQL expression is incomplete');
    if (t.type === 'number' || t.type === 'string') return { kind: 'literal', value: t.value };
    if (t.type === 'param') return { kind: 'param', name: t.value };
    if (t.type === 'template') return { kind: 'template', value: t.value };
    if (t.type === 'op' && t.value === '(') {
      const e = this.expr();
      this.expect(')');
      return e;
    }
    if (t.type === 'op' && t.value === '*') return { kind: 'star' };
    if (t.type === 'word' || t.type === 'quoted') {
      const upper = String(t.value).toUpperCase();
      if (t.type === 'word') {
        if (upper === 'NULL') return { kind: 'literal', value: null };
        if (upper === 'TRUE') return { kind: 'literal', value: true };
        if (upper === 'FALSE') return { kind: 'literal', value: false };
        if (upper === 'CASE') {
          const base = this.is('WHEN') ? null : this.expr();
          const branches: any[] = [];
          while (this.take('WHEN')) {
            const when = this.expr();
            this.expect('THEN');
            branches.push({ when, then: this.expr() });
          }
          const otherwise = this.take('ELSE') ? this.expr() : { kind: 'literal', value: null };
          this.expect('END');
          return { kind: 'case', base, branches, otherwise };
        }
        if (this.take('(')) {
          const args: Expr[] = [];
          let distinct = false;
          if (!this.take(')')) {
            distinct = this.take('DISTINCT');
            args.push(...this.list(() => this.expr()));
            this.expect(')');
          }
          if (upper === 'FIELD' || upper === 'VALUE_OF') {
            if (args.length !== 1 || args[0].kind !== 'literal') throw new Error(`${upper} requires a field name or ID`);
            return { kind: 'column', name: String(args[0].value) };
          }
          return { kind: 'call', name: upper, args, distinct };
        }
      }
      if (this.is('.') && this.peek(1)) {
        this.i++;
        if (this.take('*')) return { kind: 'star' };
        return { kind: 'column', name: this.name() };
      }
      return { kind: 'column', name: String(t.value) };
    }
    throw new Error(`Unexpected SQL token "${t.value}"`);
  }
}

const AGGREGATES = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX']);
const FUNCTIONS = new Set([...AGGREGATES, 'UPPER', 'LOWER', 'TRIM', 'LENGTH', 'CONCAT', 'COALESCE', 'IFNULL', 'ROUND', 'ABS', 'FLOOR', 'CEIL', 'NOW', 'CURRENT_TIMESTAMP', 'REPLACE']);

function text(v: any): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}
function numeric(v: any): number {
  if (v === null || v === undefined || v === '') return NaN;
  return Number(v);
}
function equal(a: any, b: any): boolean {
  if (a == null || b == null) return false;
  if (typeof a === 'number' || typeof b === 'number') {
    const x = numeric(a), y = numeric(b);
    if (Number.isFinite(x) && Number.isFinite(y)) return x === y;
  }
  return text(a) === text(b);
}
function compare(a: any, b: any): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  const x = numeric(a), y = numeric(b);
  if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
  return text(a).localeCompare(text(b));
}

export async function fetchAllRows(query: () => any, max = 20000): Promise<any[]> {
  const rows: any[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await query().range(offset, offset + size - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (rows.length > max) throw new Error(`This operation supports at most ${max} records`);
    if (!data || data.length < size) break;
  }
  return rows;
}

interface SqlContext {
  db: any;
  workflow: any;
  record?: any;
  submitterId?: string;
}

export async function executeWorkflowSql(sql: string, ctx: SqlContext): Promise<any> {
  const p = new Parser(tokenize(sql || ''));
  let operation: 'select' | 'update' | 'insert';
  let formName = '';
  let selections: { expr: Expr; alias?: string }[] = [];
  let assignments: { field: string; expr: Expr }[] = [];
  let insertColumns: string[] = [];
  let insertRows: Expr[][] = [];
  let where: Expr = null;
  let groupBy: Expr[] = [];
  let having: Expr = null;
  let orderBy: { expr: Expr; desc: boolean }[] = [];
  let limit = Infinity;
  let offset = 0;
  let distinct = false;

  if (p.take('SELECT')) {
    operation = 'select';
    distinct = p.take('DISTINCT');
    selections = p.list(() => {
      const expr = p.expr();
      let alias: string | undefined;
      if (p.take('AS')) alias = p.name();
      return { expr, alias };
    });
    p.expect('FROM');
    formName = p.name();
    if (p.take('AS')) p.name();
    else if (p.peek()?.type === 'word' && !['WHERE', 'GROUP', 'ORDER', 'LIMIT', 'OFFSET', 'HAVING'].includes(String(p.peek().value).toUpperCase())) p.name();
    if (p.take('WHERE')) where = p.expr();
    if (p.take('GROUP')) { p.expect('BY'); groupBy = p.list(() => p.expr()); }
    if (p.take('HAVING')) having = p.expr();
    if (p.take('ORDER')) {
      p.expect('BY');
      orderBy = p.list(() => {
        const expr = p.expr();
        const desc = p.take('DESC');
        if (!desc) p.take('ASC');
        return { expr, desc };
      });
    }
    const readCount = () => {
      const t = p.tokens[p.i++];
      if (!t || t.type !== 'number' || !Number.isInteger(t.value) || t.value < 0) throw new Error('LIMIT and OFFSET require a non-negative integer');
      return t.value as number;
    };
    if (p.take('LIMIT')) limit = readCount();
    if (p.take('OFFSET')) offset = readCount();
  } else if (p.take('UPDATE')) {
    operation = 'update';
    p.take('FORM');
    formName = p.name();
    p.expect('SET');
    assignments = p.list(() => {
      let field: string;
      if (p.take('FIELD') || p.take('VALUE_OF')) {
        p.expect('('); field = p.name(); p.expect(')');
      } else field = p.name();
      p.expect('=');
      return { field, expr: p.expr() };
    });
    p.expect('WHERE');
    where = p.expr();
  } else if (p.take('INSERT')) {
    operation = 'insert';
    p.take('INTO');
    p.take('FORM');
    formName = p.name();
    p.expect('(');
    insertColumns = p.list(() => {
      if (p.take('FIELD')) { p.expect('('); const f = p.name(); p.expect(')'); return f; }
      return p.name();
    });
    p.expect(')');
    p.expect('VALUES');
    insertRows = p.list(() => {
      p.expect('(');
      const values = p.list(() => p.expr());
      p.expect(')');
      if (values.length !== insertColumns.length) throw new Error('INSERT values must match the number of columns');
      return values;
    });
  } else {
    throw new Error('Supported SQL statements are SELECT, INSERT INTO, and UPDATE FORM');
  }
  p.end();

  const forms = await fetchAllRows(() => ctx.db.from('forms').select('id, name, project_id').eq('project_id', ctx.workflow.project_id).order('id'));
  const matches = UUID.test(formName)
    ? forms.filter(f => f.id.toLowerCase() === formName.toLowerCase())
    : forms.filter(f => String(f.name).toLowerCase() === formName.toLowerCase());
  if (matches.length !== 1) {
    throw new Error(matches.length ? `More than one form is named "${formName}"; use its ID` : `Form "${formName}" was not found in this project`);
  }
  const form = matches[0];
  const fields = await fetchAllRows(() => ctx.db.from('form_fields').select('id, label, field_type').eq('form_id', form.id).order('field_order').order('id'));

  const system: Record<string, (r: any) => any> = {
    id: r => r.id,
    submission_id: r => r.id,
    submission_ref_id: r => r.submission_ref_id,
    form_id: r => r.form_id,
    submitted_by: r => r.submitted_by,
    submitted_at: r => r.submitted_at,
    approval_status: r => r.approval_status,
  };
  const resolveField = (name: string) => fields.find(f => f.id === name) || fields.find(f => String(f.label).toLowerCase() === name.toLowerCase());

  const parameter = (name: string): any => {
    const r = ctx.record;
    if (name === 'submission_id' || name === 'record_id') return r?.id ?? null;
    if (name === 'submission_ref_id') return r?.submission_ref_id ?? null;
    if (name === 'form_id') return r?.form_id ?? null;
    if (name === 'project_id') return ctx.workflow.project_id;
    if (name === 'workflow_id') return ctx.workflow.id;
    if (name.startsWith('field:')) {
      const key = name.slice(6).trim();
      if (!r) return null;
      return r.submission_data?.[key] ?? null;
    }
    throw new Error(`Unknown SQL parameter: ${name}`);
  };

  const validate = (e: Expr, aliases: string[] = []): void => {
    if (!e || typeof e !== 'object') return;
    if (Array.isArray(e)) { e.forEach(x => validate(x, aliases)); return; }
    if (e.kind === 'column') {
      if (!resolveField(e.name) && !Object.prototype.hasOwnProperty.call(system, e.name) && !aliases.includes(e.name)) {
        throw new Error(`Unknown field "${e.name}" in form "${form.name}"`);
      }
    }
    if (e.kind === 'call' && !FUNCTIONS.has(e.name)) throw new Error(`Unsupported SQL function: ${e.name}`);
    if (e.kind === 'param') parameter(e.name);
    for (const [k, v] of Object.entries(e)) {
      if (k !== 'value' || e.kind === 'not' || e.kind === 'null') {
        if (v && typeof v === 'object') validate(v, aliases);
      }
    }
  };

  const hasAggregate = (e: any): boolean => {
    if (!e || typeof e !== 'object') return false;
    if (Array.isArray(e)) return e.some(hasAggregate);
    if (e.kind === 'call' && AGGREGATES.has(e.name)) return true;
    return Object.values(e).some(v => v && typeof v === 'object' && hasAggregate(v));
  };

  const evaluate = (e: Expr, row: any, group: any[] = [row], aliases?: Record<string, any>): any => {
    if (!e) return null;
    const ev = (x: Expr, r = row) => evaluate(x, r, group, aliases);
    switch (e.kind) {
      case 'literal': return e.value;
      case 'param': return parameter(e.name);
      case 'template': return e.value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_: string, name: string) => text(parameter(name.trim())));
      case 'star': return 1;
      case 'column': {
        if (aliases && Object.prototype.hasOwnProperty.call(aliases, e.name)) return aliases[e.name];
        const f = resolveField(e.name);
        if (f) return row?.submission_data?.[f.id] ?? null;
        if (Object.prototype.hasOwnProperty.call(system, e.name)) return row ? system[e.name](row) ?? null : null;
        throw new Error(`Unknown field "${e.name}"`);
      }
      case 'and': return Boolean(ev(e.left)) && Boolean(ev(e.right));
      case 'or': return Boolean(ev(e.left)) || Boolean(ev(e.right));
      case 'not': return !ev(e.value);
      case 'null': {
        const v = ev(e.value);
        const empty = v === null || v === undefined;
        return e.negated ? !empty : empty;
      }
      case 'like': {
        const v = ev(e.left), pattern = ev(e.right);
        if (v == null || pattern == null) return false;
        const escaped = text(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
        return new RegExp(`^${escaped}$`, 'is').test(text(v));
      }
      case 'in': {
        const v = ev(e.left);
        return e.values.some((x: Expr) => equal(v, ev(x)));
      }
      case 'case': {
        for (const b of e.branches) {
          const condition = e.base ? equal(ev(e.base), ev(b.when)) : Boolean(ev(b.when));
          if (condition) return ev(b.then);
        }
        return ev(e.otherwise);
      }
      case 'binary': {
        const a = ev(e.left), b = ev(e.right);
        if (e.op === '=') return equal(a, b);
        if (e.op === '!=' || e.op === '<>') return a != null && b != null && !equal(a, b);
        if (a == null || b == null) return null;
        if (e.op === '>') return compare(a, b) > 0;
        if (e.op === '<') return compare(a, b) < 0;
        if (e.op === '>=') return compare(a, b) >= 0;
        if (e.op === '<=') return compare(a, b) <= 0;
        if (e.op === '||') return text(a) + text(b);
        const x = numeric(a), y = numeric(b);
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Arithmetic requires numeric values');
        if ((e.op === '/' || e.op === '%') && y === 0) throw new Error('Division by zero');
        if (e.op === '+') return x + y;
        if (e.op === '-') return x - y;
        if (e.op === '*') return x * y;
        if (e.op === '/') return x / y;
        return x % y;
      }
      case 'call': {
        if (AGGREGATES.has(e.name)) {
          let values = group.map(r => e.args[0]?.kind === 'star' ? 1 : evaluate(e.args[0], r, [r])).filter(v => v != null);
          if (e.distinct) {
            const seen = new Set<string>();
            values = values.filter(v => { const k = JSON.stringify(v); if (seen.has(k)) return false; seen.add(k); return true; });
          }
          if (e.name === 'COUNT') return values.length;
          if (!values.length) return null;
          if (e.name === 'SUM' || e.name === 'AVG') {
            const nums = values.map(numeric).filter(Number.isFinite);
            const sum = nums.reduce((a, b) => a + b, 0);
            return e.name === 'SUM' ? sum : (nums.length ? sum / nums.length : null);
          }
          return values.reduce((a, b) => (e.name === 'MIN' ? compare(a, b) <= 0 : compare(a, b) >= 0) ? a : b);
        }
        const args = e.args.map((a: Expr) => ev(a));
        switch (e.name) {
          case 'UPPER': return args[0] == null ? null : text(args[0]).toUpperCase();
          case 'LOWER': return args[0] == null ? null : text(args[0]).toLowerCase();
          case 'TRIM': return args[0] == null ? null : text(args[0]).trim();
          case 'LENGTH': return args[0] == null ? null : text(args[0]).length;
          case 'CONCAT': return args.map(text).join('');
          case 'COALESCE': return args.find((v: any) => v != null) ?? null;
          case 'IFNULL': return args[0] ?? args[1] ?? null;
          case 'ROUND': { const f = Math.pow(10, Number(args[1] || 0)); return args[0] == null ? null : Math.round(Number(args[0]) * f) / f; }
          case 'ABS': return args[0] == null ? null : Math.abs(Number(args[0]));
          case 'FLOOR': return args[0] == null ? null : Math.floor(Number(args[0]));
          case 'CEIL': return args[0] == null ? null : Math.ceil(Number(args[0]));
          case 'NOW': case 'CURRENT_TIMESTAMP': return new Date().toISOString();
          case 'REPLACE': return args[0] == null ? null : text(args[0]).split(text(args[1])).join(text(args[2]));
          default: throw new Error(`Unsupported SQL function: ${e.name}`);
        }
      }
      default: throw new Error('Unsupported SQL expression');
    }
  };

  const writable = (name: string) => {
    const f = resolveField(name);
    if (!f) throw new Error(`Unknown writable field "${name}" in form "${form.name}"`);
    return f;
  };

  validate(where);
  selections.forEach(s => validate(s.expr));
  groupBy.forEach(g => validate(g));
  const aliasNames = selections.filter(s => s.alias).map(s => s.alias);
  validate(having, aliasNames);
  orderBy.forEach(o => validate(o.expr, aliasNames));
  assignments.forEach(a => { writable(a.field); validate(a.expr); });
  insertColumns.forEach(writable);
  insertRows.forEach(r => r.forEach(e => validate(e)));

  if (operation === 'insert') {
    if (insertRows.length > 500) throw new Error('INSERT supports at most 500 records');
    const payload = insertRows.map(values => {
      const data: Record<string, any> = {};
      insertColumns.forEach((c, i) => { data[writable(c).id] = evaluate(values[i], ctx.record); });
      return { form_id: form.id, submission_data: data, submitted_by: ctx.submitterId || ctx.workflow.created_by, approval_status: 'pending' };
    });
    const { data, error } = await ctx.db.from('form_submissions').insert(payload).select('id, submission_ref_id');
    if (error) throw new Error(error.message);
    return { operation, formId: form.id, affectedRows: data?.length || 0, createdRecordIds: (data || []).map((r: any) => r.id), columns: ['id', 'submission_ref_id'], rows: (data || []).map((r: any) => [r.id, r.submission_ref_id]), rowCount: data?.length || 0 };
  }

  const records = await fetchAllRows(() => ctx.db.from('form_submissions')
    .select('id, form_id, submission_data, submitted_by, submitted_at, approval_status, submission_ref_id')
    .eq('form_id', form.id).order('submitted_at').order('id'));
  const filtered = where ? records.filter(r => Boolean(evaluate(r ? where : where, r))) : records;

  if (operation === 'update') {
    if (filtered.length > 1000) throw new Error('UPDATE supports at most 1000 records per action');
    // Calculate every change before writing so expression errors do not cause partial updates.
    const changes = filtered.map(r => {
      const data = { ...(r.submission_data || {}) };
      for (const a of assignments) data[writable(a.field).id] = evaluate(a.expr, r);
      return { id: r.id, data };
    });
    for (const change of changes) {
      const { error } = await ctx.db.from('form_submissions').update({ submission_data: change.data }).eq('id', change.id).eq('form_id', form.id);
      if (error) throw new Error(error.message);
    }
    return { operation, formId: form.id, affectedRows: changes.length, rowCount: changes.length, columns: [], rows: [] };
  }

  const expanded: { expr: Expr; label: string }[] = [];
  for (const s of selections) {
    if (s.expr.kind === 'star') {
      expanded.push({ expr: { kind: 'column', name: 'submission_ref_id' }, label: 'submission_ref_id' });
      for (const f of fields) expanded.push({ expr: { kind: 'column', name: f.id }, label: f.label });
    } else {
      const e = s.expr;
      const label = s.alias || (e.kind === 'column' ? (resolveField(e.name)?.label || e.name)
        : e.kind === 'call' ? `${e.name}(${e.args.map((a: Expr) => a.kind === 'star' ? '*' : a.kind === 'column' ? (resolveField(a.name)?.label || a.name) : text(a.value)).join(', ')})`
        : `Column ${expanded.length + 1}`);
      expanded.push({ expr: e, label });
    }
  }

  let groups: any[][];
  if (groupBy.length) {
    const map = new Map<string, any[]>();
    for (const r of filtered) {
      const key = JSON.stringify(groupBy.map(g => evaluate(g, r)));
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    }
    groups = [...map.values()];
  } else if (selections.some(s => hasAggregate(s.expr))) {
    groups = [filtered];
  } else {
    groups = filtered.map(r => [r]);
  }

  let result = groups.map(group => {
    const row = group[0];
    const values = expanded.map(s => evaluate(s.expr, row, group));
    const aliases: Record<string, any> = Object.create(null);
    expanded.forEach((s, i) => { aliases[s.label] = values[i]; });
    return { group, row, values, aliases };
  });
  if (having) result = result.filter(r => Boolean(evaluate(having, r.row, r.group, r.aliases)));
  if (distinct) {
    const seen = new Set<string>();
    result = result.filter(r => { const k = JSON.stringify(r.values); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  if (orderBy.length) {
    result.sort((a, b) => {
      for (const o of orderBy) {
        const c = compare(evaluate(o.expr, a.row, a.group, a.aliases), evaluate(o.expr, b.row, b.group, b.aliases));
        if (c) return o.desc ? -c : c;
      }
      return 0;
    });
  }
  result = result.slice(offset, Number.isFinite(limit) ? offset + limit : undefined);
  return {
    operation,
    formId: form.id,
    columns: expanded.map(s => s.label),
    rows: result.slice(0, 200).map(r => r.values),
    rowCount: result.length,
    truncated: result.length > 200,
  };
}
