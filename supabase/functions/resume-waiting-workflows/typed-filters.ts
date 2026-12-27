/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
export type FilterCategory =
  | 'text' | 'email' | 'number' | 'date' | 'datetime' | 'time'
  | 'select' | 'multi' | 'boolean' | 'user' | 'group' | 'access'
  | 'reference' | 'file' | 'presence';

export interface FilterOperatorOption {
  value: string;
  label: string;
}

export interface TypedFilterCondition {
  field?: string;
  operator: string;
  value?: any;
  valueTo?: any;
  valueType?: 'static' | 'parent';
  parentField?: string;
  parentFieldTo?: string;
  fieldType?: string;
  timezone?: string;
}

export interface FilterIdentity {
  userId?: string;
  groups?: string[];
  recordId?: string;
  recordRef?: string;
  recordSubmittedBy?: string;
  groupMembers?: Record<string, string[]>;
  userGroups?: Record<string, string[]>;
  now?: Date;
}

export function normalizeFieldType(type?: string | null): string {
  return String(type || '').toLowerCase().replace(/[_\s]+/g, '-');
}

export function filterCategory(type?: string | null): FilterCategory {
  const t = normalizeFieldType(type);
  if (t === 'date') return 'date';
  if (['datetime', 'date-time', 'datetime-local', 'timestamp', 'timestamptz'].includes(t)) return 'datetime';
  if (t === 'time') return 'time';
  if (['number', 'numeric', 'integer', 'decimal', 'currency', 'slider', 'range', 'rating', 'star-rating', 'starrating', 'percentage', 'percent'].includes(t)) return 'number';
  if (['user', 'users', 'user-picker', 'userpicker', 'user-select', 'assignee'].includes(t)) return 'user';
  if (['group', 'groups', 'group-picker', 'grouppicker', 'group-select'].includes(t)) return 'group';
  if (['submission-access', 'submission-access-control'].includes(t)) return 'access';
  if (['cross-reference', 'child-cross-reference', 'lookup', 'relation', 'relationship'].includes(t)) return 'reference';
  if (['multi-select', 'multiselect', 'tags', 'multi-checkbox'].includes(t)) return 'multi';
  if (['toggle', 'toggle-switch', 'boolean', 'yes-no', 'switch'].includes(t)) return 'boolean';
  if (['select', 'dropdown', 'radio', 'status', 'country', 'dynamic-dropdown', 'approval', 'color'].includes(t)) return 'select';
  if (['file', 'files', 'image', 'attachment', 'attachments'].includes(t)) return 'file';
  if (['signature', 'password'].includes(t)) return 'presence';
  if (['matrix-grid', 'record-table'].includes(t)) return 'multi';
  if (t === 'email') return 'email';
  return 'text';
}

export function isLayoutFieldType(type?: string | null): boolean {
  return ['header', 'description', 'section-break', 'horizontal-line', 'full-width-container', 'conditional-section'].includes(normalizeFieldType(type));
}

const op = (value: string, label: string): FilterOperatorOption => ({ value, label });

export const DATE_PERIOD_OPERATORS: FilterOperatorOption[] = [
  op('current_day', 'Current date (today)'),
  op('yesterday', 'Yesterday'),
  op('tomorrow', 'Tomorrow'),
  op('current_week', 'Current week'),
  op('last_week', 'Previous week'),
  op('next_week', 'Next week'),
  op('current_month', 'Current month'),
  op('last_month', 'Previous month'),
  op('next_month', 'Next month'),
  op('current_quarter', 'Current quarter'),
  op('last_quarter', 'Previous quarter'),
  op('next_quarter', 'Next quarter'),
  op('current_year', 'Current year'),
  op('last_year', 'Previous year'),
  op('next_year', 'Next year'),
  op('last_days', 'Last N days'),
  op('last_weeks', 'Last N weeks'),
  op('last_months', 'Last N months'),
  op('last_years', 'Last N years'),
  op('next_days', 'Next N days'),
  op('next_weeks', 'Next N weeks'),
  op('next_months', 'Next N months'),
  op('next_years', 'Next N years'),
  op('more_than_days_ago', 'More than N days ago'),
  op('in_past', 'Before current date'),
  op('in_future', 'After current date'),
];

const DATE_PERIOD_OPERATOR_SET = new Set(DATE_PERIOD_OPERATORS.map(o => o.value));

const EMPTY = [op('is_empty', 'Is empty'), op('is_not_empty', 'Is not empty')];
const EQ = [op('equals', 'Equals'), op('not_equals', 'Does not equal')];
const TEXT = [
  op('contains', 'Contains'), op('not_contains', 'Does not contain'),
  op('starts_with', 'Starts with'), op('ends_with', 'Ends with'),
];
const LISTS = [op('in', 'Is one of'), op('not_in', 'Is not one of')];
const COUNTS = [
  op('count_equals', 'Number of items equals'),
  op('count_greater_than', 'Number of items greater than'),
  op('count_less_than', 'Number of items less than'),
];
const COLLECTION = [
  op('contains_any', 'Includes any of'),
  op('contains_all', 'Includes all of'),
  op('contains_none', 'Includes none of'),
];

export function operatorsForFieldType(type?: string | null): FilterOperatorOption[] {
  const category = filterCategory(type);
  const t = normalizeFieldType(type);
  let result: FilterOperatorOption[];
  switch (category) {
    case 'date':
    case 'datetime':
      result = [
        ...EQ,
        op('less_than', 'Before'), op('less_or_equal', 'On or before'),
        op('greater_than', 'After'), op('greater_or_equal', 'On or after'),
        op('between', 'Between'), op('not_between', 'Not between'),
        ...DATE_PERIOD_OPERATORS,
        op('same_month', 'Same month as'), op('same_year', 'Same year as'),
      ];
      break;
    case 'time':
      result = [
        ...EQ, op('less_than', 'Before'), op('less_or_equal', 'At or before'),
        op('greater_than', 'After'), op('greater_or_equal', 'At or after'),
        op('between', 'Between'), op('not_between', 'Not between'),
      ];
      break;
    case 'number':
      result = [
        ...EQ, op('greater_than', 'Greater than'), op('greater_or_equal', 'Greater than or equal to'),
        op('less_than', 'Less than'), op('less_or_equal', 'Less than or equal to'),
        op('between', 'Between'), op('not_between', 'Not between'), ...LISTS,
      ];
      break;
    case 'select':
      result = [...EQ, ...LISTS, op('contains', 'Contains'), op('not_contains', 'Does not contain')];
      break;
    case 'multi':
      result = t === 'matrix-grid' || t === 'record-table'
        ? [op('contains', 'Contains'), op('not_contains', 'Does not contain'), ...COUNTS]
        : [...COLLECTION, op('equals', 'Exactly matches'), op('not_equals', 'Does not exactly match'), ...COUNTS];
      break;
    case 'boolean':
      result = [op('is_true', 'Is yes / checked'), op('is_false', 'Is no / unchecked'), ...EQ];
      break;
    case 'user':
      result = [
        op('equals', 'Is user'), op('not_equals', 'Is not user'), ...COLLECTION,
        op('is_current_user', 'Is current user'), op('is_not_current_user', 'Is not current user'),
        op('is_record_submitter', 'Is the record submitter'),
        op('user_in_group', 'User belongs to group'), op('user_not_in_group', 'User does not belong to group'),
        op('in_current_user_groups', 'Shares a group with current user'),
      ];
      break;
    case 'group':
      result = [
        op('equals', 'Is group'), op('not_equals', 'Is not group'), ...COLLECTION,
        op('in_current_user_groups', 'Is one of current user\'s groups'),
        op('not_in_current_user_groups', 'Is not one of current user\'s groups'),
        op('group_contains_user', 'Group contains user'),
      ];
      break;
    case 'access':
      result = [
        ...COLLECTION, op('equals', 'Exactly matches'), op('not_equals', 'Does not exactly match'),
        op('is_current_user', 'Includes current user'), op('is_not_current_user', 'Does not include current user'),
        op('is_record_submitter', 'Includes the record submitter'),
        op('user_in_group', 'Includes a member of group'), op('user_not_in_group', 'Includes no member of group'),
        op('in_current_user_groups', 'Accessible to current user or their groups'),
        op('not_in_current_user_groups', 'Not accessible to current user or their groups'),
        op('group_contains_user', 'Includes a group containing user'),
        ...COUNTS,
      ];
      break;
    case 'reference':
      result = [
        ...COLLECTION, op('equals', 'Exactly matches'), op('not_equals', 'Does not exactly match'),
        op('is_current_record', 'Linked to current record'),
        op('is_not_current_record', 'Not linked to current record'),
        op('contains', 'Contains'), op('not_contains', 'Does not contain'), ...COUNTS,
      ];
      break;
    case 'file':
      result = [
        op('contains', 'File name contains'), op('not_contains', 'File name does not contain'),
        op('starts_with', 'File name starts with'), op('file_extension', 'File extension is one of'),
        ...COUNTS,
      ];
      break;
    case 'presence':
      result = [];
      break;
    default:
      result = [...EQ, ...TEXT, ...LISTS];
      if (category === 'email') result.push(op('email_domain', 'Email domain is one of'));
      if (t === 'url') result.push(op('url_domain', 'Website domain is one of'));
      if (t === 'checkbox') {
        result = [op('is_true', 'Is yes / checked'), op('is_false', 'Is no / unchecked'), ...EQ, ...COLLECTION];
      }
  }
  return [...result, ...EMPTY];
}

export const EXTRA_FILTER_OPERATORS: FilterOperatorOption[] = (() => {
  const all = new Map<string, FilterOperatorOption>();
  for (const type of ['text', 'email', 'url', 'number', 'date', 'time', 'select', 'multi-select', 'toggle-switch', 'user-picker', 'group-picker', 'submission-access', 'cross-reference', 'file', 'checkbox']) {
    for (const o of operatorsForFieldType(type)) if (!all.has(o.value)) all.set(o.value, o);
  }
  return [...all.values()];
})();

const NO_VALUE = new Set([
  'is_empty', 'is_not_empty', 'is_true', 'is_false',
  'is_current_user', 'is_not_current_user', 'is_record_submitter',
  'in_current_user_groups', 'not_in_current_user_groups',
  'is_current_record', 'is_not_current_record',
  ...DATE_PERIOD_OPERATORS.map(o => o.value).filter(v => !/^(last|next)_(days|weeks|months|years)$/.test(v) && v !== 'more_than_days_ago'),
]);

export function filterNeedsNoValue(operator: string): boolean {
  return NO_VALUE.has(operator);
}

export function filterIsRange(operator: string): boolean {
  return operator === 'between' || operator === 'not_between';
}

export function filterIsRelativeAmount(operator: string): boolean {
  return /^(last|next)_(days|weeks|months|years)$/.test(operator) || operator === 'more_than_days_ago';
}

export function filterIsCount(operator: string): boolean {
  return ['count_equals', 'count_greater_than', 'count_less_than'].includes(operator);
}

export function filterSupportsSource(operator: string): boolean {
  return !filterNeedsNoValue(operator) && !filterIsRelativeAmount(operator) && !filterIsCount(operator);
}

export function filterNeedsIdentity(operator: string): boolean {
  return [
    'is_current_user', 'is_not_current_user', 'in_current_user_groups', 'not_in_current_user_groups',
    'user_in_group', 'user_not_in_group', 'group_contains_user',
    'is_current_record', 'is_not_current_record',
  ].includes(operator);
}

export function filterNeedsGroups(operator: string): boolean {
  return ['in_current_user_groups', 'not_in_current_user_groups', 'user_in_group', 'user_not_in_group', 'group_contains_user'].includes(operator);
}

export function filterIsMultipleValue(operator: string): boolean {
  return ['in', 'not_in', 'contains_any', 'contains_all', 'contains_none', 'user_in_group', 'user_not_in_group', 'file_extension', 'email_domain', 'url_domain'].includes(operator);
}

export function areFilterFieldsCompatible(targetType?: string | null, sourceType?: string | null): boolean {
  if (!targetType || !sourceType) return true;
  const a = filterCategory(targetType), b = filterCategory(sourceType);
  const ta = normalizeFieldType(targetType), tb = normalizeFieldType(sourceType);
  if (isLayoutFieldType(tb)) return false;
  if (ta === 'calculated' || tb === 'calculated' || ta === 'query-field' || tb === 'query-field') return true;
  if (a === b) return true;
  const dates = ['date', 'datetime'];
  if (dates.includes(a) && dates.includes(b)) return true;
  const people = ['user', 'group', 'access'];
  if (people.includes(a) && people.includes(b)) {
    if (a === 'access' || b === 'access') return true;
    return false;
  }
  if ((a === 'select' || a === 'multi') && (b === 'select' || b === 'multi' || b === 'text')) return true;
  if (a === 'text' && ['select', 'multi', 'email'].includes(b)) return true;
  if ((a === 'email' && b === 'text') || (b === 'email' && a === 'text')) return true;
  if ((ta === 'checkbox' && b === 'boolean') || (tb === 'checkbox' && a === 'boolean')) return true;
  return false;
}

function parsed(value: any): any {
  if (typeof value === 'string') {
    const s = value.trim();
    if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
      try { return JSON.parse(s); } catch { return value; }
    }
  }
  return value;
}

function isAccess(value: any): boolean {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && ('users' in value || 'groups' in value));
}

function stripPrefix(value: string): string {
  return value.replace(/^(user|group):/, '');
}

export function filterItems(input: any, split = false): any[] {
  const value = parsed(input);
  if (value === undefined || value === null || value === '') return [];
  if (Array.isArray(value)) return value.flatMap(v => filterItems(v, false));
  if (isAccess(value)) {
    return [...filterItems(value.users), ...filterItems(value.groups)];
  }
  if (split && typeof value === 'string') {
    return value.split(',').map(v => v.trim()).filter(Boolean);
  }
  return [value];
}

function norm(value: any): string {
  return String(value ?? '').trim().toLowerCase();
}

export function filterText(input: any): string {
  const value = parsed(input);
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.map(filterText).filter(Boolean).join(', ');
  if (typeof value === 'object') {
    if (value instanceof Date) return value.toISOString();
    if (isAccess(value)) return filterItems(value).map(filterText).join(', ');
    if ('amount' in value) return String(value.amount ?? '');
    if ('submission_ref_id' in value) return String(value.submission_ref_id ?? '');
    if ('first_name' in value || 'last_name' in value || 'firstName' in value || 'lastName' in value) {
      return [value.first_name ?? value.firstName, value.last_name ?? value.lastName].filter(Boolean).join(' ');
    }
    for (const key of ['label', 'name', 'fileName', 'file_name', 'value', 'status']) {
      if (value[key] !== undefined && value[key] !== null && typeof value[key] !== 'object') return String(value[key]);
    }
    if ('id' in value) return String(value.id ?? '');
    if ('user_id' in value) return String(value.user_id ?? '');
    if ('url' in value) return String(value.url ?? '');
    return Object.values(value)
      .filter(v => v !== null && v !== undefined && v !== '')
      .map(v => typeof v === 'object' ? filterText(v) : String(v)).join(', ');
  }
  if (typeof value === 'string' && /<[a-z][\s\S]*>/i.test(value)) {
    return value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  }
  return String(value);
}

function aliases(input: any): string[] {
  const value = parsed(input);
  if (value === undefined || value === null || value === '') return [];
  if (typeof value === 'object') {
    const keys = ['id', 'submission_ref_id', 'refId', 'user_id', 'group_id', 'value', 'email'];
    const result = keys.map(k => value[k]).filter(v => v !== undefined && v !== null && v !== '' && typeof v !== 'object').map(v => norm(stripPrefix(String(v))));
    if (result.length) return [...new Set(result)];
    return [norm(filterText(value))];
  }
  return [norm(stripPrefix(String(value)))];
}

function sameItem(a: any, b: any): boolean {
  const left = aliases(a);
  return aliases(b).some(v => left.includes(v));
}

export function isFilterValueEmpty(input: any): boolean {
  const value = parsed(input);
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (isAccess(value)) return filterItems(value).length === 0;
  if (typeof value === 'object' && !(value instanceof Date)) {
    return Object.values(value).every(v => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0));
  }
  return false;
}

function numeric(input: any): number | null {
  let value = parsed(input);
  if (value && typeof value === 'object' && !Array.isArray(value)) value = value.amount ?? value.value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  let s = value.trim();
  if (!s) return null;
  const currency = s.match(/^[A-Z]{3}\s*:\s*(-?[\d.,]+)$/);
  if (currency) s = currency[1];
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function bool(input: any): boolean | null {
  if (typeof input === 'boolean') return input;
  if (Array.isArray(input)) return input.length > 0;
  if (input === 1 || input === 0) return Boolean(input);
  const s = norm(input);
  if (['true', 'yes', 'on', 'checked', '1'].includes(s)) return true;
  if (['false', 'no', 'off', 'unchecked', '0'].includes(s)) return false;
  return null;
}

const DAY = 86400000;

export function localFilterTimezone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
  catch { return 'UTC'; }
}

const timezoneFormatters = new Map<string, Intl.DateTimeFormat | null>();

function timezoneFormatter(tz?: string): Intl.DateTimeFormat | null {
  if (!tz) return null;
  const cached = timezoneFormatters.get(tz);
  if (cached !== undefined) return cached;
  let formatter: Intl.DateTimeFormat | null = null;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
  } catch {
    formatter = null;
  }
  if (timezoneFormatters.size >= 100) timezoneFormatters.clear();
  timezoneFormatters.set(tz, formatter);
  return formatter;
}

function validTimezone(tz?: string): string | undefined {
  return timezoneFormatter(tz) ? tz : undefined;
}

interface CalendarValue {
  day: number;
  time: number;
  dateOnly: boolean;
}

function calendarFromDate(date: Date, timezone?: string): CalendarValue | null {
  if (Number.isNaN(date.getTime())) return null;
  const tz = validTimezone(timezone);
  if (!tz) {
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    return {
      day,
      time: day + ((date.getHours() * 60 + date.getMinutes()) * 60 + date.getSeconds()) * 1000 + date.getMilliseconds(),
      dateOnly: false,
    };
  }
  const parts = timezoneFormatter(tz)!.formatToParts(date);
  const get = (name: string) => Number(parts.find(p => p.type === name)?.value || 0);
  const day = Date.UTC(get('year'), get('month') - 1, get('day'));
  return {
    day,
    time: day + ((get('hour') * 60 + get('minute')) * 60 + get('second')) * 1000 + date.getMilliseconds(),
    dateOnly: false,
  };
}

function calendar(input: any, timezone?: string): CalendarValue | null {
  let value = input;
  if (value && typeof value === 'object' && !(value instanceof Date)) value = value.date ?? value.value ?? value.start;
  if (value instanceof Date) return calendarFromDate(value, timezone);
  if (typeof value === 'number') return calendarFromDate(new Date(value), timezone);
  if (typeof value !== 'string' || !value.trim()) return null;
  const s = value.trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?$)/i);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const day = Date.UTC(y, mo - 1, d);
    const check = new Date(day);
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
    if (!m[4]) return { day, time: day, dateOnly: true };
    if (m[8]) return calendarFromDate(new Date(s.replace(' ', 'T')), timezone);
    const ms = ((Number(m[4]) * 60 + Number(m[5])) * 60 + Number(m[6] || 0)) * 1000
      + (m[7] ? Number(m[7].slice(0, 3).padEnd(3, '0')) : 0);
    return { day, time: day + ms, dateOnly: false };
  }
  const dmy = s.match(/^(\d{1,2})[/](\d{1,2})[/](\d{4})$/);
  if (dmy) {
    const day = Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    const check = new Date(day);
    if (check.getUTCDate() !== Number(dmy[1]) || check.getUTCMonth() !== Number(dmy[2]) - 1) return null;
    return { day, time: day, dateOnly: true };
  }
  return null;
}

function timeValue(input: any): number | null {
  let value = input;
  if (value && typeof value === 'object') {
    if ('hours' in value || 'minutes' in value) {
      value = `${value.hours ?? 0}:${String(value.minutes ?? 0).padStart(2, '0')} ${value.period ?? ''}`.trim();
    } else return null;
  }
  const m = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]), sec = Number(m[3] || 0);
  if (m[4]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[4].toUpperCase() === 'PM' ? 12 : 0);
  }
  if (h > 23 || min > 59 || sec > 59) return null;
  return (h * 60 + min) * 60 + sec;
}

function shiftMonths(day: number, months: number): number {
  const d = new Date(day);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return target.getTime();
}

function datePeriod(operator: string, value: any, today: number): [number, number] | null {
  const d = new Date(today);
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  const week = today - ((d.getUTCDay() + 6) % 7) * DAY;
  const month = (offset: number): [number, number] => [Date.UTC(y, m + offset, 1), Date.UTC(y, m + offset + 1, 1) - DAY];
  const quarter = (offset: number): [number, number] => {
    const start = Math.floor(m / 3) * 3 + offset * 3;
    return [Date.UTC(y, start, 1), Date.UTC(y, start + 3, 1) - DAY];
  };
  const year = (offset: number): [number, number] => [Date.UTC(y + offset, 0, 1), Date.UTC(y + offset + 1, 0, 1) - DAY];
  switch (operator) {
    case 'current_day': case 'is_today': return [today, today];
    case 'yesterday': case 'last_day': case 'is_yesterday': return [today - DAY, today - DAY];
    case 'tomorrow': case 'is_tomorrow': return [today + DAY, today + DAY];
    case 'current_week': case 'is_current_week': return [week, week + 6 * DAY];
    case 'last_week': case 'is_last_week': return [week - 7 * DAY, week - DAY];
    case 'next_week': case 'is_next_week': return [week + 7 * DAY, week + 13 * DAY];
    case 'current_month': case 'is_current_month': return month(0);
    case 'last_month': case 'is_last_month': return month(-1);
    case 'next_month': case 'is_next_month': return month(1);
    case 'current_quarter': return quarter(0);
    case 'last_quarter': return quarter(-1);
    case 'next_quarter': return quarter(1);
    case 'current_year': case 'is_current_year': return year(0);
    case 'last_year': case 'is_last_year': return year(-1);
    case 'next_year': return year(1);
  }
  const relative = operator.match(/^(last|next)_(?:n_)?(days|weeks|months|years)$/);
  if (relative) {
    const n = numeric(value);
    if (n === null || !Number.isInteger(n) || n < 1) return null;
    const sign = relative[1] === 'last' ? -1 : 1;
    const unit = relative[2];
    const boundary = unit === 'days' ? today + sign * n * DAY
      : unit === 'weeks' ? today + sign * n * 7 * DAY
      : shiftMonths(today, sign * n * (unit === 'years' ? 12 : 1));
    return sign < 0 ? [boundary, today] : [today, boundary];
  }
  return null;
}

function compareOrdered(a: number, b: number, operator: string): boolean {
  switch (operator) {
    case 'equals': return a === b;
    case 'not_equals': return a !== b;
    case 'greater_than': case 'after': return a > b;
    case 'greater_or_equal': case 'greater_equal': case 'on_or_after': return a >= b;
    case 'less_than': case 'before': return a < b;
    case 'less_or_equal': case 'less_equal': case 'on_or_before': return a <= b;
    default: return false;
  }
}

function rangeValues(c: TypedFilterCondition): [any, any] {
  if (c.valueTo !== undefined && c.valueTo !== null) return [c.value, c.valueTo];
  if (Array.isArray(c.value)) return [c.value[0], c.value[1]];
  if (typeof c.value === 'string' && c.value.includes(',')) {
    const [a, ...rest] = c.value.split(',');
    return [a.trim(), rest.join(',').trim()];
  }
  return [c.value, undefined];
}

function principals(input: any, category: FilterCategory): { users: string[]; groups: string[] } {
  const value = parsed(input);
  if (isAccess(value)) {
    return {
      users: filterItems(value.users).flatMap(aliases),
      groups: filterItems(value.groups).flatMap(aliases),
    };
  }
  if (Array.isArray(value)) {
    const result = { users: [] as string[], groups: [] as string[] };
    for (const item of value) {
      const p = principals(item, category);
      result.users.push(...p.users);
      result.groups.push(...p.groups);
    }
    return result;
  }
  const ids = aliases(value);
  if (typeof value === 'string' && value.startsWith('group:')) return { users: [], groups: ids };
  if (typeof value === 'string' && value.startsWith('user:')) return { users: ids, groups: [] };
  return category === 'group' ? { users: [], groups: ids } : { users: ids, groups: [] };
}

function lookup(map: Record<string, string[]> | undefined, key: string): string[] {
  if (!map) return [];
  return (map[key] || []).map(norm);
}

/** Evaluate a condition using the semantics of the selected field type. */
export function evaluateTypedFilter(
  actual: any,
  c: TypedFilterCondition,
  identity: FilterIdentity = {},
): boolean {
  const operator = c.operator;
  const category = filterCategory(c.fieldType);
  const empty = isFilterValueEmpty(actual);
  if (operator === 'is_empty') return empty;
  if (operator === 'is_not_empty') return !empty;

  const fromSource = c.valueType === 'parent';
  const expected = c.value;
  const actualItems = filterItems(actual);
  const expectedItems = filterItems(expected, !fromSource && (filterIsMultipleValue(operator) || ['multi', 'user', 'group', 'access', 'reference'].includes(category)));

  if (operator === 'is_true') return bool(actual) === true;
  if (operator === 'is_false') return bool(actual) === false;

  if (filterIsCount(operator)) {
    const n = numeric(expected);
    if (n === null) return false;
    return compareOrdered(actualItems.length, n, operator === 'count_equals' ? 'equals' : operator === 'count_greater_than' ? 'greater_than' : 'less_than');
  }

  const tz = c.timezone;
  if (DATE_PERIOD_OPERATOR_SET.has(operator) || /^(is_(today|yesterday|tomorrow|(current|last|next)_(week|month|year))|last_day|last_n_days|next_n_days)$/.test(operator)) {
    const now = calendarFromDate(identity.now || new Date(), tz)!;
    const date = calendar(actual, tz);
    if (!date) return false;
    if (operator === 'in_past') return date.day < now.day;
    if (operator === 'in_future') return date.day > now.day;
    if (operator === 'more_than_days_ago') {
      const n = numeric(expected);
      return n !== null && n >= 0 && date.day < now.day - n * DAY;
    }
    const period = datePeriod(operator, expected, now.day);
    return Boolean(period && date.day >= period[0] && date.day <= period[1]);
  }

  const people = principals(actual, category);
  const currentUser = norm(identity.userId);
  const currentGroups = (identity.groups || []).map(norm);
  if (operator === 'is_current_user' || operator === 'is_not_current_user') {
    if (!currentUser) return false;
    const matched = people.users.includes(currentUser);
    return operator === 'is_current_user' ? matched : !matched;
  }
  if (operator === 'is_record_submitter') {
    return Boolean(identity.recordSubmittedBy && people.users.includes(norm(identity.recordSubmittedBy)));
  }
  if (operator === 'in_current_user_groups' || operator === 'not_in_current_user_groups') {
    if (!currentUser) return false;
    let matched = people.groups.some(g => currentGroups.includes(g));
    if (category === 'access' && people.users.includes(currentUser)) matched = true;
    if (category === 'user') {
      matched = people.users.some(u => lookup(identity.userGroups, u).some(g => currentGroups.includes(g)));
    }
    return operator === 'in_current_user_groups' ? matched : !matched;
  }
  if (operator === 'user_in_group' || operator === 'user_not_in_group') {
    const groups = expectedItems.flatMap(aliases);
    const matched = people.groups.some(g => groups.includes(g))
      || people.users.some(u => lookup(identity.userGroups, u).some(g => groups.includes(g)))
      || groups.some(g => lookup(identity.groupMembers, g).some(u => people.users.includes(u)));
    return operator === 'user_in_group' ? matched : !matched;
  }
  if (operator === 'group_contains_user') {
    const users = expectedItems.flatMap(aliases);
    return people.groups.some(g => users.some(u =>
      lookup(identity.groupMembers, g).includes(u) || lookup(identity.userGroups, u).includes(g)));
  }
  if (operator === 'is_current_record' || operator === 'is_not_current_record') {
    const ids = [identity.recordId, identity.recordRef].filter(Boolean).map(norm);
    if (!ids.length) return false;
    const matched = actualItems.some(item => aliases(item).some(a => ids.includes(a)));
    return operator === 'is_current_record' ? matched : !matched;
  }

  // An empty source value must not select every record through a negative comparison.
  if (fromSource && isFilterValueEmpty(expected)) return false;

  if (category === 'date' || category === 'datetime' || category === 'time' || category === 'number') {
    const convert = (v: any): number | null => {
      if (category === 'number') return numeric(v);
      if (category === 'time') return timeValue(v);
      const d = calendar(v, tz);
      return d ? d.day : null;
    };
    const a = convert(actual);
    if (filterIsRange(operator)) {
      const [start, end] = rangeValues(c);
      if (category === 'datetime') {
        const av = calendar(actual, tz), sv = calendar(start, tz), ev = calendar(end, tz);
        if (!av || !sv || !ev) return false;
        const lower = sv.dateOnly ? sv.day : sv.time;
        const upper = ev.dateOnly ? ev.day + DAY - 1 : ev.time;
        const inside = av.time >= lower && av.time <= upper;
        return operator === 'not_between' ? !inside : inside;
      }
      const s = convert(start), e = convert(end);
      if (a === null || s === null || e === null) return false;
      const inside = a >= s && a <= e;
      return operator === 'not_between' ? !inside : inside;
    }
    if (operator === 'same_month' || operator === 'same_year') {
      const x = calendar(actual, tz), y = calendar(expected, tz);
      if (!x || !y) return false;
      const dx = new Date(x.day), dy = new Date(y.day);
      return dx.getUTCFullYear() === dy.getUTCFullYear()
        && (operator === 'same_year' || dx.getUTCMonth() === dy.getUTCMonth());
    }
    if (operator === 'in' || operator === 'not_in') {
      if (a === null) return operator === 'not_in';
      const found = expectedItems.some(v => convert(v) === a);
      return operator === 'in' ? found : !found;
    }
    if (['equals', 'not_equals', 'greater_than', 'greater_or_equal', 'greater_equal', 'less_than', 'less_or_equal', 'less_equal', 'before', 'after', 'on_or_before', 'on_or_after'].includes(operator)) {
      let x = a, y = convert(expected);
      if (category === 'datetime') {
        const av = calendar(actual, tz), ev = calendar(expected, tz);
        if (av && ev && !av.dateOnly && !ev.dateOnly) {
          x = av.time;
          y = ev.time;
        }
      }
      if (x === null || y === null) return operator === 'not_equals' && !(x === null && y === null && !fromSource);
      return compareOrdered(x, y, operator);
    }
  }

  if (category === 'boolean' && (operator === 'equals' || operator === 'not_equals')) {
    const a = bool(actual), b = bool(expected);
    const same = a !== null && b !== null ? a === b : norm(filterText(actual)) === norm(filterText(expected));
    return operator === 'equals' ? same : !same;
  }

  const collection = ['multi', 'user', 'group', 'access', 'reference'].includes(category);
  if (operator === 'contains_any' || operator === 'contains_all' || operator === 'contains_none') {
    if (!expectedItems.length) return false;
    const matches = (item: any) => actualItems.some(a => sameItem(a, item));
    if (operator === 'contains_all') return expectedItems.every(matches);
    const anyMatch = expectedItems.some(matches);
    return operator === 'contains_none' ? !anyMatch : anyMatch;
  }

  if (operator === 'file_extension') {
    const extensions = expectedItems.map(v => norm(v).replace(/^\./, ''));
    return actualItems.some(item => {
      const name = filterText(item).split(/[?#]/)[0];
      const ext = name.includes('.') ? norm(name.split('.').pop()) : '';
      return Boolean(ext && extensions.includes(ext));
    });
  }
  if (operator === 'email_domain') {
    const domains = expectedItems.map(v => norm(v).replace(/^@/, ''));
    return actualItems.some(item => {
      const s = filterText(item);
      return s.includes('@') && domains.includes(norm(s.split('@').pop()));
    });
  }
  if (operator === 'url_domain') {
    const domains = expectedItems.map(v => norm(v));
    return actualItems.some(item => {
      try {
        const s = filterText(item);
        const host = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase();
        return domains.some(d => host === d || host.endsWith('.' + d));
      } catch { return false; }
    });
  }

  if (collection && ['equals', 'not_equals', 'in', 'not_in'].includes(operator)) {
    let matched: boolean;
    if (operator === 'in' || operator === 'not_in') {
      matched = actualItems.some(a => expectedItems.some(b => sameItem(a, b)));
    } else {
      matched = actualItems.length === expectedItems.length
        ? actualItems.every(a => expectedItems.some(b => sameItem(a, b))) && expectedItems.every(b => actualItems.some(a => sameItem(a, b)))
        : false;
      // A user or group field can contain several values; "is user" means that user is included.
      if ((category === 'user' || category === 'group') && expectedItems.length === 1 && actualItems.length > 1) {
        matched = actualItems.some(a => sameItem(a, expectedItems[0]));
      }
    }
    return operator === 'not_equals' || operator === 'not_in' ? !matched : matched;
  }

  const a = norm(filterText(actual));
  const b = norm(filterText(expected));
  switch (operator) {
    case 'equals': return a === b;
    case 'not_equals': return a !== b;
    case 'contains':
      if (category === 'reference') return actualItems.some(item => aliases(item).some(v => v.includes(b)) || norm(filterText(item)).includes(b));
      return actualItems.length > 1 || Array.isArray(parsed(actual))
        ? actualItems.some(item => norm(filterText(item)).includes(b))
        : a.includes(b);
    case 'not_contains':
      return !evaluateTypedFilter(actual, { ...c, operator: 'contains' }, identity);
    case 'starts_with': return actualItems.some(item => norm(filterText(item)).startsWith(b));
    case 'ends_with': return actualItems.some(item => norm(filterText(item)).endsWith(b));
    case 'in':
    case 'not_in': {
      const found = actualItems.some(item => expectedItems.some(v => norm(filterText(item)) === norm(filterText(v))));
      return operator === 'in' ? found : !found;
    }
    case 'greater_than': case 'greater_or_equal': case 'greater_equal':
    case 'less_than': case 'less_or_equal': case 'less_equal':
    case 'before': case 'after': case 'on_or_before': case 'on_or_after': {
      if (empty || isFilterValueEmpty(expected)) return false;
      const x = numeric(actual), y = numeric(expected);
      if (x !== null && y !== null) return compareOrdered(x, y, operator);
      const dx = calendar(actual, tz), dy = calendar(expected, tz);
      if (dx && dy) return compareOrdered(dx.time, dy.time, operator);
      return compareOrdered(Math.sign(a.localeCompare(b)), 0, operator);
    }
    case 'between': case 'not_between': {
      const [start, end] = rangeValues(c);
      if (empty || isFilterValueEmpty(start) || isFilterValueEmpty(end)) return false;
      const lower = evaluateTypedFilter(actual, { ...c, operator: 'greater_or_equal', value: start }, identity);
      const upper = evaluateTypedFilter(actual, { ...c, operator: 'less_or_equal', value: end }, identity);
      return operator === 'not_between' ? !(lower && upper) : lower && upper;
    }
    default: return false;
  }
}

export function validateTypedFilter(c: TypedFilterCondition, index = 0, requireValue = true): void {
  const n = index + 1;
  if (filterNeedsNoValue(c.operator)) return;
  if (c.timezone && !validTimezone(c.timezone)) throw new Error(`Invalid time zone for filter condition ${n}`);
  if (c.valueType === 'parent') {
    if (!c.parentField) throw new Error(`Select a source field for filter condition ${n}`);
    if (filterIsRange(c.operator) && !c.parentFieldTo) throw new Error(`Select the source field for the end of the range in filter condition ${n}`);
    return;
  }
  const missing = (v: any) => v === undefined || v === null || String(v).trim() === '';
  if (filterIsRange(c.operator)) {
    const [start, end] = rangeValues(c);
    if (missing(start) || missing(end)) {
      if (requireValue || !missing(start) || !missing(end)) throw new Error(`Enter both the start and end of the range for filter condition ${n}`);
      return;
    }
    const category = filterCategory(c.fieldType);
    const convert = (v: any) => category === 'number' ? numeric(v)
      : category === 'time' ? timeValue(v)
      : category === 'date' || category === 'datetime' ? calendar(v, c.timezone)?.time ?? null
      : numeric(v) ?? calendar(v, c.timezone)?.time ?? null;
    const a = convert(start), b = convert(end);
    if (a === null || b === null) {
      if (['number', 'time', 'date', 'datetime'].includes(category)) throw new Error(`Enter a valid range for filter condition ${n}`);
    } else if (a > b) {
      throw new Error(`The start of the range must be before or equal to the end in filter condition ${n}`);
    }
    return;
  }
  if (missing(c.value)) {
    if (requireValue) throw new Error(`Enter a value for filter condition ${n}, or use "Is empty"`);
    return;
  }
  if (filterIsRelativeAmount(c.operator)) {
    const amount = numeric(c.value);
    if (amount === null || !Number.isInteger(amount) || amount < 1) {
      throw new Error(`Enter a positive whole number for filter condition ${n}`);
    }
  }
  if (filterIsCount(c.operator)) {
    const amount = numeric(c.value);
    if (amount === null || !Number.isInteger(amount) || amount < 0) {
      throw new Error(`Enter a whole number of items for filter condition ${n}`);
    }
  }
}
