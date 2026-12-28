// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */

export interface CalcOption { id: string; value: string; label: string }

export type FieldKind =
  | 'text' | 'number' | 'date' | 'datetime' | 'time' | 'boolean'
  | 'currency' | 'option' | 'multi' | 'user' | 'users' | 'group' | 'access' | 'reference' | 'other';

export interface CalcField {
  id: string;
  formId: string;
  label: string;
  type: string;
  kind: FieldKind;
  options: CalcOption[];
  config: Record<string, any>;
  /** Option lookup by id, value, and label. */
  optionByKey: Map<string, CalcOption>;
}

export function parseJson(raw: unknown, fallback: any = {}): any {
  if (typeof raw === 'string') {
    if (!raw.trim()) return fallback;
    try { return JSON.parse(raw) ?? fallback; } catch { return fallback; }
  }
  return raw ?? fallback;
}

export function calcOptions(raw: unknown): CalcOption[] {
  const list = parseJson(raw, []);
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: CalcOption[] = [];
  for (const item of list) {
    if (item === null || item === undefined || item === '') continue;
    const o = typeof item === 'object' ? item : { value: item, label: item };
    const value = String(o.value ?? o.label ?? o.id ?? '');
    const label = String(o.label ?? o.value ?? o.id ?? '');
    if (!value && !label) continue;
    const base = String(o.id || `opt-${value || label}`).replace(/["']/g, '');
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
    seen.add(id);
    out.push({ id, value: value || label, label: label || value });
  }
  return out;
}

const KINDS: Record<string, FieldKind> = {};
const add = (kind: FieldKind, types: string[]) => types.forEach(t => { KINDS[t] = kind; });
add('text', ['text', 'textarea', 'email', 'url', 'phone', 'tel', 'string', 'rich-text', 'richtext']);
add('number', ['number', 'numeric', 'integer', 'decimal', 'slider', 'range', 'rating', 'star-rating', 'starrating', 'percentage', 'percent']);
add('currency', ['currency']);
add('date', ['date']);
add('datetime', ['datetime', 'date-time', 'datetime-local', 'timestamp', 'timestamptz']);
add('time', ['time']);
add('boolean', ['checkbox', 'toggle', 'toggle-switch', 'boolean', 'yes-no', 'switch']);
add('option', ['select', 'dropdown', 'radio', 'status']);
add('multi', ['multi-select', 'multiselect', 'tags', 'multi-checkbox']);
add('user', ['user', 'users', 'user-picker', 'userpicker', 'user-select', 'assignee']);
add('group', ['group', 'groups', 'group-picker', 'grouppicker', 'group-select']);
add('access', ['submission-access', 'submission-access-control']);
add('reference', ['cross-reference', 'child-cross-reference']);

export function toCalcField(raw: any, formId?: string): CalcField {
  const type = String(raw.field_type ?? raw.type ?? '').toLowerCase();
  const config = parseJson(raw.custom_config ?? raw.customConfig, {}) || {};
  let kind = KINDS[type] || 'other';
  if (kind === 'user' && (config.allowMultiple || Number(config.maxSelections) > 1)) kind = 'users';
  const options = calcOptions(raw.options);
  const optionByKey = new Map<string, CalcOption>();
  for (const o of options) if (!optionByKey.has(o.label)) optionByKey.set(o.label, o);
  for (const o of options) optionByKey.set(o.id, o);
  for (const o of options) optionByKey.set(o.value, o);
  return { id: raw.id, formId: raw.form_id || formId || '', label: raw.label || 'Field', type, kind, options, config, optionByKey };
}

export function acceptsMany(field: CalcField | undefined): boolean {
  return !!field && (field.kind === 'multi' || field.kind === 'users' || (field.kind === 'access' && field.config.allowMultiple !== false) || field.kind === 'reference');
}

export function linkedFormOf(field: CalcField): string | undefined {
  const c = field.config;
  const n = c.crossRefConfig || c.cross_ref_config || c;
  if (field.type === 'child-cross-reference' && (c.parentFormId || n.parentFormId)) return c.parentFormId || n.parentFormId;
  return n.targetFormId || n.target_form_id || c.targetFormId || c.target_form_id || undefined;
}

export function reverseFieldOf(field: CalcField | undefined): string | undefined {
  return field?.type === 'child-cross-reference' ? field.config.parentFieldId || undefined : undefined;
}
