const PREFIX = 'record-menu-user-default';

export function recordMenuUserDefaultKey(userId: string, formId: string) {
  return `${PREFIX}:${userId}:${formId}`;
}

export function readRecordMenuUserDefault(userId?: string | null, formId?: string | null): string | null {
  if (!userId || !formId) return null;
  try {
    const value = localStorage.getItem(recordMenuUserDefaultKey(userId, formId));
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function writeRecordMenuUserDefault(userId: string, formId: string, reportId: string | null) {
  try {
    const key = recordMenuUserDefaultKey(userId, formId);
    if (!reportId) localStorage.removeItem(key);
    else localStorage.setItem(key, reportId);
  } catch {
    /* ignore quota */
  }
}
