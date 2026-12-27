import {
  EXTRA_FILTER_OPERATORS, evaluateTypedFilter, filterNeedsNoValue, filterIsRange,
  filterSupportsSource, validateTypedFilter, FilterIdentity,
} from './typed-filters.ts';

export interface WorkflowFilterCondition {
  field: string;
  operator: string;
  value?: string;
  valueType?: 'static' | 'parent';
  parentField?: string;
  valueTo?: string;
  parentFieldTo?: string;
  fieldType?: string;
  timezone?: string;
}

export interface WorkflowFilter {
  conditions: WorkflowFilterCondition[];
  logic?: string;
}

export const FILTER_OPERATORS = [
  { value: 'equals', label: 'Equals' },
  { value: 'not_equals', label: 'Does not equal' },
  { value: 'contains', label: 'Contains' },
  { value: 'not_contains', label: 'Does not contain' },
  { value: 'starts_with', label: 'Starts with' },
  { value: 'greater_than', label: 'Greater than' },
  { value: 'greater_or_equal', label: 'Greater than or equal to' },
  { value: 'less_than', label: 'Less than' },
  { value: 'less_or_equal', label: 'Less than or equal to' },
  { value: 'in', label: 'Is one of' },
  { value: 'is_empty', label: 'Is empty' },
  { value: 'is_not_empty', label: 'Is not empty' },
];

const ALL_FILTER_OPERATORS = new Set([...FILTER_OPERATORS, ...EXTRA_FILTER_OPERATORS].map(o => o.value));

export function compileLogic(expression: string, count: number): (values: boolean[]) => boolean {
  const text = expression.trim();
  if (text.length > 1000) throw new Error('Logic expression is too long');
  const tokens: string[] = [];
  const re = /\s*(\d+|AND\b|OR\b|NOT\b|&&|\|\||!|\(|\))/iy;
  let pos = 0;
  while (pos < text.length) {
    re.lastIndex = pos;
    const m = re.exec(text);
    if (!m) throw new Error(`Invalid logic expression near "${text.slice(pos).trim()}"`);
    tokens.push(m[1].toUpperCase());
    pos = re.lastIndex;
  }
  let i = 0;
  type Fn = (v: boolean[]) => boolean;
  const peek = () => tokens[i];

  function primary(): Fn {
    const t = tokens[i++];
    if (t === undefined) throw new Error('Logic expression is incomplete');
    if (t === 'NOT' || t === '!') {
      const inner = primary();
      return v => !inner(v);
    }
    if (t === '(') {
      const inner = or();
      if (tokens[i++] !== ')') throw new Error('Missing closing parenthesis in logic expression');
      return inner;
    }
    if (/^\d+$/.test(t)) {
      const n = Number(t);
      if (n < 1 || n > count) throw new Error(`Condition ${t} does not exist`);
      return v => Boolean(v[n - 1]);
    }
    throw new Error(`Unexpected "${t}" in logic expression`);
  }
  function and(): Fn {
    let left = primary();
    while (peek() === 'AND' || peek() === '&&') {
      i++;
      const a = left;
      const b = primary();
      left = v => a(v) && b(v);
    }
    return left;
  }
  function or(): Fn {
    let left = and();
    while (peek() === 'OR' || peek() === '||') {
      i++;
      const a = left;
      const b = and();
      left = v => a(v) || b(v);
    }
    return left;
  }
  const result = or();
  if (i !== tokens.length) throw new Error(`Unexpected "${tokens[i]}" in logic expression`);
  return result;
}

function display(value: any): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(display).join(', ');
  if (typeof value === 'object') {
    return String(value.submission_ref_id ?? value.label ?? value.name ?? value.value ?? value.id ?? JSON.stringify(value));
  }
  return String(value);
}

function compare(a: any, b: any): number {
  const x = display(a).trim();
  const y = display(b).trim();
  if (x !== '' && y !== '' && Number.isFinite(Number(x)) && Number.isFinite(Number(y))) {
    return Number(x) - Number(y);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(x) && /^\d{4}-\d{2}-\d{2}/.test(y)) {
    const dx = Date.parse(x), dy = Date.parse(y);
    if (Number.isFinite(dx) && Number.isFinite(dy)) return dx - dy;
  }
  return x.toLowerCase().localeCompare(y.toLowerCase());
}

export function recordValue(record: any, field: string): any {
  if (!record) return undefined;
  switch (field) {
    case '__id': return record.id;
    case '__ref': return record.submission_ref_id;
    case '__approval': return record.approval_status;
    case '__submitted_at': return record.submitted_at;
    case '__submitted_by': return record.submitted_by;
    case '__job_status': return record.__job_status;
    default: return record.submission_data?.[field];
  }
}

export function compileFilter(filter?: WorkflowFilter | null, identity: FilterIdentity = {}): (record: any) => boolean {
  if (!filter) return () => true;
  const conditions = filter.conditions || [];
  if (!Array.isArray(conditions)) throw new Error('Invalid filter conditions');
  if (conditions.length > 30) throw new Error('Use at most 30 filter conditions');
  if (!conditions.length) {
    if (filter.logic?.trim()) throw new Error('Add filter conditions for the logic expression');
    return () => true;
  }
  for (const c of conditions) {
    if (!c || !c.field) throw new Error('Select a field for every filter condition');
    if (!ALL_FILTER_OPERATORS.has(c.operator)) throw new Error(`Unknown filter operator: ${c.operator}`);
    if (c.fieldType || !FILTER_OPERATORS.some(o => o.value === c.operator)) {
      const index = conditions.indexOf(c);
      if (c.valueType !== 'parent') validateTypedFilter(c, index, false);
    }
  }
  const expression = filter.logic?.trim() || conditions.map((_, i) => i + 1).join(' AND ');
  const logic = compileLogic(expression, conditions.length);
  return record => logic(conditions.map(c => {
    const raw = recordValue(record, c.field);
    if (c.fieldType || !FILTER_OPERATORS.some(o => o.value === c.operator)) {
      return evaluateTypedFilter(raw, c, {
        ...identity,
        recordSubmittedBy: record?.submitted_by || identity.recordSubmittedBy,
      });
    }
    const actual = display(raw);
    const expected = String(c.value ?? '');
    const a = actual.toLowerCase();
    const b = expected.toLowerCase();
    const empty = raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && raw.length === 0);
    const equals = () => {
      if (Array.isArray(raw)) {
        return a === b || raw.some(v => display(v).toLowerCase() === b || (v && typeof v === 'object' && String(v.id).toLowerCase() === b));
      }
      if (raw && typeof raw === 'object' && String(raw.id ?? '').toLowerCase() === b && b !== '') return true;
      if (a !== '' && b !== '' && Number.isFinite(Number(a)) && Number.isFinite(Number(b))) return Number(a) === Number(b);
      return a === b;
    };
    switch (c.operator) {
      case 'equals': return equals();
      case 'not_equals': return !equals();
      case 'contains': return a.includes(b);
      case 'not_contains': return !a.includes(b);
      case 'starts_with': return a.startsWith(b);
      case 'greater_than': return !empty && compare(raw, expected) > 0;
      case 'greater_or_equal': return !empty && compare(raw, expected) >= 0;
      case 'less_than': return !empty && compare(raw, expected) < 0;
      case 'less_or_equal': return !empty && compare(raw, expected) <= 0;
      case 'in': return expected.split(',').map(s => s.trim().toLowerCase()).includes(a);
      case 'is_empty': return empty;
      case 'is_not_empty': return !empty;
      default: return false;
    }
  }));
}

export function validateLinkedRecordFilter(filter?: WorkflowFilter | null): void {
  compileFilter(filter);
  for (const [i, c] of (filter?.conditions || []).entries()) {
    if (filterNeedsNoValue(c.operator)) continue;
    if (c.fieldType || !FILTER_OPERATORS.some(o => o.value === c.operator)) {
      validateTypedFilter(c, i, true);
      continue;
    }
    if (c.valueType === 'parent') {
      if (!c.parentField) throw new Error(`Select a parent field for filter condition ${i + 1}`);
    } else if (c.value === undefined || c.value === null || String(c.value).trim() === '') {
      throw new Error(`Enter a value for filter condition ${i + 1}, or use "Is empty"`);
    }
  }
}

export interface WorkflowFilterParent extends FilterIdentity {
  id?: string;
  submission_ref_id?: string;
  submitted_by?: string;
  submitted_at?: string;
  approval_status?: string;
}

export function compileLinkedRecordFilter(
  filter: WorkflowFilter | null | undefined,
  parentData: Record<string, unknown> = {},
  parent: WorkflowFilterParent = {},
): ReturnType<typeof compileFilter> {
  validateLinkedRecordFilter(filter);
  if (!filter) return () => true;
  const read = (field: string | undefined, i: number): unknown => {
    if (!field) throw new Error(`Select a parent field for filter condition ${i + 1}`);
    let value: unknown;
    switch (field) {
      case '__id': value = parent.id; break;
      case '__ref': value = parent.submission_ref_id; break;
      case '__submitted_by': value = parent.submitted_by; break;
      case '__submitted_at': value = parent.submitted_at; break;
      case '__approval': value = parent.approval_status; break;
      default: value = parentData?.[field];
    }
    if (value === undefined) {
      throw new Error(`Could not find the parent field value for filter condition ${i + 1}`);
    }
    return value;
  };
  const conditions = (filter.conditions || []).map((c, i) => {
    if (c.valueType !== 'parent' || filterNeedsNoValue(c.operator) || !filterSupportsSource(c.operator)) return c;
    const value = read(c.parentField, i);
    if (c.fieldType || !FILTER_OPERATORS.some(o => o.value === c.operator)) {
      return {
        ...c,
        value: value as string,
        ...(filterIsRange(c.operator) ? { valueTo: read(c.parentFieldTo, i) as string } : {}),
      };
    }
    return { ...c, value: display(value) };
  });
  return compileFilter({ ...filter, conditions }, {
    ...parent,
    recordId: parent.id,
    recordRef: parent.submission_ref_id,
  });
}

export function validateWorkflowFilter(filter?: WorkflowFilter | null): void {
  compileFilter(filter);
  (filter?.conditions || []).forEach((c, i) => {
    if (c.fieldType || !FILTER_OPERATORS.some(o => o.value === c.operator)) {
      validateTypedFilter(c, i, true);
    }
  });
}
