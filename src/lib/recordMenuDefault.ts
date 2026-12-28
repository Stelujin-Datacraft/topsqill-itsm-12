import { backend as supabase } from '@/services/api';
import { formIdFromReportConfig } from '@/lib/solutions/objectHierarchy';
import { isRecordsPageTableConfig } from '@/lib/formDefaultReport';

function isTableComponent(type: string) {
  return type === 'table' || type === 'dynamic-table';
}

function asConfig(config: unknown): Record<string, unknown> | null {
  if (!config) return null;
  if (typeof config === 'string') {
    try {
      const parsed = JSON.parse(config) as unknown;
      return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
    } catch {
      return null;
    }
  }
  return typeof config === 'object' ? config as Record<string, unknown> : null;
}

/** Delete a Record Menu report and the table saved with it. */
export async function deleteRecordMenuReport(reportId: string) {
  const { error: componentsError } = await supabase
    .from('report_components')
    .delete()
    .eq('report_id', reportId)
    .allowEmpty();
  if (componentsError) throw componentsError;

  const { error: reportError } = await supabase
    .from('reports')
    .delete()
    .eq('id', reportId);
  if (reportError) throw reportError;
}

/** Keep the saved default flag aligned with the form’s chosen Record Menu. */
export async function syncRecordMenuDefaultFlags(
  formId: string,
  defaultReportId: string,
  componentsByReport: Record<string, Array<{ id: string; type: string; config: unknown }>>,
) {
  for (const [reportId, components] of Object.entries(componentsByReport)) {
    const table = components.find((component) => isTableComponent(component.type));
    if (!table) continue;
    const config = asConfig(table.config);
    if (!config || formIdFromReportConfig(config) !== formId) continue;
    if (!isRecordsPageTableConfig(config, formId) && config.isFormDefault !== true && config.is_form_default !== true) continue;
    const shouldDefault = reportId === defaultReportId;
    if (Boolean(config.isFormDefault) === shouldDefault && config.is_form_default !== true) continue;
    const { error } = await supabase
      .from('report_components')
      .update({
        config: {
          ...config,
          formId,
          fromRecordsPage: true,
          isFormDefault: shouldDefault,
          is_form_default: shouldDefault,
        },
      })
      .eq('id', table.id);
    if (error) throw error;
  }
}
