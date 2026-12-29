/** The Form API connection that Integration Studio writes records through. */
import { getFormApiUrl } from '@/services/api/apiClient';

/** Absolute address of this app's own Form API. */
export function resolveFormApiBaseUrl(): string {
  const configured = getFormApiUrl(); // e.g. /api/form-api or http://host/api/form-api
  if (/^https?:\/\//i.test(configured)) return configured.replace(/\/$/, '');
  if (typeof window !== 'undefined' && window.location?.origin) {
    const path = configured.startsWith('/') ? configured : `/${configured}`;
    return `${window.location.origin}${path}`.replace(/\/$/, '');
  }
  return configured.replace(/\/$/, '');
}

export const FORM_API_CONFIG = {
  apiVersion: 'v1',
  paths: {
    healthPath: '/health',
    formsPath: '/forms',
    formFieldsPath: '/forms/{formId}/fields',
    recordsPath: '/forms/{formId}/records',
    recordByIdPath: '/forms/{formId}/records/{recordId}',
  },
};

interface ConnectionLike {
  id: string;
  kind?: string;
  name?: string;
  baseUrl?: string | null;
}

/** The connection to write to: this app's own Form API if there is one, otherwise another real Form API. */
export function findFormApiTarget<T extends ConnectionLike>(connections: T[]): T | undefined {
  const targets = connections.filter((c) => {
    const base = String(c.baseUrl || '');
    return c.kind === 'INTERNAL_APPLICATION_API'
      && !base.startsWith('client://')
      && !base.includes('/vis/mocks')
      && !String(c.name || '').toLowerCase().includes('mock internal');
  });
  return targets.find((c) => c.baseUrl === resolveFormApiBaseUrl()) || targets[0];
}

/** Uses the existing Form API connection, or adds one that writes as the signed-in user. */
export async function ensureFormApiTarget<T extends ConnectionLike>(
  connections: T[],
  create: (body: Record<string, unknown>) => Promise<T>,
): Promise<T> {
  const existing = findFormApiTarget(connections);
  if (existing) return existing;
  const baseUrl = resolveFormApiBaseUrl();
  return create({
    name: 'TopSqill Form API',
    kind: 'INTERNAL_APPLICATION_API',
    environment: 'DEV',
    baseUrl,
    authType: 'NONE',
    allowPrivateNetwork: /localhost|127\.0\.0\.1/.test(baseUrl),
    config: FORM_API_CONFIG,
  });
}
