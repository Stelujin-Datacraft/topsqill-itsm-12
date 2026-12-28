// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { parseJson } from './fields';

export interface CalculationSchedule {
  enabled: boolean;
  frequency: 'daily' | 'weekly' | 'monthly';
  time: string;
  /** 0 is Sunday. */
  dayOfWeek?: number;
  dayOfMonth?: number;
  timezone: string;
  filter?: { conditions: any[]; logic?: string } | null;
  triggerWorkflows?: boolean;
  /** Calculate date-based values when a record is opened instead of storing them every day. */
  dateOnRead?: boolean;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A quiet-hour time between 01:00 and 04:00 that differs from form to form. */
export function staggeredTime(formId: string): string {
  const m = hash(formId) % 180;
  return `${String(1 + Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function defaultSchedule(formId: string, timezone = 'UTC'): CalculationSchedule {
  return { enabled: false, frequency: 'daily', time: staggeredTime(formId), dayOfWeek: 0, dayOfMonth: 1, timezone, filter: null, triggerWorkflows: false, dateOnRead: false };
}

export function readSchedule(layout: unknown, formId: string): CalculationSchedule {
  const raw = parseJson(layout, {})?.calculationSchedule;
  return { ...defaultSchedule(formId), ...(raw && typeof raw === 'object' ? raw : {}) };
}

export function validateCalculationSchedule(s: CalculationSchedule): void {
  if (!['daily', 'weekly', 'monthly'].includes(s.frequency)) throw new Error('Choose daily, weekly, or monthly');
  const m = /^(\d{2}):(\d{2})$/.exec(s.time || '');
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Choose a valid time');
  try { new Intl.DateTimeFormat('en-US', { timeZone: s.timezone || 'UTC' }); } catch { throw new Error('Choose a valid time zone'); }
  if (s.frequency === 'weekly' && !(Number.isInteger(s.dayOfWeek) && s.dayOfWeek! >= 0 && s.dayOfWeek! <= 6)) throw new Error('Choose a day of the week');
  if (s.frequency === 'monthly' && !(Number.isInteger(s.dayOfMonth) && s.dayOfMonth! >= 1 && s.dayOfMonth! <= 31)) throw new Error('Choose a day of the month');
}

const fmts = new Map<string, Intl.DateTimeFormat>();
function parts(d: Date, tz: string) {
  let f = fmts.get(tz);
  if (!f) fmts.set(tz, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(d)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour % 24, mi: o.minute };
}
function zoned(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  const want = Date.UTC(y, m - 1, d, h, mi);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), tz);
    const diff = want - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    if (!diff) break;
    guess += diff;
  }
  return new Date(guess);
}

/** The first run strictly after `after`. */
export function nextCalculationRun(s: Pick<CalculationSchedule, 'frequency' | 'time' | 'timezone' | 'dayOfWeek' | 'dayOfMonth'>, after = new Date()): Date {
  const tz = s.timezone || 'UTC';
  const [h, mi] = s.time.split(':').map(Number);
  const p = parts(after, tz);
  for (let i = 0; i < 70; i++) {
    const day = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
    const y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate();
    if (s.frequency === 'weekly' && day.getUTCDay() !== (s.dayOfWeek ?? 0)) continue;
    if (s.frequency === 'monthly') {
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (d !== Math.min(s.dayOfMonth ?? 1, last)) continue;
    }
    const at = zoned(y, m, d, h, mi, tz);
    if (at.getTime() > after.getTime()) return at;
  }
  throw new Error('Could not find the next run time');
}
