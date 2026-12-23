import { useNavigate } from 'react-router-dom';
import { BarChart3, Bookmark, GitBranch, LayoutDashboard } from 'lucide-react';
import type { FormBranch } from '@/lib/solutions/objectHierarchy';

export function FormHierarchyBranch({ branch }: { branch: FormBranch }) {
  const navigate = useNavigate();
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
                <button
                  type="button"
                  className="text-left text-foreground hover:underline"
                  onClick={(event) => {
                    event.stopPropagation();
                    navigate(`/workflow-designer/${workflow.id}`);
                  }}
                >
                  {workflow.name}
                </button>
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
                <button
                  type="button"
                  className="text-left text-foreground hover:underline"
                  onClick={(event) => {
                    event.stopPropagation();
                    navigate(`/report-view/${item.id}`);
                  }}
                >
                  {item.name}
                </button>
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
                <button
                  type="button"
                  className="text-left font-medium text-foreground hover:underline"
                  onClick={(event) => {
                    event.stopPropagation();
                    navigate(`/dashboard-view/${dashboard.id}`);
                  }}
                >
                  {dashboard.name}
                </button>
                {dashboard.reports.length > 0 && (
                  <ul className="mt-0.5 space-y-0.5 ps-4 text-muted-foreground">
                    {dashboard.reports.map((report) => (
                      <li key={report.id} className="flex items-center gap-1">
                        <BarChart3 className="h-3 w-3 shrink-0" />
                        <button
                          type="button"
                          className="text-left hover:underline"
                          onClick={(event) => {
                            event.stopPropagation();
                            navigate(`/report-view/${report.id}`);
                          }}
                        >
                          {report.name}
                        </button>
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
