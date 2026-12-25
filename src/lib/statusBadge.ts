/** Semantic highlight for dropdown / status values in tables. */

const SEMANTIC_CLASSES: Array<{ keys: string[]; className: string }> = [
  {
    keys: ['completed', 'complete', 'done', 'closed', 'resolved', 'approved', 'active', 'success', 'passed', 'ontrack', 'ahead', 'healthy', 'yes', 'true', 'enabled', 'published'],
    className: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  {
    keys: ['inprogress', 'progress', 'working', 'assigned', 'started', 'running', 'processing', 'review', 'pendingreview'],
    className: 'bg-amber-100 text-amber-900 border-amber-200',
  },
  {
    keys: ['pending', 'open', 'new', 'todo', 'waiting', 'queued', 'onhold', 'hold'],
    className: 'bg-orange-100 text-orange-800 border-orange-200',
  },
  {
    keys: ['delayed', 'overdue', 'rejected', 'failed', 'cancelled', 'canceled', 'inactive', 'blocked', 'error', 'no', 'false', 'disabled', 'declined', 'atrisk'],
    className: 'bg-red-100 text-red-800 border-red-200',
  },
  {
    keys: ['draft', 'archived', 'na'],
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
];

export const DEFAULT_STATUS_BADGE_CLASS = 'bg-slate-100 text-slate-700 border-slate-200';

export function normalizeStatusKey(value: string): string {
  return value.toLowerCase().replace(/[\s_\-/]+/g, '');
}

export function isCssColor(value: string): boolean {
  const v = value.trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)
    || /^rgb(a)?\(/i.test(v)
    || /^hsl(a)?\(/i.test(v)
    || /^[a-z]+$/i.test(v);
}

export function contrastText(background: string): string {
  const hex = expandHex(background);
  if (!hex) return '#111827';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? '#111827' : '#ffffff';
}

function expandHex(color: string): string | null {
  const v = color.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(v);
  if (short) {
    const [a, b, c] = short[1];
    return `${a}${a}${b}${b}${c}${c}`.toLowerCase();
  }
  const full = /^#([0-9a-f]{6})/i.exec(v);
  return full ? full[1].toLowerCase() : null;
}

/** Form lists show only Active or Inactive. Draft and other stored states display as Active. */
export function formDisplayStatus(status?: string | null): 'active' | 'inactive' {
  const key = normalizeStatusKey(status || '');
  return key === 'inactive' || key === 'archived' ? 'inactive' : 'active';
}

/** Solid Active / Inactive colors used on project, solution, and form lists. */
export function activeInactiveBadgeClass(status: string): string {
  const key = normalizeStatusKey(status);
  if (key === 'inactive') return 'border-transparent bg-red-500 text-white hover:bg-red-600';
  if (key === 'active') return 'border-transparent bg-emerald-500 text-white hover:bg-emerald-600';
  return 'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80';
}

export function semanticStatusClass(label: string): string {
  const key = normalizeStatusKey(label);
  if (key === 'active' || key === 'inactive') return activeInactiveBadgeClass(key);
  for (const group of SEMANTIC_CLASSES) {
    if (group.keys.includes(key)) return group.className;
  }
  return DEFAULT_STATUS_BADGE_CLASS;
}

export function statusBadgeAppearance(
  label: string,
  optionColor?: string | null,
): { className: string; style?: { backgroundColor: string; color: string; borderColor: string } } {
  const color = optionColor?.trim();
  if (color && isCssColor(color) && (color.startsWith('#') || color.startsWith('rgb') || color.startsWith('hsl'))) {
    return {
      className: 'border',
      style: {
        backgroundColor: color,
        color: contrastText(color),
        borderColor: color,
      },
    };
  }
  return { className: semanticStatusClass(label) };
}
