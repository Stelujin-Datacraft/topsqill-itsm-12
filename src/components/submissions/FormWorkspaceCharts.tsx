import { ChartPreview } from '@/components/reports/ChartPreview';
import { MetricCard } from '@/components/reports/MetricCard';
import { QueryChartComponent } from '@/components/reports/QueryChartComponent';
import type { ReportComponent } from '@/types/reports';
import type { FormWorkspaceReport } from '@/hooks/useFormWorkspaceReports';

interface FormWorkspaceChartsProps {
  reports: FormWorkspaceReport[];
  selectedIds: string[];
  componentsByReport: Record<string, ReportComponent[]>;
}

export function FormWorkspaceCharts({ reports, selectedIds, componentsByReport }: FormWorkspaceChartsProps) {
  const selected = reports.filter((report) => selectedIds.includes(report.id));
  const visuals = selected.flatMap((report) =>
    (componentsByReport[report.id] || [])
      .filter((component) => ['chart', 'metric-card', 'query-chart'].includes(component.type))
      .map((component) => ({ report, component })),
  );

  if (visuals.length === 0) return null;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 shrink-0">
      {visuals.map(({ report, component }) => (
        <div
          key={component.id}
          className="rounded-lg border border-border/70 bg-card shadow-xs overflow-hidden min-h-[140px] max-h-[220px]"
        >
          {component.type === 'metric-card' ? (
            <div className="h-full [&_.shadow-lg]:shadow-none [&_.border-slate-200]:border-0">
              <MetricCard config={component.config as any} />
            </div>
          ) : component.type === 'query-chart' ? (
            <div className="h-[220px] overflow-hidden">
              <QueryChartComponent config={component.config as any} />
            </div>
          ) : (
            <div className="h-[220px] p-2 overflow-hidden">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground px-1 pb-1 truncate">
                {report.name}
              </p>
              <ChartPreview config={component.config as any} hideControls />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
