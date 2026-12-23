import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Users,
} from 'lucide-react';
import { useFormSubmissionData } from '@/hooks/useFormSubmissionData';
import { isSystemStatusField } from '@/lib/systemStatusField';
import { InsightChartCard } from '@/components/submissions/InsightChartCard';
import { TableCellSubmissionsDialog } from '@/components/reports/TableCellSubmissionsDialog';
import {
  INSIGHT_BUILTIN_CARDS,
  INSIGHT_MAX_CARDS,
  INSIGHT_MAX_COLS,
  INSIGHT_MAX_ROWS,
  INSIGHT_ROW_GAP,
  INSIGHT_ROW_HEIGHT,
} from '@/components/submissions/FormWorkspaceCharts';
import type { FormField } from '@/types/form';

interface FormRecordsDashboardProps {
  formId: string;
  formName?: string;
  fields: FormField[];
  extraCharts?: ReactNode;
  extraChartCount?: number;
}

function chartBandStyle(itemCount: number): CSSProperties {
  const count = Math.min(Math.max(itemCount, 1), INSIGHT_MAX_CARDS);
  const rows = count > INSIGHT_MAX_COLS ? INSIGHT_MAX_ROWS : 1;
  const cols = Math.min(INSIGHT_MAX_COLS, Math.max(1, Math.ceil(count / rows)));
  return {
    display: 'grid',
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${rows}, ${INSIGHT_ROW_HEIGHT}px)`,
    height: rows * INSIGHT_ROW_HEIGHT + (rows - 1) * INSIGHT_ROW_GAP,
    gap: INSIGHT_ROW_GAP,
  };
}

const DONUT_COLORS = ['#f43f5e', '#f97316', '#3b82f6', '#06b6d4', '#22c55e', '#8b5cf6', '#64748b'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DONUT_RADIUS = 36;
const DONUT_STROKE = 12;

function MixDonut({
  data,
  colors,
  onSliceClick,
}: {
  data: { name: string; value: number }[];
  colors: string[];
  onSliceClick?: (name: string) => void;
}) {
  const total = data.reduce((sum, entry) => sum + entry.value, 0) || 1;
  const circumference = 2 * Math.PI * DONUT_RADIUS;
  const gap = data.length > 1 ? Math.min(6, circumference * 0.02) : 0;
  let offset = 0;

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid meet"
      className={`h-full w-full ${onSliceClick ? 'cursor-pointer' : ''}`}
      role="img"
      aria-hidden={!onSliceClick}
    >
      {data.length === 1 ? (
        <circle
          cx="50"
          cy="50"
          r={DONUT_RADIUS}
          fill="none"
          stroke={colors[0]}
          strokeWidth={DONUT_STROKE}
          className={onSliceClick ? 'cursor-pointer' : undefined}
          onClick={() => onSliceClick?.(data[0].name)}
        >
          <title>{`${data[0].name}: ${data[0].value}`}</title>
        </circle>
      ) : (
        data.map((entry, index) => {
          const slice = Math.max((entry.value / total) * circumference - gap, 0);
          const circle = (
            <circle
              key={entry.name}
              cx="50"
              cy="50"
              r={DONUT_RADIUS}
              fill="none"
              stroke={colors[index % colors.length]}
              strokeWidth={DONUT_STROKE}
              strokeDasharray={`${slice} ${Math.max(circumference - slice, 0)}`}
              strokeDashoffset={-offset}
              strokeLinecap="butt"
              transform="rotate(-90 50 50)"
              className={onSliceClick ? 'cursor-pointer' : undefined}
              onClick={() => onSliceClick?.(entry.name)}
            >
              <title>{`${entry.name}: ${entry.value}`}</title>
            </circle>
          );
          offset += slice + gap;
          return circle;
        })
      )}
    </svg>
  );
}

function fieldType(field: FormField) {
  return ((field as any).field_type || field.type || '').toLowerCase();
}

function optionLabel(field: FormField, raw: unknown) {
  const value = raw == null ? '' : String(raw);
  const options = field.options || [];
  const match = options.find((opt) => opt.value === value || opt.label === value);
  return match?.label || match?.value || value || 'Unset';
}

function cellValue(data: Record<string, any>, fieldId: string) {
  const value = data?.[fieldId];
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value.label || value.value || value.name || '';
  }
  return value;
}

export function FormRecordsDashboard({ formId, formName, fields, extraCharts, extraChartCount = 0 }: FormRecordsDashboardProps) {
  const { submissions, loading } = useFormSubmissionData(formId);
  const [recordsDialog, setRecordsDialog] = useState<{
    open: boolean;
    dimensionField: string;
    dimensionValue: string;
    dimensionLabel: string;
    linkedIds?: string[];
  }>({ open: false, dimensionField: '', dimensionValue: '', dimensionLabel: '' });

  const fieldLabels = useMemo(
    () => Object.fromEntries(fields.map((field) => [field.id, field.label || field.id])),
    [fields],
  );
  const displayFields = useMemo(() => fields.slice(0, 8).map((field) => field.id), [fields]);

  const categoryField = useMemo(() => {
    const status = fields.find((field) => isSystemStatusField(field));
    if (status) return status;
    const select = fields.find((field) => ['select', 'radio', 'dynamic-dropdown'].includes(fieldType(field)));
    if (select) return select;
    return fields.find((field) => ['text', 'number'].includes(fieldType(field)));
  }, [fields]);

  const stats = useMemo(() => {
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const thisMonth = submissions.filter((row) => (row.submitted_at || '').startsWith(monthKey)).length;
    const uniqueUsers = new Set(submissions.map((row) => row.submitted_by).filter(Boolean)).size;

    const buckets = new Map<string, number>();
    const inferredKey = !categoryField && submissions[0]?.submission_data
      ? Object.keys(submissions[0].submission_data).find((key) => {
        const value = cellValue(submissions[0].submission_data || {}, key);
        return value != null && String(value).trim() !== '';
      })
      : null;
    const groupFieldId = categoryField?.id || inferredKey;
    if (groupFieldId) {
      for (const row of submissions) {
        const label = categoryField
          ? optionLabel(categoryField, cellValue(row.submission_data || {}, groupFieldId))
          : String(cellValue(row.submission_data || {}, groupFieldId) || 'Unset');
        buckets.set(label, (buckets.get(label) || 0) + 1);
      }
    }
    const breakdown = [...buckets.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    const trendMap = new Map<string, number>();
    for (let i = 5; i >= 0; i -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      trendMap.set(key, 0);
    }
    for (const row of submissions) {
      const key = (row.submitted_at || '').slice(0, 7);
      if (trendMap.has(key)) trendMap.set(key, (trendMap.get(key) || 0) + 1);
    }
    const trend = [...trendMap.entries()].map(([key, value]) => {
      const month = Number(key.slice(5, 7)) - 1;
      return { name: MONTH_LABELS[month] || key, value, key };
    });

    const latest = submissions[0]?.submitted_at
      ? new Date(submissions[0].submitted_at).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
      : '—';

    return { thisMonth, uniqueUsers, breakdown, trend, latest };
  }, [submissions, categoryField]);

  const total = submissions.length;
  const kpis = [
    { label: 'Total records', value: total.toLocaleString(), hint: formName || 'All submissions', Icon: Activity, tone: 'bg-blue-50 text-blue-600' },
    { label: 'This month', value: stats.thisMonth.toLocaleString(), hint: 'New in the current month', Icon: AlertTriangle, tone: 'bg-amber-50 text-amber-600' },
    { label: 'Contributors', value: stats.uniqueUsers.toLocaleString(), hint: 'Unique submitters', Icon: Users, tone: 'bg-emerald-50 text-emerald-600' },
    {
      label: categoryField ? categoryField.label : 'Top value',
      value: (stats.breakdown[0]?.name || '—'),
      hint: stats.breakdown[0] ? `${stats.breakdown[0].value} records` : 'No grouping field',
      Icon: CheckCircle2,
      tone: 'bg-rose-50 text-rose-600',
    },
    { label: 'Last updated', value: stats.latest, hint: 'Most recent submission', Icon: CalendarDays, tone: 'bg-sky-50 text-sky-600' },
  ];

  const donutData = stats.breakdown.length > 0
    ? stats.breakdown
    : [{ name: total > 0 ? 'Records' : 'No records', value: Math.max(total, 1) }];
  const trendMax = Math.max(4, ...stats.trend.map((row) => row.value));

  const chartCount = Math.min(INSIGHT_BUILTIN_CARDS + extraChartCount, INSIGHT_MAX_CARDS);

  const openCategoryRecords = (name: string) => {
    if (!name || name === 'No records') return;
    if (categoryField) {
      setRecordsDialog({
        open: true,
        dimensionField: categoryField.id,
        dimensionValue: name,
        dimensionLabel: categoryField.label || 'Category',
      });
      return;
    }
    const ids = submissions
      .filter((row) => {
        const data = row.submission_data || {};
        const key = Object.keys(data)[0];
        return key ? String(cellValue(data, key) || 'Unset') === name : false;
      })
      .map((row) => row.id);
    setRecordsDialog({
      open: true,
      dimensionField: '',
      dimensionValue: name,
      dimensionLabel: fields[0]?.label || 'Value',
      linkedIds: ids.length > 0 ? ids : ['__none__'],
    });
  };

  const openMonthRecords = (monthKey: string, label: string) => {
    if (!monthKey) return;
    const ids = submissions
      .filter((row) => (row.submitted_at || '').startsWith(monthKey))
      .map((row) => row.id);
    setRecordsDialog({
      open: true,
      dimensionField: '',
      dimensionValue: label,
      dimensionLabel: 'Month',
      linkedIds: ids.length > 0 ? ids : ['__none__'],
    });
  };

  return (
    <section className="flex flex-col gap-2 min-h-0">
      <div className="flex items-baseline justify-between gap-3 px-0.5 shrink-0">
        <h2 className="text-[15px] font-semibold tracking-tight text-foreground truncate">
          {formName ? `${formName} insights` : 'Record insights'}
          {loading ? <span className="text-xs font-normal text-muted-foreground"> · loading…</span> : null}
        </h2>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2 shrink-0">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-border/60 bg-white px-3 py-2 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] flex items-center gap-2.5 min-h-[58px]"
          >
            <div className={`h-8 w-8 rounded-full flex items-center justify-center shrink-0 ${kpi.tone}`}>
              <kpi.Icon className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                {kpi.label}
              </div>
              <div className="text-[18px] leading-tight font-bold text-foreground truncate">
                {kpi.value}
              </div>
              <div className="text-[10px] text-muted-foreground truncate">{kpi.hint}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="submissions-chart-band min-h-0 overflow-hidden" style={chartBandStyle(chartCount)}>
        <InsightChartCard
          title={categoryField ? `${categoryField.label} distribution` : 'Record mix'}
          description={`Breakdown of ${total.toLocaleString()} records · click to view records`}
        >
          {(expanded) => (
            <div className="h-full min-h-0 flex items-center gap-3 overflow-hidden">
              <div className="relative h-full aspect-square max-h-full shrink-0">
                <MixDonut data={donutData} colors={DONUT_COLORS} onSliceClick={openCategoryRecords} />
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <div className={`${expanded ? 'text-2xl' : 'text-base'} font-bold tabular-nums`}>{total.toLocaleString()}</div>
                  <div className="text-[9px] uppercase tracking-wide text-muted-foreground">Total</div>
                </div>
              </div>
              <ul className={`flex-1 min-w-0 ${expanded ? 'space-y-2' : 'space-y-1'}`}>
                {donutData.slice(0, expanded ? 12 : 4).map((entry, index) => {
                  const pct = total > 0 ? Math.round((entry.value / total) * 100) : 0;
                  return (
                    <li key={entry.name}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 text-xs text-left rounded-md px-0.5 py-0.5 hover:bg-muted/60 cursor-pointer"
                        onClick={() => openCategoryRecords(entry.name)}
                      >
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: DONUT_COLORS[index % DONUT_COLORS.length] }}
                        />
                        <span className="truncate flex-1">{entry.name}</span>
                        <span className="tabular-nums text-muted-foreground">{entry.value.toLocaleString()} ({pct}%)</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </InsightChartCard>

        <InsightChartCard title="Records by month" description="Last 6 months of submissions · click a bar to view records">
          {(expanded) => (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.trend} barSize={expanded ? 36 : 22} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis hide={!expanded} domain={[0, trendMax]} width={expanded ? 28 : 0} />
                <Tooltip />
                <Bar
                  dataKey="value"
                  radius={[6, 6, 0, 0]}
                  fill="#3b82f6"
                  cursor="pointer"
                  onClick={(data) => {
                    const payload = (data as { payload?: { key?: string; name?: string } })?.payload || data;
                    if (payload?.key) openMonthRecords(payload.key, payload.name || payload.key);
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </InsightChartCard>

        <InsightChartCard
          title={categoryField ? `${categoryField.label} funnel` : 'Record funnel'}
          description="Share of records in each group · click a row to view records"
        >
          {(expanded) => (
            <div className="h-full min-h-0 overflow-auto space-y-1.5 pr-1">
              {(stats.breakdown.length > 0 ? stats.breakdown : [{ name: total > 0 ? 'Records' : 'No records', value: total }]).slice(0, expanded ? 12 : 4).map((entry, index) => {
                const pct = total > 0 ? Math.round((entry.value / total) * 100) : 0;
                return (
                  <button
                    type="button"
                    key={entry.name}
                    className="w-full text-left rounded-md px-0.5 py-0.5 hover:bg-muted/60 cursor-pointer"
                    onClick={() => openCategoryRecords(entry.name)}
                  >
                    <div className="flex items-center justify-between text-xs mb-0.5">
                      <span className="truncate font-medium">{index + 1}. {entry.name}</span>
                      <span className="tabular-nums text-muted-foreground">{entry.value.toLocaleString()} ({pct}%)</span>
                    </div>
                    <div className={`${expanded ? 'h-2.5' : 'h-1.5'} rounded-full bg-slate-100 overflow-hidden`}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(pct, entry.value > 0 ? 6 : 0)}%`,
                          backgroundColor: DONUT_COLORS[index % DONUT_COLORS.length],
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </InsightChartCard>

        {extraCharts}
      </div>

      <TableCellSubmissionsDialog
        open={recordsDialog.open}
        onOpenChange={(open) => setRecordsDialog((current) => ({ ...current, open }))}
        formId={formId}
        dimensionField={recordsDialog.dimensionField}
        dimensionValue={recordsDialog.dimensionValue}
        dimensionLabel={recordsDialog.dimensionLabel}
        displayFields={displayFields}
        fieldLabels={fieldLabels}
        crossRefTargetFormId={recordsDialog.linkedIds ? formId : undefined}
        crossRefLinkedIds={recordsDialog.linkedIds}
      />
    </section>
  );
}
