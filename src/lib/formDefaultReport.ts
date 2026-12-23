import { formIdFromReportConfig } from '@/lib/solutions/objectHierarchy';

function isTableComponent(type: string) {
  return type === 'table' || type === 'dynamic-table';
}

export function isFormDefaultTableConfig(config: unknown, formId: string): boolean {
  if (!config || typeof config !== 'object') return false;
  const record = config as Record<string, unknown>;
  if (formIdFromReportConfig(config) !== formId) return false;
  return record.isFormDefault === true || record.is_form_default === true;
}

export function withFormRecordsConfig<T extends Record<string, unknown>>(
  config: T,
  formId: string,
  isDefault: boolean,
): T & { formId: string; fromRecordsPage: true; isFormDefault: boolean } {
  return {
    ...config,
    formId,
    fromRecordsPage: true,
    isFormDefault: isDefault,
  };
}

export function withFormDefaultConfig<T extends Record<string, unknown>>(
  config: T,
  formId: string,
): T & { formId: string; fromRecordsPage: true; isFormDefault: true } {
  return withFormRecordsConfig(config, formId, true) as T & {
    formId: string;
    fromRecordsPage: true;
    isFormDefault: true;
  };
}

export function isRecordsPageTableConfig(config: unknown, formId: string): boolean {
  if (formIdFromReportConfig(config) !== formId) return false;
  if (!config || typeof config !== 'object') return false;
  const record = config as Record<string, unknown>;
  return record.fromRecordsPage === true
    || record.isFormDefault === true
    || record.is_form_default === true;
}

export function pickFormDefaultReport<T extends { id: string; updated_at?: string | null }>(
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
  for (const report of reports) {
    const components = componentsByReport[report.id] || [];
    if (components.some((component) => isTableComponent(component.type) && isFormDefaultTableConfig(component.config, formId))) {
      flagged.push(report);
    }
  }

  const byRecent = (left: T, right: T) => String(right.updated_at || '').localeCompare(String(left.updated_at || ''));
  return flagged.length > 0 ? [...flagged].sort(byRecent)[0] : null;
}

export function listFormSavedReports<T extends { id: string; created_by?: string | null; updated_at?: string | null }>(
  reports: T[],
  componentsByReport: Record<string, Array<{ type: string; config: unknown }>>,
  formId: string,
  currentUserId?: string | null,
): T[] {
  const matched = reports.filter((report) => {
    const components = componentsByReport[report.id] || [];
    return components.some((component) =>
      isTableComponent(component.type)
      && (
        isRecordsPageTableConfig(component.config, formId)
        || formIdFromReportConfig(component.config) === formId
      ),
    );
  });

  const byRecent = (left: T, right: T) => String(right.updated_at || '').localeCompare(String(left.updated_at || ''));
  if (!currentUserId) return [...matched].sort(byRecent);

  const mine = matched.filter((report) => report.created_by === currentUserId).sort(byRecent);
  const others = matched.filter((report) => report.created_by !== currentUserId).sort(byRecent);
  return [...mine, ...others];
}
