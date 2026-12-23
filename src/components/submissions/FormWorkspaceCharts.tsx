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
  /** Render chart cards only — parent places them in the two-row insights band. */
  embed?: boolean;
}

const MAX_METRICS = 5;
const MAX_CHARTS = 6;

const CARD =
  'rounded-2xl border border-border/60 bg-white p-2.5 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] flex flex-col h-full min-h-0 overflow-hidden';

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
  if (count <= 1) return 'grid grid-cols-1 gap-2';
  if (count === 2) return 'grid grid-cols-1 lg:grid-cols-2 gap-2';
  return 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2';
}

type WorkspaceVisualArgs = Pick<
  FormWorkspaceChartsProps,
  'reports' | 'linkedReports' | 'selectedIds' | 'defaultReportId' | 'componentsByReport'
>;

export function getWorkspaceCharts(args: WorkspaceVisualArgs) {
  const fallbackIds = (args.linkedReports && args.linkedReports.length > 0 ? args.linkedReports : []).map((report) => report.id);
  const displayIds = Array.from(new Set([
    ...(args.defaultReportId ? [args.defaultReportId] : []),
    ...(args.selectedIds.length > 0 ? args.selectedIds : fallbackIds),
  ]));
  const selected = args.reports.filter((report) => displayIds.includes(report.id));
  const visuals = selected.flatMap((report) =>
    (args.componentsByReport[report.id] || [])
      .filter((component) => ['chart', 'metric-card', 'query-chart'].includes(component.type))
      .map((component) => ({ report, component })),
  );

  return {
    metrics: visuals.filter((item) => item.component.type === 'metric-card').slice(0, MAX_METRICS),
    charts: visuals.filter((item) => item.component.type !== 'metric-card').slice(0, MAX_CHARTS),
  };
}

function ChartCards({
  charts,
}: {
  charts: ReturnType<typeof getWorkspaceCharts>['charts'];
}) {
  return (
    <>
      {charts.map(({ report, component }) => (
        <article key={component.id} className={CARD}>
          <header className="mb-1 min-w-0 shrink-0">
            <h3 className="text-sm font-semibold text-foreground truncate">
              {chartTitle(component, report.name)}
            </h3>
            <p className="text-[11px] text-muted-foreground truncate">
              {chartDescription(component, report.name)}
            </p>
          </header>
          <div className="flex-1 min-h-0 overflow-hidden">
            {component.type === 'query-chart' ? (
              <QueryChartComponent config={component.config as any} embed />
            ) : (
              <ChartPreview config={component.config as any} hideControls />
            )}
          </div>
        </article>
      ))}
    </>
  );
}

export function FormWorkspaceCharts({
  reports,
  linkedReports,
  selectedIds,
  defaultReportId,
  componentsByReport,
  embed,
}: FormWorkspaceChartsProps) {
  const { metrics, charts } = getWorkspaceCharts({
    reports,
    linkedReports,
    selectedIds,
    defaultReportId,
    componentsByReport,
  });

  if (embed) {
    if (charts.length === 0) return null;
    return <ChartCards charts={charts} />;
  }

  if (metrics.length === 0 && charts.length === 0) return null;

  return (
    <section className="space-y-2">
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
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2">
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
          <ChartCards charts={charts} />
        </div>
      )}
    </section>
  );
}
