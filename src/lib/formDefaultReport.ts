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

export type RecordMenuAccess = {
  userIds: string[];
  groupIds: string[];
  roleIds: string[];
};

export const EMPTY_RECORD_MENU_ACCESS: RecordMenuAccess = {
  userIds: [],
  groupIds: [],
  roleIds: [],
};

function asIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export function recordMenuAccessFromConfig(config: unknown): RecordMenuAccess {
  const parsed = typeof config === 'string' ? safeParseJson(config) : config;
  if (!parsed || typeof parsed !== 'object') return { ...EMPTY_RECORD_MENU_ACCESS };
  const record = parsed as Record<string, unknown>;
  const nested = record.recordMenuAccess;
  if (nested && typeof nested === 'object') {
    const access = nested as Record<string, unknown>;
    return {
      userIds: asIdList(access.userIds),
      groupIds: asIdList(access.groupIds),
      roleIds: asIdList(access.roleIds),
    };
  }
  return { ...EMPTY_RECORD_MENU_ACCESS };
}

export function canViewRecordMenuItem(args: {
  createdBy?: string | null;
  currentUserId?: string | null;
  isAdmin: boolean;
  access: RecordMenuAccess;
  viewerGroupIds?: string[];
  viewerRoleIds?: string[];
}): boolean {
  if (args.isAdmin) return true;
  if (args.currentUserId && args.createdBy === args.currentUserId) return true;
  if (args.currentUserId && args.access.userIds.includes(args.currentUserId)) return true;
  const groups = args.viewerGroupIds || [];
  if (args.access.groupIds.some((id) => groups.includes(id))) return true;
  const roles = args.viewerRoleIds || [];
  if (args.access.roleIds.some((id) => roles.includes(id))) return true;
  return false;
}

export function withFormRecordsConfig<T extends Record<string, unknown>>(
  config: T,
  formId: string,
  isDefault: boolean,
): T & { formId: string; fromRecordsPage: true; isFormDefault: boolean; recordMenuAccess: RecordMenuAccess } {
  return {
    ...config,
    formId,
    fromRecordsPage: true,
    isFormDefault: isDefault,
    recordMenuAccess: recordMenuAccessFromConfig(config),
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

/** Record Menu saves stay off dashboards. Do not treat them as orphan reports. */
export type RecordMenuChartLayout = { x: number; y: number; w: number; h: number };

export type RecordMenuView = {
  reportIds: string[];
  chartLayouts: Record<string, RecordMenuChartLayout>;
};

function asLayout(value: unknown): RecordMenuChartLayout | null {
  if (!value || typeof value !== 'object') return null;
  const layout = value as Record<string, unknown>;
  const x = Number(layout.x);
  const y = Number(layout.y);
  const w = Number(layout.w);
  const h = Number(layout.h);
  if (![x, y, w, h].every((item) => Number.isFinite(item))) return null;
  return { x, y, w, h };
}

/** Report cards and layouts saved with a Record Menu. Null when this menu was saved before views were stored. */
export function recordMenuViewFromConfig(config: unknown): RecordMenuView | null {
  const parsed = typeof config === 'string' ? safeParseJson(config) : config;
  if (!parsed || typeof parsed !== 'object') return null;
  const view = (parsed as Record<string, unknown>).recordMenuView;
  if (!view || typeof view !== 'object') return null;
  const record = view as Record<string, unknown>;
  const chartLayouts: Record<string, RecordMenuChartLayout> = {};
  if (record.chartLayouts && typeof record.chartLayouts === 'object') {
    for (const [id, layout] of Object.entries(record.chartLayouts as Record<string, unknown>)) {
      const parsedLayout = asLayout(layout);
      if (parsedLayout) chartLayouts[id] = parsedLayout;
    }
  }
  return {
    reportIds: asIdList(record.reportIds),
    chartLayouts,
  };
}

export function isRecordMenuComponentConfig(config: unknown): boolean {
  const parsed = typeof config === 'string' ? safeParseJson(config) : config;
  if (!parsed || typeof parsed !== 'object') return false;
  const record = parsed as Record<string, unknown>;
  return record.fromRecordsPage === true
    || record.isFormDefault === true
    || record.is_form_default === true;
}

function safeParseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function orphanReportIdsNotOnRecordMenu(
  orphanIds: string[],
  components: Array<{ report_id: string; config: unknown }>,
): string[] {
  const onMenu = new Set(recordMenuReportIds(components));
  return orphanIds.filter((id) => !onMenu.has(id));
}

/** Reports whose table config marks them as Form Submissions Record Menu saves. */
export function recordMenuReportIds(
  components: Array<{ report_id: string; config: unknown }>,
): string[] {
  const ids = new Set<string>();
  for (const component of components) {
    if (isRecordMenuComponentConfig(component.config)) {
      ids.add(component.report_id);
    }
  }
  return [...ids];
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
  visibility?: {
    isAdmin?: boolean;
    defaultReportId?: string | null;
    viewerGroupIds?: string[];
    viewerRoleIds?: string[];
  },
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

  const defaultReportId = visibility?.defaultReportId || null;
  const visible = matched.filter((report) => {
    if (visibility?.isAdmin) return true;
    if (currentUserId && report.created_by === currentUserId) return true;
    return Boolean(defaultReportId && report.id === defaultReportId);
  });

  const byRecent = (left: T, right: T) => String(right.updated_at || '').localeCompare(String(left.updated_at || ''));
  const sorted = [...visible].sort(byRecent);
  if (!defaultReportId) return sorted;
  return [
    ...sorted.filter((report) => report.id === defaultReportId),
    ...sorted.filter((report) => report.id !== defaultReportId),
  ];
}
