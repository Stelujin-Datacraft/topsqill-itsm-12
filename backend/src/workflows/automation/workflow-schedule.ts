export interface WorkflowSchedule {
  frequency: 'minutely' | 'hourly' | 'daily' | 'monthly' | 'quarterly' | 'annually' | 'once';
  interval?: number;
  time?: string;
  minute?: number;
  dayOfMonth?: number;
  month?: number;
  quarterMonth?: number;
  date?: string;
  timezone?: string;
  startDate?: string;
  endDate?: string;
}

export const SCHEDULE_FREQUENCIES = [
  { value: 'minutely', label: 'Minutely' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'daily', label: 'Daily' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annually', label: 'Annually' },
  { value: 'once', label: 'Specific date' },
];

const formatters = new Map<string, Intl.DateTimeFormat>();

function localParts(date: Date, timezone: string) {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(timezone, f);
  }
  const out: Record<string, number> = {};
  for (const p of f.formatToParts(date)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour % 24, minute: out.minute, second: out.second };
}

function zonedTime(year: number, month: number, day: number, hour: number, minute: number, timezone: string): Date {
  const desired = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = desired;
  for (let i = 0; i < 4; i++) {
    const p = localParts(new Date(guess), timezone);
    const represented = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = desired - represented;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

function parseDate(value?: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!m) throw new Error('Select a valid date');
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw new Error('Select a valid date');
  }
  return [y, mo, d];
}

function integer(value: any, min: number, max: number, label: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be between ${min} and ${max}`);
  return n;
}

export function validateSchedule(s?: WorkflowSchedule | null): void {
  if (!s || !SCHEDULE_FREQUENCIES.some(f => f.value === s.frequency)) throw new Error('Select a schedule frequency');
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: s.timezone || 'UTC' });
  } catch {
    throw new Error('Select a valid time zone');
  }
  if (s.frequency === 'minutely') {
    integer(s.interval ?? 1, 1, 1440, 'Minute interval');
  } else if (s.frequency === 'hourly') {
    integer(s.interval ?? 1, 1, 168, 'Hour interval');
    integer(s.minute ?? 0, 0, 59, 'Minute');
  } else {
    const m = /^(\d{2}):(\d{2})$/.exec(s.time || '09:00');
    if (!m) throw new Error('Select a valid time');
    integer(m[1], 0, 23, 'Hour');
    integer(m[2], 0, 59, 'Minute');
  }
  if (['monthly', 'quarterly', 'annually'].includes(s.frequency)) {
    const day = s.dayOfMonth ?? 1;
    if (Number(day) !== -1) integer(day, 1, 31, 'Day of month');
  }
  if (s.frequency === 'quarterly') integer(s.quarterMonth ?? 1, 1, 3, 'Month of quarter');
  if (s.frequency === 'annually') integer(s.month ?? 1, 1, 12, 'Month');
  if (s.frequency === 'once') parseDate(s.date);
  if (s.startDate) parseDate(s.startDate);
  if (s.endDate) parseDate(s.endDate);
  if (s.startDate && s.endDate && s.endDate < s.startDate) throw new Error('End date must be on or after the start date');
}

/** Return the first scheduled instant strictly after `after`. */
export function nextScheduleRun(s: WorkflowSchedule, after: Date = new Date()): Date | null {
  validateSchedule(s);
  const tz = s.timezone || 'UTC';
  const [hour, minute] = (s.time || '09:00').split(':').map(Number);

  if (s.frequency === 'once') {
    const [y, m, d] = parseDate(s.date);
    const at = zonedTime(y, m, d, hour, minute, tz);
    return at.getTime() > after.getTime() ? at : null;
  }

  let base = after;
  if (s.startDate) {
    const [y, m, d] = parseDate(s.startDate);
    const start = zonedTime(y, m, d, 0, 0, tz);
    if (start.getTime() > base.getTime()) base = new Date(start.getTime() - 1);
  }

  const withinEnd = (d: Date): Date | null => {
    if (!s.endDate) return d;
    const p = localParts(d, tz);
    const key = `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
    return key <= s.endDate ? d : null;
  };

  if (s.frequency === 'minutely') {
    const interval = Number(s.interval ?? 1);
    // Align intervals to the local start of day when possible.
    const p = localParts(base, tz);
    const dayStart = zonedTime(p.year, p.month, p.day, 0, 0, tz).getTime();
    const step = interval * 60000;
    const anchor = interval === 1 ? 0 : dayStart;
    const n = Math.floor((base.getTime() - anchor) / step) + 1;
    let candidate = new Date(anchor + n * step);
    if (interval > 1) {
      const [ny, nm, nd] = nextDay(p.year, p.month, p.day);
      const nextMidnight = zonedTime(ny, nm, nd, 0, 0, tz);
      if (nextMidnight.getTime() < candidate.getTime()) candidate = nextMidnight;
    }
    return withinEnd(candidate);
  }

  if (s.frequency === 'hourly') {
    const interval = Number(s.interval ?? 1);
    const atMinute = Number(s.minute ?? 0);
    let t = Math.floor(base.getTime() / 60000) * 60000 + 60000;
    // Hourly schedules are checked minute by minute only across the requested offsets.
    for (let checked = 0; checked < 60 * 24 * 9; checked++, t += 60000) {
      const d = new Date(t);
      const p = localParts(d, tz);
      if (p.minute !== atMinute) {
        const delta = (atMinute - p.minute + 60) % 60;
        t += (delta - 1) * 60000;
        continue;
      }
      if (interval === 1) return withinEnd(d);
      if (interval <= 24 && 24 % interval === 0) {
        if (p.hour % interval === 0) return withinEnd(d);
      } else {
        const absoluteHour = Math.floor(Date.UTC(p.year, p.month - 1, p.day, p.hour) / 3600000);
        if (absoluteHour % interval === 0) return withinEnd(d);
      }
    }
    return null;
  }

  const p = localParts(base, tz);
  if (s.frequency === 'daily') {
    for (let i = 0; i < 3; i++) {
      const day = new Date(Date.UTC(p.year, p.month - 1, p.day + i));
      const at = zonedTime(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, minute, tz);
      if (at.getTime() > base.getTime()) return withinEnd(at);
    }
    return null;
  }

  for (let i = 0; i <= 24; i++) {
    const monthDate = new Date(Date.UTC(p.year, p.month - 1 + i, 1));
    const y = monthDate.getUTCFullYear();
    const m = monthDate.getUTCMonth() + 1;
    if (s.frequency === 'quarterly' && ((m - 1) % 3) + 1 !== Number(s.quarterMonth ?? 1)) continue;
    if (s.frequency === 'annually' && m !== Number(s.month ?? 1)) continue;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const requested = Number(s.dayOfMonth ?? 1);
    const d = requested === -1 ? lastDay : Math.min(requested, lastDay);
    const at = zonedTime(y, m, d, hour, minute, tz);
    if (at.getTime() > base.getTime()) return withinEnd(at);
  }
  return null;
}

function nextDay(y: number, m: number, d: number): [number, number, number] {
  const n = new Date(Date.UTC(y, m - 1, d + 1));
  return [n.getUTCFullYear(), n.getUTCMonth() + 1, n.getUTCDate()];
}

export function describeSchedule(s?: WorkflowSchedule | null): string {
  if (!s?.frequency) return 'Schedule';
  const tz = s.timezone || 'UTC';
  const time = s.time || '09:00';
  const day = Number(s.dayOfMonth ?? 1) === -1 ? 'last day' : `day ${s.dayOfMonth ?? 1}`;
  const interval = Number(s.interval ?? 1);
  switch (s.frequency) {
    case 'minutely': return interval === 1 ? 'Every minute' : `Every ${interval} minutes`;
    case 'hourly': return `${interval === 1 ? 'Every hour' : `Every ${interval} hours`} at minute ${s.minute ?? 0}`;
    case 'daily': return `Daily at ${time} (${tz})`;
    case 'monthly': return `Monthly on ${day} at ${time} (${tz})`;
    case 'quarterly': return `Quarterly in month ${s.quarterMonth ?? 1} of each quarter, ${day}, at ${time} (${tz})`;
    case 'annually': return `Annually on ${s.month ?? 1}/${Number(s.dayOfMonth ?? 1) === -1 ? 'last' : (s.dayOfMonth ?? 1)} at ${time} (${tz})`;
    case 'once': return `Once on ${s.date || ''} at ${time} (${tz})`;
    default: return 'Schedule';
  }
}

/** A Start Node runs on a schedule when Schedule is its trigger or a schedule was added alongside its trigger. */
export function hasWorkflowSchedule(config?: Record<string, unknown> | null): boolean {
  return config?.triggerType === 'schedule' || config?.scheduleEnabled === true;
}

/** Remove schedule settings from a Start Node. A schedule-only trigger becomes manual. */
export function withoutWorkflowSchedule<T extends Record<string, unknown>>(config: T): T {
  const rest: Record<string, unknown> = { ...(config || {}) };
  for (const key of ['schedule', 'scheduleEnabled', 'scheduleRunMode', 'scheduleFilter']) delete rest[key];
  if (rest.triggerType === 'schedule') rest.triggerType = 'manual';
  return rest as T;
}
