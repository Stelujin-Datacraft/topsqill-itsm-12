const PREFIX_MIN = 2;
const PREFIX_MAX = 12;

export function normalizeSubmissionPrefix(value?: string | null): string {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, PREFIX_MAX);
}

export function isValidSubmissionPrefix(value?: string | null): boolean {
  const prefix = normalizeSubmissionPrefix(value);
  return prefix.length >= PREFIX_MIN && prefix.length <= PREFIX_MAX;
}

export function deriveSubmissionPrefix(formName?: string | null, formReferenceId?: string | null): string {
  const cleanName = String(formName || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '');
  const words = cleanName.split(/\s+/).filter(Boolean);

  if (words.length === 0) {
    const fallback = String(formReferenceId || 'FORM')
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase();
    return (fallback.slice(0, 5) || 'FORMX').padEnd(5, 'X').slice(0, 5);
  }

  if (words.length === 1) {
    return words[0].slice(0, 5).padEnd(5, 'X');
  }

  if (words.length === 2) {
    return (words[0].slice(0, 3) + words[1].slice(0, 2)).padEnd(5, 'X').slice(0, 5);
  }

  let prefix = words[0].slice(0, 2);
  for (let i = 1; i < Math.min(words.length, 4); i += 1) {
    prefix += words[i].charAt(0);
  }
  return prefix.padEnd(5, 'X').slice(0, 5);
}

export function resolveSubmissionPrefix(
  submissionPrefix?: string | null,
  formName?: string | null,
  formReferenceId?: string | null,
): string {
  const saved = normalizeSubmissionPrefix(submissionPrefix);
  if (saved.length >= PREFIX_MIN) return saved;
  return deriveSubmissionPrefix(formName, formReferenceId);
}

export function formatSubmissionRefId(
  submissionRefId?: string | null,
  submissionPrefix?: string | null,
  formName?: string | null,
  formReferenceId?: string | null,
): string {
  const stored = String(submissionRefId || '').trim();
  if (!stored) return '';

  const prefix = resolveSubmissionPrefix(submissionPrefix, formName, formReferenceId);
  if (!prefix) return stored;
  if (stored.toUpperCase().startsWith(prefix)) return stored;

  const tail = stored.match(/(\d{7,})$/);
  if (tail && /^[A-Za-z0-9]+$/.test(stored)) {
    return `${prefix}${tail[1]}`;
  }

  return stored;
}
