import { BarChart3, Bookmark, GitBranch, LayoutDashboard } from 'lucide-react';
import { OpenLink } from '@/components/shared/OpenLink';
import type { FormBranch } from '@/lib/solutions/objectHierarchy';

export function FormHierarchyBranch({ branch }: { branch: FormBranch }) {
  if (!branch.workflows.length && !branch.dashboards.length && !branch.recordMenus.length) return null;

  return (
    <div className="space-y-2 border-t pt-3 text-sm">
      {branch.workflows.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <GitBranch className="h-3 w-3" />
            Workflows
          </p>
          <ul className="space-y-0.5 ps-4">
            {branch.workflows.map((workflow) => (
              <li key={workflow.id}>
                <OpenLink to={`/workflow-view/${workflow.id}`}>{workflow.name}</OpenLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      {branch.recordMenus.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <Bookmark className="h-3 w-3" />
            Record Menu
          </p>
          <ul className="space-y-0.5 ps-4">
            {branch.recordMenus.map((item) => (
              <li key={item.id}>
                <OpenLink to={`/report-view/${item.id}`}>{item.name}</OpenLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      {branch.dashboards.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <LayoutDashboard className="h-3 w-3" />
            Dashboards
          </p>
          <ul className="space-y-1 ps-4">
            {branch.dashboards.map((dashboard) => (
              <li key={dashboard.id}>
                <OpenLink to={`/dashboard-view/${dashboard.id}`}>{dashboard.name}</OpenLink>
                {dashboard.reports.length > 0 && (
                  <ul className="mt-0.5 space-y-0.5 ps-4 text-muted-foreground">
                    {dashboard.reports.map((report) => (
                      <li key={report.id} className="flex items-center gap-1">
                        <BarChart3 className="h-3 w-3 shrink-0" />
                        <OpenLink to={`/report-view/${report.id}`}>{report.name}</OpenLink>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
