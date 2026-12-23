import { formIdFromReportConfig } from '@/lib/solutions/objectHierarchy';

export function isFormDefaultTableConfig(config: unknown, formId: string): boolean {
  if (!config || typeof config !== 'object') return false;
  const record = config as Record<string, unknown>;
  if (formIdFromReportConfig(config) !== formId) return false;
  return record.isFormDefault === true || record.is_form_default === true;
}

export function withFormDefaultConfig<T extends Record<string, unknown>>(
  config: T,
  formId: string,
): T & { formId: string; isFormDefault: true } {
  return {
    ...config,
    formId,
    isFormDefault: true,
  };
}

export function pickFormDefaultReport<T extends { id: string; name?: string; updated_at?: string | null }>(
  reports: T[],
  componentsByReport: Record<string, Array<{ type: string; config: unknown }>>,
  formId: string,
  preferredId?: string | null,
): T | null {
  if (preferredId) {
    const preferred = reports.find((report) => report.id === preferredId);
    if (preferred) return preferred;
  }

  const flagged: T[] = [];
  const namedDefaults: T[] = [];

  for (const report of reports) {
    const components = componentsByReport[report.id] || [];
    const tables = components.filter((component) => component.type === 'table' || component.type === 'dynamic-table');
    if (tables.some((component) => isFormDefaultTableConfig(component.config, formId))) {
      flagged.push(report);
    } else if (
      tables.some((component) => formIdFromReportConfig(component.config) === formId)
      && /Data Table$/i.test(report.name || '')
    ) {
      namedDefaults.push(report);
    }
  }

  const byRecent = (left: T, right: T) => String(right.updated_at || '').localeCompare(String(left.updated_at || ''));
  if (flagged.length > 0) return [...flagged].sort(byRecent)[0];
  if (namedDefaults.length > 0) return [...namedDefaults].sort(byRecent)[0];
  return null;
}
