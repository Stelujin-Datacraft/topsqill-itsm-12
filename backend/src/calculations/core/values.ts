// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { UUID_RE } from './parser';

/** A user or group named in a query, kept typed until it is stored. */
export class Identity {
  constructor(public kind: 'user' | 'group', public id: string) {}
  toString() { return this.id; }
  toJSON() { return this.id; }
}

/** Several rows returned by a subquery that was used as a single value. */
export class Rows {
  constructor(public values: any[]) {}
}

export const isBlank = (v: any) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

export function maybeJson(v: any): any {
  if (typeof v === 'string' && v.length > 1) {
    const c = v.charCodeAt(0);
    if (c === 91 || c === 123) { try { return JSON.parse(v); } catch { return v; } }
  }
  return v;
}

export function isAccess(v: any): boolean {
  return !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Identity) && ('users' in v || 'groups' in v);
}

/** Identifiers held by a value. */
export function idsOf(v: any): string[] {
  v = maybeJson(v);
  if (v === null || v === undefined || v === '') return [];
  if (v instanceof Identity) return [v.id];
  if (Array.isArray(v)) return v.flatMap(idsOf);
  if (typeof v === 'object') {
    if (isAccess(v)) return [...idsOf(v.users), ...idsOf(v.groups)];
    const id = v.id ?? v.user_id ?? v.group_id ?? v.value ?? v.submission_ref_id;
    return id === undefined || id === null ? [] : [String(id)];
  }
  return [String(v).replace(/^(user|group):/, '')];
}

export function scalar(v: any): any {
  if (v === undefined) return null;
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Identity) return v.id;
  if (Array.isArray(v)) {
    if (!v.length) return null;
    return v.map(x => (x && typeof x === 'object' ? String(x.submission_ref_id ?? x.label ?? x.value ?? x.id ?? '') : String(x))).join(', ');
  }
  if (isAccess(v)) return idsOf(v).join(', ') || null;
  if ('result' in v) return null;
  if ('amount' in v) return v.amount ?? null;
  return v.value ?? v.label ?? v.id ?? JSON.stringify(v);
}

export function text(v: any): string {
  const s = scalar(v);
  return s === null ? '' : String(s);
}

export function num(v: any): number {
  if (typeof v === 'number') return v;
  const s = scalar(v);
  if (s === null || s === '') return NaN;
  return Number(s);
}

export const num0 = (v: any) => { const n = num(v); return Number.isFinite(n) ? n : 0; };

export function truthy(v: any): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v !== '' && v.toLowerCase() !== 'false';
  return Boolean(v);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/;

export function equals(a: any, b: any): boolean {
  if (a === b) return a !== null && a !== undefined;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (typeof a === 'object' || typeof b === 'object') {
    const am = Array.isArray(a) || isAccess(a);
    const bm = Array.isArray(b) || isAccess(b);
    if (am && !bm) return idsOf(a).includes(text(b)) || (Array.isArray(a) && a.some(x => x && typeof x === 'object' && x.submission_ref_id === text(b)));
    if (bm && !am) return equals(b, a);
    if (am && bm) {
      const x = idsOf(a), y = idsOf(b);
      return x.length === y.length && x.every(i => y.includes(i));
    }
    a = scalar(a); b = scalar(b);
    if (a === null || b === null) return false;
  }
  if (typeof a === 'number' || typeof b === 'number') {
    const x = num(a), y = num(b);
    return x === y;
  }
  if (typeof a === 'boolean' || typeof b === 'boolean') return String(a).toLowerCase() === String(b).toLowerCase();
  return a === b;
}

export function compare(a: any, b: any): number {
  a = scalar(a); b = scalar(b);
  if (a === b) return 0;
  if (a === null || a === '') return b === null || b === '' ? 0 : -1;
  if (b === null || b === '') return 1;
  const x = Number(a), y = Number(b);
  if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  const sa = String(a), sb = String(b);
  if (DATE_RE.test(sa) && DATE_RE.test(sb) && sa.length !== sb.length) {
    const ta = Date.parse(sa), tb = Date.parse(sb);
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta - tb;
  }
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** Record identifiers stored in a cross-reference value. */
export function refIds(value: any): { ids: string[]; refs: string[] } {
  const ids: string[] = [];
  const refs: string[] = [];
  const visit = (v: any) => {
    v = maybeJson(v);
    if (isBlank(v)) return;
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (typeof v === 'string') { (UUID_RE.test(v) ? ids : refs).push(v); return; }
    if (typeof v === 'object') {
      const id = v.id ?? v.submission_id ?? v.submissionId;
      const ref = v.submission_ref_id ?? v.submissionRefId;
      if (typeof id === 'string' && UUID_RE.test(id)) ids.push(id);
      else if (typeof ref === 'string' && ref) refs.push(ref);
      else if (typeof id === 'string' && id) refs.push(id);
    }
  };
  visit(value);
  return { ids, refs };
}

export function references(value: any, record: { id?: string; submission_ref_id?: string }): boolean {
  const v = maybeJson(value);
  if (!Array.isArray(v)) {
    if (isBlank(v)) return false;
    const r = refIds(v);
    return (!!record.id && r.ids.includes(record.id)) || (!!record.submission_ref_id && r.refs.includes(record.submission_ref_id));
  }
  for (const x of v) {
    if (typeof x === 'string') { if (x === record.id || x === record.submission_ref_id) return true; continue; }
    if (!x || typeof x !== 'object') continue;
    const id = x.id ?? x.submission_id ?? x.submissionId;
    if (id && record.id && id === record.id) return true;
    const ref = x.submission_ref_id ?? x.submissionRefId;
    if (!id && ref && ref === record.submission_ref_id) return true;
    if (id && !UUID_RE.test(id) && id === record.submission_ref_id) return true;
  }
  return false;
}

export function sameValue(a: any, b: any): boolean {
  if (a === b) return true;
  if (isBlank(a) && isBlank(b)) return true;
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return String(a) === String(b);
}

export function plain(v: any): any {
  if (v instanceof Identity) return v.id;
  if (Array.isArray(v)) return v.map(plain);
  return v === undefined ? null : v;
}
