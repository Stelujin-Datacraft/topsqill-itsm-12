import { useEffect, useMemo, useState } from 'react';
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
export const INSIGHT_MAX_COLS = 4;
export const INSIGHT_GRID_COLS = 12;
const DEFAULT_CARD_W = 4;
const DEFAULT_CARD_H = 4;
const MIN_CARD_W = 1;
const MIN_CARD_H = 2;

const RESIZE_HANDLES: Array<'s' | 'w' | 'e' | 'n' | 'sw' | 'nw' | 'se' | 'ne'> = [
  's', 'w', 'e', 'n', 'sw', 'nw', 'se', 'ne',
];

const CHART_TYPES = new Set(['chart', 'query-chart', 'metric-card']);
const TABLE_TYPES = new Set(['table', 'dynamic-table', 'form-submissions']);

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
  embed?: boolean;
}

type WorkspaceVisualArgs = Pick<
  FormWorkspaceChartsProps,
  'reports' | 'linkedReports' | 'selectedIds' | 'defaultReportId' | 'componentsByReport'
>;

function chartDescription(component: ReportComponent | null, reportName: string) {
  if (!component) return reportName;
  const config = component.config as { description?: string; chartType?: string };
  if (config?.description?.trim()) return config.description;
  if (config?.chartType) {
    const kind = config.chartType.charAt(0).toUpperCase() + config.chartType.slice(1);
    return `${kind} · ${reportName}`;
  }
  return reportName;
}

function defaultItemLayout(id: string, index: number, total: number): Layout {
  const perRow = Math.min(Math.max(total, 1), INSIGHT_MAX_COLS);
  const w = total === 1
    ? DEFAULT_CARD_W
    : Math.max(MIN_CARD_W, Math.floor(INSIGHT_GRID_COLS / perRow));
  const col = index % perRow;
  const row = Math.floor(index / perRow);
  return {
    i: id,
    x: col * w,
    y: row * DEFAULT_CARD_H,
    w,
    h: DEFAULT_CARD_H,
    minW: MIN_CARD_W,
    minH: MIN_CARD_H,
  };
}

function isChartLike(component: ReportComponent) {
  if (CHART_TYPES.has(component.type)) return true;
  const config = component.config as { chartType?: string };
  return Boolean(config?.chartType);
}

function pickVisual(components: ReportComponent[]): ReportComponent | null {
  if (!components.length) return null;
  return (
    components.find((component) => component.type === 'chart')
    || components.find((component) => component.type === 'query-chart')
    || components.find((component) => component.type === 'metric-card')
    || components.find(isChartLike)
    || components.find((component) => TABLE_TYPES.has(component.type))
    || components[0]
    || null
  );
}

export function getWorkspaceCharts(args: WorkspaceVisualArgs) {
  const selectedById = new Map(args.reports.map((report) => [report.id, report]));
  const ordered = Array.from(new Set(args.selectedIds))
    .map((id) => selectedById.get(id))
    .filter((report): report is FormWorkspaceReport => Boolean(report))
    .slice(0, INSIGHT_MAX_CARDS);

  const cards = ordered.map((report) => ({
    report,
    component: pickVisual(args.componentsByReport[report.id] || []),
  }));

  const visuals = cards.filter((item) => item.component && isChartLike(item.component));
  return {
    metrics: visuals.filter((item) => item.component?.type === 'metric-card'),
    charts: visuals.filter((item) => item.component?.type !== 'metric-card'),
    cards,
  };
}

function toLayoutMap(layout: Layout[]): InsightLayoutMap {
  const next: InsightLayoutMap = {};
  for (const item of layout) {
    next[item.i] = { x: item.x, y: item.y, w: item.w, h: item.h };
  }
  return next;
}

const FIT =
  'insight-chart-fit h-full w-full min-h-0 min-w-0 overflow-hidden [&_.recharts-wrapper]:!h-full [&_.recharts-wrapper]:!w-full [&_.recharts-responsive-container]:!h-full [&_.recharts-responsive-container]:!w-full [&_.recharts-surface]:overflow-visible';

function ChartBody({
  component,
  title,
}: {
  component: ReportComponent | null;
  title: string;
}) {
  if (!component) {
    return (
      <div className="h-full min-h-0 flex items-center justify-center px-3 text-center">
        <p className="text-[11px] text-muted-foreground leading-snug">No chart on this report yet.</p>
      </div>
    );
  }

  if (component.type === 'metric-card') {
    return (
      <div className={FIT}>
        <MetricCard config={component.config as any} variant="kpi" />
      </div>
    );
  }

  if (component.type === 'query-chart') {
    return (
      <div className={FIT}>
        <QueryChartComponent config={component.config as any} embed />
      </div>
    );
  }

  if (isChartLike(component)) {
    return (
      <div className={FIT}>
        <ChartPreview config={{ ...(component.config as any), title }} hideControls />
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 flex items-center justify-center px-3 text-center">
      <p className="text-[11px] text-muted-foreground leading-snug">
        This report is a records table. Open it from Record Menu for the full grid.
      </p>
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
  const [activeCardId, setActiveCardId] = useState<string | null>(null);

  useEffect(() => {
    // Grid drag can swallow the click, so selection follows pointer down.
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest) return;
      if (target.closest('[role="dialog"]')) return;
      const item = target.closest('.submissions-chart-band .react-grid-item');
      if (!item) {
        setActiveCardId(null);
        return;
      }
      const id = item.querySelector('[data-insight-card]')?.getAttribute('data-insight-card');
      setActiveCardId(id || null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const gridLayout = useMemo<Layout[]>(() => {
    return cards.map(({ report }, index) => {
      const saved = layouts?.[report.id];
      const base = saved
        ? {
            i: report.id,
            x: saved.x,
            y: saved.y,
            w: Math.max(saved.w, MIN_CARD_W),
            h: Math.max(saved.h, MIN_CARD_H),
            minW: MIN_CARD_W,
            minH: MIN_CARD_H,
          }
        : defaultItemLayout(report.id, index, cards.length);
      return { ...base, isResizable: activeCardId === report.id };
    });
  }, [cards, layouts, activeCardId]);

  if (cards.length === 0) return null;

  return (
    <ResponsiveGridLayout
      className="layout submissions-chart-band"
      layouts={{ lg: gridLayout, md: gridLayout, sm: gridLayout, xs: gridLayout }}
      breakpoints={{ lg: 1100, md: 800, sm: 500, xs: 0 }}
      cols={{ lg: INSIGHT_GRID_COLS, md: INSIGHT_GRID_COLS, sm: 6, xs: 2 }}
      rowHeight={28}
      margin={[6, 6]}
      containerPadding={[4, 4]}
      isDraggable
      isResizable
      isBounded
      resizeHandles={RESIZE_HANDLES}
      compactType="vertical"
      draggableCancel="button, input, select, textarea, a, [role='button'], .recharts-wrapper"
      onResizeStop={(layout, previous, next) => {
        onLayoutsChange?.(toLayoutMap(layout));
        if (previous.w !== next.w || previous.h !== next.h) setActiveCardId(null);
      }}
      onDragStop={(layout, previous, next) => {
        onLayoutsChange?.(toLayoutMap(layout));
        if (previous.x !== next.x || previous.y !== next.y) setActiveCardId(null);
      }}
    >
      {cards.map(({ report, component }) => (
        <div key={report.id} className="h-full min-h-0">
          <InsightChartCard
            cardId={report.id}
            controlsVisible={activeCardId === report.id}
            title={report.name}
            description={chartDescription(component, report.name)}
          >
            {() => <ChartBody component={component} title={report.name} />}
          </InsightChartCard>
        </div>
      ))}
    </ResponsiveGridLayout>
  );
}
