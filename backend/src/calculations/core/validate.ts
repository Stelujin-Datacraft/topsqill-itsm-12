// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { acceptsMany, type CalcField } from './fields';
import { Identity, idsOf, isAccess, isBlank, maybeJson, num, plain, Rows, scalar, text } from './values';

export class ValueError extends Error {}

function option(field: CalcField, v: any): string {
  const s = text(v);
  if (!field.options.length) return s;
  const o = field.optionByKey.get(s) || field.options.find(x => x.value.toLowerCase() === s.toLowerCase() || x.label.toLowerCase() === s.toLowerCase());
  if (o) return o.value;
  if (s.startsWith('other:') || field.config.allowOther || field.type === 'tags') return s;
  throw new ValueError(`"${s}" is not an option of ${field.label}`);
}

function identity(field: CalcField, v: any, kind: 'user' | 'group'): string {
  if (v instanceof Identity && v.kind !== kind) throw new ValueError(`${field.label} expects a ${kind}, but the query returned a ${v.kind}`);
  const ids = idsOf(v);
  if (ids.length > 1) throw new ValueError(`${field.label} expects one ${kind}, but the query returned ${ids.length}`);
  const id = ids[0];
  if (!id) throw new ValueError(`${field.label} expects a ${kind}, but the query returned "${text(v)}"`);
  return id;
}

const listOf = (v: any): any[] => {
  if (v instanceof Rows) return v.values.flatMap(listOf);
  v = maybeJson(v);
  if (isBlank(v)) return [];
  return Array.isArray(v) ? v.filter(x => !isBlank(x)) : [v];
};

/** Convert a calculated value into what the target field stores, or explain why it cannot be stored. */
export function coerceValue(field: CalcField | undefined, value: any, previous?: any): any {
  if (!field) return plain(value instanceof Rows ? value.values[0] : value);
  if (value instanceof Rows) {
    if (!acceptsMany(field)) throw new ValueError(`${field.label} expects one value, but the query returned ${value.values.length}`);
    value = value.values.flatMap(listOf);
  }
  if (isBlank(value)) return value === undefined ? null : value;

  if (!acceptsMany(field) && Array.isArray(value) && field.kind !== 'other' && field.kind !== 'access') {
    const list = value.filter(x => !isBlank(x));
    if (list.length > 1) throw new ValueError(`${field.label} expects one value, but the query returned ${list.length}`);
    value = list[0] ?? null;
    if (isBlank(value)) return null;
  }

  switch (field.kind) {
    case 'text':
      if (typeof value === 'string') return value;
      if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
      return text(value);
    case 'number': {
      if (typeof value === 'boolean') return value ? 1 : 0;
      const n = num(value);
      if (!Number.isFinite(n)) throw new ValueError(`${field.label} expects a number, but the query returned "${text(value)}"`);
      return n;
    }
    case 'currency': {
      const v = maybeJson(value);
      const n = num(v);
      if (!Number.isFinite(n)) throw new ValueError(`${field.label} expects an amount, but the query returned "${text(value)}"`);
      const prev = maybeJson(previous);
      return { amount: n, currency: v?.currency || prev?.currency || field.config.defaultCurrency || 'USD' };
    }
    case 'date': {
      const s = text(value);
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      const t = Date.parse(s);
      if (Number.isNaN(t)) throw new ValueError(`${field.label} expects a date, but the query returned "${s}"`);
      return /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : new Date(t).toISOString().slice(0, 10);
    }
    case 'datetime': {
      const s = text(value);
      if (Number.isNaN(Date.parse(s))) throw new ValueError(`${field.label} expects a date and time, but the query returned "${s}"`);
      return s;
    }
    case 'time': {
      const s = text(value);
      if (/^\d{2}:\d{2}(:\d{2})?$/.test(s)) return s;
      const m = /T(\d{2}:\d{2})/.exec(s);
      if (m) return m[1];
      throw new ValueError(`${field.label} expects a time, but the query returned "${s}"`);
    }
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      const s = text(value).toLowerCase();
      if (['true', 'yes', '1'].includes(s)) return true;
      if (['false', 'no', '0'].includes(s)) return false;
      throw new ValueError(`${field.label} expects true or false, but the query returned "${text(value)}"`);
    }
    case 'option': return option(field, value);
    case 'multi': return [...new Set(listOf(value).map(v => option(field, v)))];
    case 'user': return identity(field, value, 'user');
    case 'users': return [...new Set(listOf(value).map(v => identity(field, v, 'user')))];
    case 'group': return identity(field, value, 'group');
    case 'access': {
      const v = maybeJson(value);
      const users: string[] = [], groups: string[] = [];
      const add = (x: any) => {
        x = maybeJson(x);
        if (isBlank(x)) return;
        if (Array.isArray(x)) { x.forEach(add); return; }
        if (x instanceof Identity) { (x.kind === 'group' ? groups : users).push(identity(field, x, x.kind)); return; }
        if (isAccess(x)) { users.push(...idsOf(x.users)); groups.push(...idsOf(x.groups)); return; }
        const s = String(scalar(x));
        if (s.startsWith('group:')) groups.push(identity(field, s.slice(6), 'group'));
        else users.push(identity(field, x, 'user'));
      };
      add(v);
      const out = { users: [...new Set(users)], groups: [...new Set(groups)] };
      const count = out.users.length + out.groups.length;
      if (field.config.allowMultiple === false && count > 1) throw new ValueError(`${field.label} expects one user or group, but the query returned ${count}`);
      return out;
    }
    case 'reference': return listOf(value).map(plain);
    default: return plain(value);
  }
}
