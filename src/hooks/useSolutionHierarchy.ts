import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { backend as supabase } from '@/services/api';
import { useProject } from '@/contexts/ProjectContext';
import {
  emptyBranch,
  formIdFromReportConfig,
  groupChildrenByForm,
  type FormBranch,
} from '@/lib/solutions/objectHierarchy';

function optionalFormId(row: { form_id?: string | null }): string | null {
  return row.form_id || null;
}

async function rowsWithOptionalFormId(table: 'workflows' | 'dashboards', projectId: string) {
  const { data, error } = await supabase.from(table).select('id, name').eq('project_id', projectId);
  if (error || !data) return [];
  return data.map((row) => ({
    ...row,
    form_id: (row as { form_id?: string | null }).form_id ?? null,
  }));
}

export function useSolutionHierarchy(formIds: string[]) {
  const { currentProject } = useProject();
  const sortedIds = useMemo(() => [...formIds].sort(), [formIds]);
  const enabled = Boolean(currentProject?.id) && sortedIds.length > 0;

  const query = useQuery({
    queryKey: ['solution-hierarchy', currentProject?.id, sortedIds.join(',')],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<Map<string, FormBranch>> => {
      if (!currentProject?.id) return new Map();

      const [workflows, dashboards, triggersRes, reportsRes] = await Promise.all([
        rowsWithOptionalFormId('workflows', currentProject.id),
        rowsWithOptionalFormId('dashboards', currentProject.id),
        supabase.from('workflow_triggers').select('target_workflow_id, source_form_id'),
        supabase.from('reports').select('id, name, dashboard_id').eq('project_id', currentProject.id),
      ]);

      const reports = (reportsRes.error ? [] : reportsRes.data) || [];
      const triggers = (triggersRes.error ? [] : triggersRes.data) || [];

      const reportIds = reports.map((row) => row.id);
      let components: { report_id: string; config: unknown }[] = [];
      if (reportIds.length) {
        const { data, error } = await supabase
          .from('report_components')
          .select('report_id, config')
          .in('report_id', reportIds);
        if (!error) components = data || [];
      }

      return groupChildrenByForm({
        formIds: sortedIds,
        workflows: workflows.map((row) => ({
          id: row.id,
          name: row.name,
          formId: optionalFormId(row),
        })),
        triggers: triggers.map((row) => ({
          workflowId: row.target_workflow_id,
          formId: row.source_form_id,
        })),
        dashboards: dashboards.map((row) => ({
          id: row.id,
          name: row.name,
          formId: optionalFormId(row),
        })),
        reports: reports.map((row) => ({
          id: row.id,
          name: row.name,
          dashboardId: row.dashboard_id,
        })),
        componentFormIds: components.map((row) => ({
          reportId: row.report_id,
          formId: formIdFromReportConfig(row.config),
        })),
      });
    },
  });

  const tree = query.data;
  return {
    branchFor: (formId: string): FormBranch => tree?.get(formId) || emptyBranch(),
    loading: query.isLoading && enabled,
  };
}
