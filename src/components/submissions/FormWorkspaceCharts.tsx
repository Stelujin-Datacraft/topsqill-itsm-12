import { useMemo } from 'react';
import { Responsive, WidthProvider, type Layout } from 'react-grid-layout';
import { ChartPreview } from '@/components/reports/ChartPreview';
import { MetricCard } from '@/components/reports/MetricCard';
import { QueryChartComponent } from '@/components/reports/QueryChartComponent';
import { InsightChartCard } from '@/components/submissions/InsightChartCard';
import type { ReportComponent } from '@/types/reports';
import type { FormWorkspaceReport } from '@/hooks/useFormWorkspaceReports';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';

const ResponsiveGridLayout = WidthProvider(Responsive);

export const INSIGHT_MAX_CARDS = 10;
export const INSIGHT_MAX_COLS = 5;
export const INSIGHT_GRID_COLS = 10;

const RESIZE_HANDLES: Array<'s' | 'w' | 'e' | 'n' | 'sw' | 'nw' | 'se' | 'ne'> = [
  's', 'w', 'e', 'n', 'sw', 'nw', 'se', 'ne',
];

export type InsightCardLayout = { x: number; y: number; w: number; h: number };
export type InsightLayoutMap = Record<string, InsightCardLayout>;

interface FormWorkspaceChartsProps {
  reports: FormWorkspaceReport[];
  linkedReports?: FormWorkspaceReport[];
  selectedIds: string[];
  defaultReportId?: string;
  componentsByReport: Record<string, ReportComponent[]>;
  formName?: string;
  layouts?: InsightLayoutMap;
  onLayoutsChange?: (layouts: InsightLayoutMap) => void;
  /** Render chart cards only — parent places them above records. */
  embed?: boolean;
}

type WorkspaceVisualArgs = Pick<
  FormWorkspaceChartsProps,
  'reports' | 'linkedReports' | 'selectedIds' | 'defaultReportId' | 'componentsByReport'
>;

function chartTitle(reportName: string, siblingIndex: number, siblingCount: number) {
  if (siblingCount <= 1) return reportName;
  return `${reportName} (${siblingIndex + 1})`;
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

function defaultItemLayout(id: string, index: number, total: number): Layout {
  if (total <= 1) {
    return { i: id, x: 0, y: 0, w: 6, h: 4, minW: 2, minH: 2 };
  }
  if (total === 2) {
    return { i: id, x: (index % 2) * 5, y: 0, w: 5, h: 4, minW: 2, minH: 2 };
  }
  if (total === 3) {
    return { i: id, x: index * 3, y: 0, w: 3, h: 4, minW: 2, minH: 2 };
  }
  return {
    i: id,
    x: (index % INSIGHT_MAX_COLS) * 2,
    y: Math.floor(index / INSIGHT_MAX_COLS) * 4,
    w: 2,
    h: 4,
    minW: 2,
    minH: 2,
  };
}

export function getWorkspaceCharts(args: WorkspaceVisualArgs) {
  const displayIds = Array.from(new Set(args.selectedIds));
  const selected = args.reports.filter((report) => displayIds.includes(report.id));
  const visuals = selected.flatMap((report) =>
    (args.componentsByReport[report.id] || [])
      .filter((component) => ['chart', 'metric-card', 'query-chart'].includes(component.type))
      .map((component) => ({ report, component })),
  );

  const charts = visuals.filter((item) => item.component.type !== 'metric-card').slice(0, INSIGHT_MAX_CARDS);
  const metrics = visuals.filter((item) => item.component.type === 'metric-card');
  const cards = visuals.slice(0, INSIGHT_MAX_CARDS);

  return { metrics, charts, cards };
}

function toLayoutMap(layout: Layout[]): InsightLayoutMap {
  const next: InsightLayoutMap = {};
  for (const item of layout) {
    next[item.i] = { x: item.x, y: item.y, w: item.w, h: item.h };
  }
  return next;
}

function ChartBody({
  component,
  title,
}: {
  component: ReportComponent;
  title: string;
}) {
  if (component.type === 'metric-card') {
    return (
      <div className="h-full min-h-0 overflow-hidden">
        <MetricCard config={component.config as any} variant="kpi" />
      </div>
    );
  }
  if (component.type === 'query-chart') {
    return (
      <div className="h-full min-h-0 cursor-pointer">
        <QueryChartComponent config={component.config as any} embed />
      </div>
    );
  }
  return (
    <div className="h-full min-h-0 cursor-pointer">
      <ChartPreview config={{ ...(component.config as any), title }} hideControls />
    </div>
  );
}

export function FormWorkspaceCharts({
  reports,
  selectedIds,
  componentsByReport,
  layouts,
  onLayoutsChange,
}: FormWorkspaceChartsProps) {
  const { cards } = getWorkspaceCharts({
    reports,
    selectedIds,
    componentsByReport,
  });

  const gridLayout = useMemo<Layout[]>(() => {
    return cards.map(({ component }, index) => {
      const saved = layouts?.[component.id];
      if (saved) {
        return {
          i: component.id,
          x: saved.x,
          y: saved.y,
          w: saved.w,
          h: saved.h,
          minW: 2,
          minH: 2,
        };
      }
      return defaultItemLayout(component.id, index, cards.length);
    });
  }, [cards, layouts]);

  if (cards.length === 0) return null;

  return (
    <ResponsiveGridLayout
      className="layout submissions-chart-band"
      layouts={{ lg: gridLayout, md: gridLayout, sm: gridLayout, xs: gridLayout }}
      breakpoints={{ lg: 1100, md: 800, sm: 500, xs: 0 }}
      cols={{ lg: INSIGHT_GRID_COLS, md: INSIGHT_GRID_COLS, sm: 6, xs: 2 }}
      rowHeight={40}
      margin={[4, 4]}
      containerPadding={[0, 0]}
      isDraggable
      isResizable
      isBounded
      resizeHandles={RESIZE_HANDLES}
      compactType="vertical"
      draggableCancel="button, input, select, textarea, a, [role='button'], .recharts-wrapper"
      onResizeStop={(layout) => onLayoutsChange?.(toLayoutMap(layout))}
      onDragStop={(layout) => onLayoutsChange?.(toLayoutMap(layout))}
    >
      {cards.map(({ report, component }) => {
        const siblings = cards.filter((item) => item.report.id === report.id);
        const siblingIndex = siblings.findIndex((item) => item.component.id === component.id);
        const title = chartTitle(report.name, siblingIndex, siblings.length);
        return (
          <div key={component.id} className="h-full min-h-0">
            <InsightChartCard title={title} description={chartDescription(component, report.name)}>
              {() => <ChartBody component={component} title={title} />}
            </InsightChartCard>
          </div>
        );
      })}
    </ResponsiveGridLayout>
  );
}
