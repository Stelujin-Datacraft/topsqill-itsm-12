import { ChartPreview } from '@/components/reports/ChartPreview';
import { MetricCard } from '@/components/reports/MetricCard';
import { QueryChartComponent } from '@/components/reports/QueryChartComponent';
import type { ReportComponent } from '@/types/reports';
import type { FormWorkspaceReport } from '@/hooks/useFormWorkspaceReports';

interface FormWorkspaceChartsProps {
  reports: FormWorkspaceReport[];
  linkedReports?: FormWorkspaceReport[];
  selectedIds: string[];
  defaultReportId?: string;
  componentsByReport: Record<string, ReportComponent[]>;
  formName?: string;
}

const MAX_METRICS = 5;
const MAX_CHARTS = 3;

function chartTitle(component: ReportComponent, fallback: string) {
  const config = component.config as { title?: string; description?: string };
  return config?.title?.trim() || fallback;
}

function chartDescription(component: ReportComponent, reportName: string) {
  const config = component.config as { description?: string; chartType?: string };
  if (config?.description?.trim()) return config.description;
  if (config?.chartType) {
    const kind = config.chartType.charAt(0).toUpperCase() + config.chartType.slice(1);
    return `${kind} · ${reportName}`;
  }
  return reportName;
}

function chartGridClass(count: number) {
  if (count <= 1) return 'grid grid-cols-1 gap-3';
  if (count === 2) return 'grid grid-cols-1 lg:grid-cols-2 gap-3';
  return 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3';
}

export function FormWorkspaceCharts({
  reports,
  linkedReports,
  selectedIds,
  defaultReportId,
  componentsByReport,
}: FormWorkspaceChartsProps) {
  const fallbackIds = (linkedReports && linkedReports.length > 0 ? linkedReports : []).map((report) => report.id);
  const displayIds = Array.from(new Set([
    ...(defaultReportId ? [defaultReportId] : []),
    ...(selectedIds.length > 0 ? selectedIds : fallbackIds),
  ]));
  const selected = reports.filter((report) => displayIds.includes(report.id));
  const visuals = selected.flatMap((report) =>
    (componentsByReport[report.id] || [])
      .filter((component) => ['chart', 'metric-card', 'query-chart'].includes(component.type))
      .map((component) => ({ report, component })),
  );

  const metrics = visuals.filter((item) => item.component.type === 'metric-card').slice(0, MAX_METRICS);
  const charts = visuals.filter((item) => item.component.type !== 'metric-card').slice(0, MAX_CHARTS);

  if (metrics.length === 0 && charts.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-foreground truncate">
            Saved report charts
          </h2>
          <p className="text-xs text-muted-foreground">
            {selectedIds.length > 0
              ? 'Charts from the reports pinned on this form, including the default'
              : 'Charts from this form’s default and linked reports — pick Reports to curate'}
          </p>
        </div>
      </div>

      {metrics.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          {metrics.map(({ component }, index) => (
            <MetricCard
              key={component.id}
              config={component.config as any}
              variant="kpi"
              kpiTone={index}
            />
          ))}
        </div>
      )}

      {charts.length > 0 && (
        <div className={chartGridClass(charts.length)}>
          {charts.map(({ report, component }) => (
            <article
              key={component.id}
              className="rounded-2xl border border-border/60 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] flex flex-col min-h-[180px] h-[260px] max-h-[70vh] resize-y overflow-auto"
            >
              <header className="mb-3 min-w-0">
                <h3 className="text-sm font-semibold text-foreground truncate">
                  {chartTitle(component, report.name)}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">
                  {chartDescription(component, report.name)}
                </p>
              </header>
              <div className="flex-1 min-h-[220px] overflow-hidden">
                {component.type === 'query-chart' ? (
                  <QueryChartComponent config={component.config as any} embed />
                ) : (
                  <ChartPreview config={component.config as any} hideControls />
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
