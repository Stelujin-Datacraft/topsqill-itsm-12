/**
 * Product tree (additive — project-level lists stay valid):
 * organisation → project → solution → form → workflows & dashboards → reports
 *
 * A workflow/dashboard with no single form stays on the project pages only.
 */

export function uniqueOwner(ids: Array<string | null | undefined>): string | null {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  return unique.length === 1 ? unique[0] : null;
}

export function formIdFromReportConfig(config: unknown): string | null {
  if (!config || typeof config !== 'object') return null;
  const record = config as Record<string, unknown>;
  const id = record.formId ?? record.form_id;
  return typeof id === 'string' && id.trim() ? id : null;
}

export function workflowFormId(
  workflow: { id: string; formId?: string | null },
  triggerFormIdsByWorkflow: Map<string, string[]>,
): string | null {
  if (workflow.formId) return workflow.formId;
  return uniqueOwner(triggerFormIdsByWorkflow.get(workflow.id) || []);
}

export function dashboardFormId(
  dashboard: { id: string; formId?: string | null },
  formIdsByDashboard: Map<string, string[]>,
): string | null {
  if (dashboard.formId) return dashboard.formId;
  return uniqueOwner(formIdsByDashboard.get(dashboard.id) || []);
}

export interface HierarchyWorkflow {
  id: string;
  name: string;
  formId?: string | null;
}

export interface HierarchyReport {
  id: string;
  name: string;
  dashboardId: string | null;
}

export interface HierarchyDashboard {
  id: string;
  name: string;
  formId?: string | null;
  reports: HierarchyReport[];
}

export interface FormBranch {
  workflows: { id: string; name: string }[];
  dashboards: { id: string; name: string; reports: { id: string; name: string }[] }[];
  recordMenus: { id: string; name: string }[];
}

export function emptyBranch(): FormBranch {
  return { workflows: [], dashboards: [], recordMenus: [] };
}

export function groupChildrenByForm(input: {
  formIds: string[];
  workflows: HierarchyWorkflow[];
  triggers: { workflowId: string; formId: string | null }[];
  dashboards: Omit<HierarchyDashboard, 'reports'>[];
  reports: HierarchyReport[];
  componentFormIds: { reportId: string; formId: string | null }[];
}): Map<string, FormBranch> {
  const wanted = new Set(input.formIds);
  const branches = new Map<string, FormBranch>();
  for (const formId of wanted) branches.set(formId, emptyBranch());

  const triggerFormIdsByWorkflow = new Map<string, string[]>();
  for (const trigger of input.triggers) {
    if (!trigger.formId) continue;
    const list = triggerFormIdsByWorkflow.get(trigger.workflowId) || [];
    list.push(trigger.formId);
    triggerFormIdsByWorkflow.set(trigger.workflowId, list);
  }

  const reportsByDashboard = new Map<string, HierarchyReport[]>();
  for (const report of input.reports) {
    if (!report.dashboardId) continue;
    const list = reportsByDashboard.get(report.dashboardId) || [];
    list.push(report);
    reportsByDashboard.set(report.dashboardId, list);
  }

  const reportFormIds = new Map<string, string[]>();
  for (const row of input.componentFormIds) {
    if (!row.formId) continue;
    const list = reportFormIds.get(row.reportId) || [];
    list.push(row.formId);
    reportFormIds.set(row.reportId, list);
  }

  const formIdsByDashboard = new Map<string, string[]>();
  for (const dashboard of input.dashboards) {
    const reports = reportsByDashboard.get(dashboard.id) || [];
    const ids: string[] = [];
    for (const report of reports) {
      ids.push(...(reportFormIds.get(report.id) || []));
    }
    formIdsByDashboard.set(dashboard.id, ids);
  }

  for (const workflow of input.workflows) {
    const formId = workflowFormId(workflow, triggerFormIdsByWorkflow);
    const branch = formId ? branches.get(formId) : undefined;
    if (!branch) continue;
    branch.workflows.push({ id: workflow.id, name: workflow.name });
  }

  for (const dashboard of input.dashboards) {
    const formId = dashboardFormId(dashboard, formIdsByDashboard);
    const branch = formId ? branches.get(formId) : undefined;
    if (!branch) continue;
    branch.dashboards.push({
      id: dashboard.id,
      name: dashboard.name,
      reports: (reportsByDashboard.get(dashboard.id) || []).map((report) => ({
        id: report.id,
        name: report.name,
      })),
    });
  }

  for (const report of input.reports) {
    if (report.dashboardId) continue;
    const formId = uniqueOwner(reportFormIds.get(report.id) || []);
    const branch = formId ? branches.get(formId) : undefined;
    if (!branch) continue;
    branch.recordMenus.push({ id: report.id, name: report.name });
  }

  for (const branch of branches.values()) {
    branch.workflows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    branch.dashboards.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    branch.recordMenus.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const dashboard of branch.dashboards) {
      dashboard.reports.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    }
  }

  return branches;
}
