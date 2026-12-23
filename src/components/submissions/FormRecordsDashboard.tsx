import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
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
import type { FormField } from '@/types/form';

interface FormRecordsDashboardProps {
  formId: string;
  formName?: string;
  fields: FormField[];
}

const DONUT_COLORS = ['#f43f5e', '#f97316', '#3b82f6', '#06b6d4', '#22c55e', '#8b5cf6', '#64748b'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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

export function FormRecordsDashboard({ formId, formName, fields }: FormRecordsDashboardProps) {
  const { submissions, loading } = useFormSubmissionData(formId);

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
      return { name: MONTH_LABELS[month] || key, value };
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

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-foreground truncate">
            {formName ? `${formName} insights` : 'Record insights'}
          </h2>
          <p className="text-xs text-muted-foreground">
            Default live summary of submissions on this form
            {loading ? ' · loading…' : ''}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-border/60 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] flex items-start gap-3 min-h-[88px]"
          >
            <div className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${kpi.tone}`}>
              <kpi.Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                {kpi.label}
              </div>
              <div className="text-[22px] leading-tight font-bold text-foreground mt-1 truncate">
                {kpi.value}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1 truncate">{kpi.hint}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        <article className="rounded-2xl border border-border/60 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] min-h-[180px] h-[260px] max-h-[70vh] resize-y overflow-auto flex flex-col">
          <header className="mb-2">
            <h3 className="text-sm font-semibold">{categoryField ? `${categoryField.label} distribution` : 'Record mix'}</h3>
            <p className="text-xs text-muted-foreground">Breakdown of {total.toLocaleString()} records</p>
          </header>
          <div className="flex-1 min-h-[200px] flex items-center gap-3">
            <div className="relative h-[180px] w-[180px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={78}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {donutData.map((entry, index) => (
                      <Cell key={entry.name} fill={DONUT_COLORS[index % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <div className="text-xl font-bold tabular-nums">{total.toLocaleString()}</div>
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Total</div>
              </div>
            </div>
            <ul className="flex-1 space-y-1.5 min-w-0">
              {donutData.slice(0, 6).map((entry, index) => {
                const pct = total > 0 ? Math.round((entry.value / total) * 100) : 0;
                return (
                  <li key={entry.name} className="flex items-center gap-2 text-xs">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: DONUT_COLORS[index % DONUT_COLORS.length] }}
                    />
                    <span className="truncate flex-1">{entry.name}</span>
                    <span className="tabular-nums text-muted-foreground">{entry.value.toLocaleString()} ({pct}%)</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </article>

        <article className="rounded-2xl border border-border/60 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] min-h-[180px] h-[260px] max-h-[70vh] resize-y overflow-auto flex flex-col">
          <header className="mb-2">
            <h3 className="text-sm font-semibold">Records by month</h3>
            <p className="text-xs text-muted-foreground">Last 6 months of submissions</p>
          </header>
          <div className="flex-1 min-h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.trend} barSize={28}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis hide domain={[0, trendMax]} />
                <Tooltip />
                <Bar dataKey="value" radius={[6, 6, 0, 0]} fill="#3b82f6" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="rounded-2xl border border-border/60 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] min-h-[180px] h-[260px] max-h-[70vh] resize-y overflow-auto flex flex-col">
          <header className="mb-3">
            <h3 className="text-sm font-semibold">{categoryField ? `${categoryField.label} funnel` : 'Record funnel'}</h3>
            <p className="text-xs text-muted-foreground">Share of records in each group</p>
          </header>
          <div className="flex-1 space-y-3">
            {(stats.breakdown.length > 0 ? stats.breakdown : [{ name: total > 0 ? 'Records' : 'No records', value: total }]).slice(0, 6).map((entry, index) => {
              const pct = total > 0 ? Math.round((entry.value / total) * 100) : 0;
              return (
                <div key={entry.name}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="truncate font-medium">{index + 1}. {entry.name}</span>
                    <span className="tabular-nums text-muted-foreground">{entry.value.toLocaleString()} ({pct}%)</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(pct, entry.value > 0 ? 6 : 0)}%`,
                        backgroundColor: DONUT_COLORS[index % DONUT_COLORS.length],
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </article>
      </div>
    </section>
  );
}
