import type { Form } from '@/types/form';

const FALLBACK: Form['shareSettings'] = {
  allowPublicAccess: false,
  sharedUsers: [],
};

function reconstructSpreadString(record: Record<string, unknown>): string | null {
  const indexes = Object.keys(record)
    .filter((key) => /^\d+$/.test(key))
    .map((key) => Number(key))
    .sort((left, right) => left - right);
  if (indexes.length === 0 || indexes[0] !== 0 || indexes[indexes.length - 1] !== indexes.length - 1) {
    return null;
  }
  let text = '';
  for (const index of indexes) {
    const character = record[String(index)];
    if (typeof character !== 'string' || character.length !== 1) return null;
    text += character;
  }
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[') && !trimmed.startsWith('"')) return null;
  return text;
}

function unwrapShareSettings(value: unknown, depth = 0): unknown {
  if (depth > 6 || value == null) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      return unwrapShareSettings(JSON.parse(trimmed), depth + 1);
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object' || Array.isArray(value)) return value;

  const record = value as Record<string, unknown>;
  const reconstructed = reconstructSpreadString(record);
  if (!reconstructed) return record;

  const inner = unwrapShareSettings(reconstructed, depth + 1);
  const extras = Object.fromEntries(
    Object.entries(record).filter(([key]) => !/^\d+$/.test(key)),
  );
  if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
    return { ...(inner as Record<string, unknown>), ...extras };
  }
  return extras;
}

/** Read form share settings whether the API stored an object, a JSON string, or a spread string. */
export function parseShareSettings(value: unknown): Form['shareSettings'] {
  const parsed = unwrapShareSettings(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...FALLBACK, sharedUsers: [] };
  }

  const record = { ...(parsed as Record<string, unknown>) };
  for (const key of Object.keys(record)) {
    if (/^\d+$/.test(key)) delete record[key];
  }

  const sharedUsers = Array.isArray(record.sharedUsers)
    ? record.sharedUsers as Form['shareSettings']['sharedUsers']
    : [];

  return {
    ...FALLBACK,
    ...(record as Form['shareSettings']),
    allowPublicAccess: record.allowPublicAccess === true,
    sharedUsers,
  };
}
