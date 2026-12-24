import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { backend as supabase } from '@/services/api';
import { useProject } from '@/contexts/ProjectContext';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { formIdFromReportConfig } from '@/lib/solutions/objectHierarchy';
import { listFormSavedReports, pickFormDefaultReport } from '@/lib/formDefaultReport';
import type { ReportComponent } from '@/types/reports';

export interface FormWorkspaceReport {
  id: string;
  name: string;
  description?: string | null;
  dashboard_id: string | null;
  created_by?: string | null;
  updated_at?: string | null;
}

export function useFormWorkspaceReports(
  formId: string | undefined,
  preferredDefaultReportId?: string | null,
  currentUserId?: string | null,
) {
  const { currentProject } = useProject();
  const { isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl();
  const isAdmin = isOrgAdmin || isProjectAdmin;

  const query = useQuery({
    queryKey: ['form-workspace-reports', currentProject?.id, formId],
    enabled: Boolean(currentProject?.id && formId),
    staleTime: 20_000,
    queryFn: async (): Promise<{
      reports: FormWorkspaceReport[];
      linkedReports: FormWorkspaceReport[];
      componentsByReport: Record<string, ReportComponent[]>;
    }> => {
      if (!currentProject?.id || !formId) {
        return { reports: [], linkedReports: [], componentsByReport: {} };
      }

      const { data: allReports, error: reportsError } = await supabase
        .from('reports')
        .select('id, name, description, dashboard_id, created_by, updated_at')
        .eq('project_id', currentProject.id)
        .order('name', { ascending: true });
      if (reportsError) throw reportsError;

      const reports = (allReports || []) as FormWorkspaceReport[];
      const reportIds = reports.map((row) => row.id);

      const { data: dashboards } = await supabase
        .from('dashboards')
        .select('id, form_id')
        .eq('project_id', currentProject.id);

      const formDashboardIds = new Set(
        (dashboards || [])
          .filter((row: { form_id?: string | null }) => row.form_id === formId)
          .map((row: { id: string }) => row.id),
      );

      let components: { id: string; report_id: string; type: string; config: unknown; layout: unknown }[] = [];
      if (reportIds.length) {
        const { data, error } = await supabase
          .from('report_components')
          .select('id, report_id, type, config, layout')
          .in('report_id', reportIds);
        if (error) throw error;
        components = data || [];
      }

      const componentsByReport: Record<string, ReportComponent[]> = {};
      const reportIdsForForm = new Set<string>();

      for (const component of components) {
        const typed: ReportComponent = {
          id: component.id,
          report_id: component.report_id,
          type: component.type as ReportComponent['type'],
          config: (typeof component.config === 'string'
            ? JSON.parse(component.config)
            : component.config) as ReportComponent['config'],
          layout: (typeof component.layout === 'string'
            ? JSON.parse(component.layout)
            : component.layout) as ReportComponent['layout'] || { x: 0, y: 0, w: 6, h: 4 },
          created_at: '',
          updated_at: '',
        };
        if (!componentsByReport[component.report_id]) componentsByReport[component.report_id] = [];
        componentsByReport[component.report_id].push(typed);
        if (formIdFromReportConfig(typed.config) === formId) {
          reportIdsForForm.add(component.report_id);
        }
      }

      for (const report of reports) {
        if (report.dashboard_id && formDashboardIds.has(report.dashboard_id)) {
          reportIdsForForm.add(report.id);
        }
      }

      const formReports = reports.filter((report) => reportIdsForForm.has(report.id));
      return {
        reports: formReports.length > 0 ? formReports : reports,
        linkedReports: formReports,
        componentsByReport,
      };
    },
  });

  const memberships = useQuery({
    queryKey: ['record-menu-memberships', currentUserId],
    enabled: Boolean(currentUserId),
    staleTime: 30_000,
    queryFn: async () => {
      if (!currentUserId) return { groupIds: [] as string[], roleIds: [] as string[] };
      const [groups, roles] = await Promise.all([
        supabase.from('group_memberships').select('group_id').eq('member_id', currentUserId).eq('member_type', 'user'),
        supabase.from('user_role_assignments').select('role_id').eq('user_id', currentUserId),
      ]);
      return {
        groupIds: (groups.data || []).map((row: { group_id: string }) => row.group_id),
        roleIds: (roles.data || []).map((row: { role_id: string }) => row.role_id),
      };
    },
  });

  const reports = query.data?.reports || [];
  const linkedReports = query.data?.linkedReports || [];
  const componentsByReport = query.data?.componentsByReport || {};
  const defaultReport = useMemo(
    () => (formId ? pickFormDefaultReport(reports, componentsByReport, formId, preferredDefaultReportId) : null),
    [formId, reports, componentsByReport, preferredDefaultReportId],
  );
  const savedReports = useMemo(
    () => (formId
      ? listFormSavedReports(reports, componentsByReport, formId, currentUserId, {
        isAdmin,
        viewerGroupIds: memberships.data?.groupIds,
        viewerRoleIds: memberships.data?.roleIds,
      })
      : []),
    [formId, reports, componentsByReport, currentUserId, isAdmin, memberships.data?.groupIds, memberships.data?.roleIds],
  );

  const chartComponents = useMemo(() => {
    return reports.flatMap((report) =>
      (componentsByReport[report.id] || []).filter((component) =>
        ['chart', 'metric-card', 'query-chart'].includes(component.type),
      ),
    );
  }, [reports, componentsByReport]);

  return {
    reports,
    linkedReports,
    defaultReport,
    savedReports,
    componentsByReport,
    chartComponents,
    loading: query.isLoading,
  };
}
