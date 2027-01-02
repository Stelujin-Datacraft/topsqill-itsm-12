import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Responsive, WidthProvider, type Layout } from 'react-grid-layout';
import { Check, Edit2, Move, Settings, Trash2, X } from 'lucide-react';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ChartPreview } from '@/components/reports/ChartPreview';
import { MetricCard } from '@/components/reports/MetricCard';
import { QueryChartComponent } from '@/components/reports/QueryChartComponent';
import { EnhancedDynamicTable } from '@/components/reports/EnhancedDynamicTable';
import { FormSubmissionsTable } from '@/components/reports/FormSubmissionsTable';
import { ComponentConfigDialog } from '@/components/reports/ComponentConfigDialog';
import { backend as supabase } from '@/services/api';
import { useReports } from '@/hooks/useReports';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useToast } from '@/hooks/use-toast';
import type { ReportComponent } from '@/types/reports';
import { DASHBOARD_DRAG_CANCEL_SELECTOR, isDashboardDragCancelled } from './dashboardDrag';
import {
  nextOpenReportLayout,
  settleDraggedReport,
  settleResizedReport,
  type DashboardReportBox,
} from './dashboardLayout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';

const ResponsiveGridLayout = WidthProvider(Responsive);
const DRAG_START_DISTANCE = 5;

export interface DashboardCanvasReport {
  id: string;
  name: string;
}

interface DashboardReportCanvasProps {
  dashboardId: string;
  reports: DashboardCanvasReport[];
  savedLayout?: unknown;
  isEditing: boolean;
  configureReportId?: string | null;
  onConfigureHandled?: () => void;
  onDeleteReport?: (reportId: string, reportName: string) => void;
  onReportsChanged?: () => void;
}

export interface DashboardReportCanvasHandle {
  saveLayout: () => Promise<void>;
}

type ReportLayout = { x: number; y: number; w: number; h: number };

function parseLayout(value: unknown): Record<string, ReportLayout> {
  const raw = typeof value === 'string' ? safeJson(value) : value;
  if (!Array.isArray(raw)) return {};
  const next: Record<string, ReportLayout> = {};
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as { i?: string; id?: string; x?: number; y?: number; w?: number; h?: number };
    const id = row.i || row.id;
    if (!id) continue;
    next[id] = {
      x: Number(row.x) || 0,
      y: Number(row.y) || 0,
      w: Number(row.w) || 6,
      h: Number(row.h) || 8,
    };
  }
  return next;
}

function safeJson(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function toLayoutItems(layout: Array<{ i: string; x: number; y: number; w: number; h: number }>): DashboardReportBox[] {
  return layout.map((item) => ({ i: item.i, x: item.x, y: item.y, w: item.w, h: item.h }));
}

function parseComponent(row: any): ReportComponent {
  return {
    ...row,
    type: row.type,
    config: typeof row.config === 'string' ? safeJson(row.config) || {} : row.config || {},
    layout: typeof row.layout === 'string' ? safeJson(row.layout) : row.layout,
  };
}

function ReportVisual({
  component,
}: {
  component: ReportComponent;
}) {
  const configKey = JSON.stringify(component.config);

  if (component.type === 'chart') {
    return (
      <div className="h-full min-h-0">
        <ChartPreview key={`${component.id}-${configKey}`} config={component.config as any} hideControls />
      </div>
    );
  }
  if (component.type === 'query-chart') {
    return (
      <div className="h-full min-h-0">
        <QueryChartComponent key={`${component.id}-${configKey}`} config={component.config as any} />
      </div>
    );
  }
  if (component.type === 'metric-card') {
    return <MetricCard embedded config={component.config as any} />;
  }
  if (component.type === 'table' || component.type === 'dynamic-table') {
    return (
      <div className="dashboard-no-drag h-full min-h-0 overflow-auto">
        <EnhancedDynamicTable
          key={`${component.id}-${configKey}`}
          config={component.config as any}
          hideTitle
        />
      </div>
    );
  }
  if (component.type === 'form-submissions') {
    return (
      <div className="dashboard-no-drag h-full min-h-0 overflow-auto">
        <FormSubmissionsTable
          key={`${component.id}-${configKey}`}
          config={component.config as any}
          hideTitle
        />
      </div>
    );
  }
  if (component.type === 'text') {
    const textConfig = component.config as any;
    return (
      <div
        className="h-full p-3"
        style={{
          backgroundColor: textConfig.backgroundColor,
          color: textConfig.color,
          textAlign: textConfig.textAlign,
        }}
        dangerouslySetInnerHTML={{ __html: textConfig.content || 'Text content' }}
      />
    );
  }
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      {component.type}
    </div>
  );
}

export const DashboardReportCanvas = forwardRef<DashboardReportCanvasHandle, DashboardReportCanvasProps>(function DashboardReportCanvas({
  dashboardId,
  reports,
  savedLayout,
  isEditing,
  configureReportId,
  onConfigureHandled,
  onDeleteReport,
  onReportsChanged,
}, ref) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { updateReport, updateReportComponent, saveReportComponent } = useReports();
  const { hasPermission, checkPermissionWithAlert } = useUnifiedAccessControl();
  const [componentsByReport, setComponentsByReport] = useState<Record<string, ReportComponent[]>>({});
  const [loading, setLoading] = useState(true);
  const [dragEnabled, setDragEnabled] = useState(true);
  const [layouts, setLayouts] = useState<Record<string, ReportLayout>>(() => parseLayout(savedLayout));
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [configTarget, setConfigTarget] = useState<{ reportId: string; component: ReportComponent | null } | null>(null);
  const dragMovedRef = useRef(false);
  const allowNativeDragRef = useRef(false);
  const pendingDragCleanupRef = useRef<(() => void) | null>(null);
  const layoutDirtyRef = useRef(false);
  const saveChainRef = useRef(Promise.resolve());
  const latestLayoutRef = useRef<DashboardReportBox[] | null>(null);
  const dragOriginRef = useRef<DashboardReportBox[] | null>(null);
  const resizeOriginRef = useRef<DashboardReportBox[] | null>(null);

  useEffect(() => () => pendingDragCleanupRef.current?.(), []);

  const beginDeferredDrag = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!canDrag || event.button !== 0 || allowNativeDragRef.current) return;
    if (isDashboardDragCancelled(event.target)) return;

    // Hold the grid drag until the pointer moves, so a click can still open chart records.
    event.preventDefault();
    event.stopPropagation();
    pendingDragCleanupRef.current?.();

    const startX = event.clientX;
    const startY = event.clientY;
    const dragTarget = event.currentTarget;

    const stopPending = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      pendingDragCleanupRef.current = null;
    };

    const onMove = (moveEvent: MouseEvent) => {
      const distance = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
      if (distance < DRAG_START_DISTANCE) return;
      stopPending();
      dragMovedRef.current = true;
      allowNativeDragRef.current = true;
      dragTarget.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: moveEvent.clientX,
          clientY: moveEvent.clientY,
          button: 0,
          buttons: 1,
        }),
      );
      allowNativeDragRef.current = false;
    };

    const onUp = () => {
      stopPending();
    };

    pendingDragCleanupRef.current = stopPending;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const reportIds = reports.map((report) => report.id).join(',');

  useEffect(() => {
    if (layoutDirtyRef.current) return;
    setLayouts(parseLayout(savedLayout));
  }, [savedLayout]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const entries = await Promise.all(
          reports.map(async (report) => {
            const { data, error } = await supabase
              .from('report_components')
              .select('*')
              .eq('report_id', report.id)
              .order('created_at', { ascending: true });
            if (error) throw error;
            return [report.id, (data || []).map(parseComponent)] as const;
          }),
        );
        if (!cancelled) setComponentsByReport(Object.fromEntries(entries));
      } catch (error) {
        console.error('Error loading dashboard reports:', error);
        toast({
          title: 'Error',
          description: 'Failed to load dashboard reports',
          variant: 'destructive',
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [reportIds, toast]);

  const gridLayout = useMemo<Layout[]>(
    () => {
      const placed: DashboardReportBox[] = [];
      return reports.map((report, index) => {
        const saved = layouts[report.id] || nextOpenReportLayout(placed, index);
        const item = {
          i: report.id,
          x: saved.x,
          y: saved.y,
          w: Math.max(saved.w, 3),
          h: Math.max(saved.h, 4),
          minW: 3,
          minH: 4,
        };
        placed.push(item);
        return item;
      });
    },
    [layouts, reports],
  );

  const persistLayout = (nextLayout: Array<{ i: string; x: number; y: number; w: number; h: number }>) => {
    const items = toLayoutItems(nextLayout);
    const next: Record<string, ReportLayout> = {};
    for (const item of items) {
      next[item.i] = { x: item.x, y: item.y, w: item.w, h: item.h };
    }
    layoutDirtyRef.current = true;
    latestLayoutRef.current = items;
    setLayouts(next);

    const nextSavedLayout = items.map((item) => ({ i: item.i, x: item.x, y: item.y, w: item.w, h: item.h }));
    const save = saveChainRef.current.then(async () => {
      const { error } = await supabase
        .from('dashboards')
        .update({ layout: nextSavedLayout })
        .eq('id', dashboardId);
      if (error) {
        console.error('Error saving dashboard layout:', error);
        layoutDirtyRef.current = false;
        toast({
          title: 'Error',
          description: 'Failed to save report positions',
          variant: 'destructive',
        });
        return;
      }
      // Dashboard reads stay cached for several minutes, so keep the saved size and position in that cache.
      queryClient.setQueryData(['dashboard', dashboardId], (current: unknown) => {
        if (!current || typeof current !== 'object') return current;
        return { ...current, layout: nextSavedLayout };
      });
      if (latestLayoutRef.current === items) layoutDirtyRef.current = false;
    });
    saveChainRef.current = save.then(() => undefined, () => undefined);
    return save;
  };

  useImperativeHandle(ref, () => ({
    saveLayout: async () => {
      if (latestLayoutRef.current) await persistLayout(latestLayoutRef.current);
      else await saveChainRef.current;
    },
  }));

  const startRename = (report: DashboardCanvasReport) => {
    if (!checkPermissionWithAlert('reports', 'update', report.id)) return;
    setEditingNameId(report.id);
    setDraftName(report.name);
  };

  const saveRename = async (reportId: string) => {
    const name = draftName.trim();
    if (!name) return;
    try {
      await updateReport(reportId, { name });
      setEditingNameId(null);
      onReportsChanged?.();
    } catch (error) {
      console.error('Error renaming report:', error);
      toast({
        title: 'Error',
        description: 'Failed to rename report',
        variant: 'destructive',
      });
    }
  };

  const openConfigure = (reportId: string, component: ReportComponent | null) => {
    if (!checkPermissionWithAlert('reports', 'update', reportId)) return;
    setConfigTarget({ reportId, component });
  };

  useEffect(() => {
    if (!configureReportId || loading) return;
    if (!reports.some((report) => report.id === configureReportId)) return;
    const component = (componentsByReport[configureReportId] || [])[0] || null;
    openConfigure(configureReportId, component);
    onConfigureHandled?.();
    // Open configure once for a newly created report.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configureReportId, loading, reports, componentsByReport]);

  const saveConfiguration = async (payload: any) => {
    if (!configTarget) return;
    try {
      if (configTarget.component) {
        const updated = await updateReportComponent(configTarget.component.id, {
          config: payload.config,
        });
        setComponentsByReport((prev) => ({
          ...prev,
          [configTarget.reportId]: (prev[configTarget.reportId] || []).map((component) =>
            component.id === configTarget.component?.id ? parseComponent(updated) : component,
          ),
        }));
      } else {
        const created = await saveReportComponent({
          report_id: configTarget.reportId,
          type: 'chart',
          config: payload.config || {},
          layout: payload.layout || { x: 0, y: 0, w: 6, h: 4 },
        });
        setComponentsByReport((prev) => ({
          ...prev,
          [configTarget.reportId]: [...(prev[configTarget.reportId] || []), parseComponent(created)],
        }));
      }
      setConfigTarget(null);
    } catch (error) {
      console.error('Error saving report configuration:', error);
      toast({
        title: 'Error',
        description: 'Failed to save report configuration',
        variant: 'destructive',
      });
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-muted-foreground">Loading reports...</div>;
  }

  const canArrange = hasPermission('dashboards', 'update', dashboardId);
  const canDrag = dragEnabled && (isEditing || canArrange);

  return (
    <div className="space-y-3">
      {canArrange && (
        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant={dragEnabled ? 'default' : 'outline'}
            size="sm"
            onClick={() => setDragEnabled((value) => !value)}
          >
            <Move className="icon-md mr-2" />
            Drag
          </Button>
        </div>
      )}

      <ResponsiveGridLayout
        className="layout min-h-[36rem]"
        layouts={{ lg: gridLayout, md: gridLayout, sm: gridLayout, xs: gridLayout }}
        breakpoints={{ lg: 1100, md: 800, sm: 500, xs: 0 }}
        cols={{ lg: 12, md: 12, sm: 12, xs: 12 }}
        rowHeight={36}
        margin={[12, 12]}
        compactType={null}
        preventCollision={false}
        isDraggable={canDrag}
        isResizable={canDrag}
        draggableCancel={DASHBOARD_DRAG_CANCEL_SELECTOR}
        onDragStart={(layout) => {
          dragMovedRef.current = false;
          dragOriginRef.current = toLayoutItems(layout);
        }}
        onDrag={() => {
          dragMovedRef.current = true;
        }}
        onDragStop={(layout, oldItem, newItem) => {
          const origin = dragOriginRef.current || toLayoutItems(layout);
          const dropped = toLayoutItems(layout).find((item) => item.i === newItem.i) || {
            i: newItem.i,
            x: newItem.x,
            y: newItem.y,
            w: newItem.w,
            h: newItem.h,
          };
          if (canDrag) void persistLayout(settleDraggedReport(origin, dropped, oldItem));
          dragOriginRef.current = null;
          window.setTimeout(() => {
            dragMovedRef.current = false;
          }, 0);
        }}
        onResizeStart={(layout) => {
          resizeOriginRef.current = toLayoutItems(layout);
        }}
        onResizeStop={(_layout, _oldItem, newItem) => {
          const origin = resizeOriginRef.current || [];
          const next = origin.map((item) =>
            item.i === newItem.i
              ? { i: item.i, x: newItem.x, y: newItem.y, w: newItem.w, h: newItem.h }
              : item,
          );
          if (canDrag) void persistLayout(settleResizedReport(next.length ? next : toLayoutItems(_layout), newItem.i));
          resizeOriginRef.current = null;
        }}
      >
        {reports.map((report) => {
          const components = componentsByReport[report.id] || [];
          const canUpdate = hasPermission('reports', 'update', report.id);
          const primary = components[0] || null;
          return (
            <div
              key={report.id}
              className="h-full min-h-0"
              onMouseDownCapture={beginDeferredDrag}
              onClickCapture={(event) => {
                if (!dragMovedRef.current) return;
                dragMovedRef.current = false;
                event.preventDefault();
                event.stopPropagation();
              }}
            >
              <Card className={`flex h-full min-h-0 flex-col overflow-hidden ${canDrag ? 'cursor-move select-none' : ''}`}>
                <div className="flex items-center gap-2 border-b px-3 py-2">
                  {editingNameId === report.id ? (
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      <Input
                        value={draftName}
                        onChange={(event) => setDraftName(event.target.value)}
                        className="h-8"
                        autoFocus
                        onFocus={(event) => event.currentTarget.select()}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') void saveRename(report.id);
                          if (event.key === 'Escape') setEditingNameId(null);
                        }}
                      />
                      <Button type="button" size="sm" className="size-8 p-0" onClick={() => void saveRename(report.id)}>
                        <Check className="icon-md" />
                      </Button>
                      <Button type="button" size="sm" variant="outline" className="size-8 p-0" onClick={() => setEditingNameId(null)}>
                        <X className="icon-md" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      <h2 className="truncate text-sm font-semibold">{report.name}</h2>
                      {canUpdate && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-7 p-0"
                          title="Rename report"
                          onClick={() => startRename(report)}
                        >
                          <Edit2 className="icon-md text-module-reports" />
                        </Button>
                      )}
                    </div>
                  )}
                  {hasPermission('reports', 'read', report.id) && (
                    <ShareLinkButton
                      assetType="report"
                      assetId={report.id}
                      assetName={report.name}
                      variant="outline"
                      size="sm"
                      className="h-8 w-8 p-0"
                    />
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    onClick={() => openConfigure(report.id, primary)}
                  >
                    <Settings className="icon-md mr-1 text-module-overview" />
                    Configure
                  </Button>
                  {isEditing && onDeleteReport && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="size-8 p-0"
                      title="Delete report"
                      onClick={() => onDeleteReport(report.id, report.name)}
                    >
                      <Trash2 className="icon-md text-module-compliance" />
                    </Button>
                  )}
                </div>
                <div className="min-h-0 flex-1 overflow-hidden p-2">
                  {components.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                      No chart or table yet. Use Configure to add one.
                    </div>
                  ) : (
                    <div className="flex h-full min-h-0 flex-col gap-2">
                      {components.map((component) => (
                        <div key={component.id} className="min-h-0 flex-1">
                          <ReportVisual component={component} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            </div>
          );
        })}
      </ResponsiveGridLayout>

      <ComponentConfigDialog
        open={Boolean(configTarget)}
        onOpenChange={(open) => {
          if (!open) setConfigTarget(null);
        }}
        componentType={configTarget?.component?.type || 'chart'}
        initialConfig={configTarget?.component?.config}
        onSave={(payload) => void saveConfiguration(payload)}
      />
    </div>
  );
});
