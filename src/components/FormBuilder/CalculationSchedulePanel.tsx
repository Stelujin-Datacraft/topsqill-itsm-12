/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, Loader2, Play } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { backend as supabase } from '@/services/api';
import type { Form } from '@/types/form';
import { CalculationNotes, CalculationSequence, useCalculationReview } from '@/components/query/CalculationSequence';
import { Choice, formatDate, humanize, WorkflowFilterEditor } from '@/components/workflows/automation/common';
import { defaultSchedule, readSchedule, validateCalculationSchedule, type CalculationSchedule } from '@/lib/calculations/core/schedule';
import { validateWorkflowFilter } from '@/lib/workflow-filters';

async function calculationsApi(operation: string, body: Record<string, any>) {
  const { data, error } = await supabase.functions.invoke('form-calculations', { body: { ...body, operation } });
  if (error) throw new Error(error.message || 'Calculation request failed');
  if (!data) throw new Error('The calculation service returned no response');
  if ((data as any).success === false) throw new Error((data as any).error || 'Calculation request failed');
  return data as any;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SOURCES: Record<string, string> = { schedule: 'Scheduled', daily: 'Daily refresh', manual: 'Run now' };

export function CalculationSchedulePanel({ form, onChange }: { form: Form; onChange: (schedule: CalculationSchedule) => void }) {
  const review = useCalculationReview(form.id, form.fields);
  const saved = form.layout?.calculationSchedule;
  const schedule = useMemo(() => (saved ? readSchedule(form.layout, form.id) : defaultSchedule(form.id, Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')), [saved, form.layout, form.id]);
  const set = (patch: Partial<CalculationSchedule>) => onChange({ ...schedule, ...patch });
  const [status, setStatus] = useState<any>(null);
  const [statusError, setStatusError] = useState('');
  const [starting, setStarting] = useState(false);
  const hasCalculations = !!review && (review.plan.steps.length > 0 || review.plan.cycles.length > 0);

  const load = useCallback(async () => {
    try { setStatus(await calculationsApi('status', { formId: form.id })); setStatusError(''); }
    catch (err) { setStatusError(err instanceof Error ? err.message : String(err)); }
  }, [form.id]);

  useEffect(() => { if (hasCalculations) void load(); }, [hasCalculations, load, form.updatedAt]);
  useEffect(() => {
    if (!status?.running) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [status?.running, load]);

  const timezones = useMemo(() => {
    const supported = (Intl as any).supportedValuesOf?.('timeZone') as string[] | undefined;
    const list = new Set(['UTC', ...(supported || ['Asia/Kolkata', 'Europe/London', 'America/New_York']), schedule.timezone]);
    return [...list].sort().map(tz => ({ value: tz, label: tz === 'Asia/Calcutta' ? 'Asia/Kolkata (India)' : tz.replace(/_/g, ' ') }));
  }, [schedule.timezone]);

  const filterFields = useMemo(() => (form.fields || []).map(f => ({ id: f.id, label: f.label, field_type: f.type, options: f.options, custom_config: f.customConfig })), [form.fields]);

  if (!hasCalculations) return null;

  let invalid = '';
  try { validateCalculationSchedule(schedule); validateWorkflowFilter(schedule.filter as any); }
  catch (err) { invalid = err instanceof Error ? err.message : String(err); }

  const runNow = async () => {
    setStarting(true);
    try {
      await calculationsApi('run', { formId: form.id, schedule });
      toast.success('Calculations started in the background');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally { setStarting(false); }
  };

  const hasDates = review!.plan.steps.some(s => s.info.usesDate);
  const dailyCount = review!.plan.steps.filter(s => s.dailyRefresh).length;

  return (
    <Card data-testid="calculation-schedule">
      <CardHeader className="pb-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><Calculator className="h-4 w-4 text-module-query" />Calculations</h2>
        <p className="text-xs text-muted-foreground">Calculations run in this order whenever their inputs change.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <CalculationNotes review={review} />
        <CalculationSequence review={review} />

        <div className="flex items-center justify-between gap-3 border-t pt-4">
          <div>
            <Label className="text-sm">Scheduled recalculation</Label>
            <p className="text-xs text-muted-foreground">Recalculate every record of this form in the background.</p>
          </div>
          <Switch aria-label="Scheduled recalculation" checked={schedule.enabled} onCheckedChange={enabled => set({ enabled })} />
        </div>

        {schedule.enabled && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Choice label="Frequency" value={schedule.frequency} onChange={v => set({ frequency: v as CalculationSchedule['frequency'] })}
              options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} />
            {schedule.frequency === 'weekly' && (
              <Choice label="Day of week" value={schedule.dayOfWeek ?? 0} onChange={v => set({ dayOfWeek: Number(v) })} options={DAYS.map((d, i) => ({ value: i, label: d }))} />
            )}
            {schedule.frequency === 'monthly' && (
              <Choice label="Day of month" value={schedule.dayOfMonth ?? 1} onChange={v => set({ dayOfMonth: Number(v) })}
                options={Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))} />
            )}
            <div className="space-y-1">
              <Label htmlFor="calc-time" className="text-xs font-medium">Time</Label>
              <Input id="calc-time" type="time" className="h-9" value={schedule.time} onChange={e => set({ time: e.target.value })} />
            </div>
          </div>
        )}
        {!schedule.enabled && dailyCount > 0 && !schedule.dateOnRead && (
          <p className="text-xs text-muted-foreground">{dailyCount} calculation{dailyCount === 1 ? '' : 's'} with Refresh Daily will run once a day overnight.</p>
        )}

        <Choice label="Time zone" value={schedule.timezone} onChange={timezone => set({ timezone })} options={timezones} className="max-w-xs" />
        <p className="-mt-2 text-xs text-muted-foreground">Used for schedules and for TODAY() in this form's calculations.</p>

        {hasDates && (
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label className="text-sm">Calculate dates when opened</Label>
              <p className="text-xs text-muted-foreground">For very large forms: skip the daily background refresh and calculate date values when a record is opened.</p>
            </div>
            <Switch aria-label="Calculate dates when opened" checked={!!schedule.dateOnRead} onCheckedChange={dateOnRead => set({ dateOnRead })} />
          </div>
        )}

        <div className="space-y-2">
          <Label className="text-sm">Only include records that match (optional)</Label>
          <WorkflowFilterEditor value={schedule.filter as any} fields={filterFields} onChange={filter => set({ filter })} />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <Label className="text-sm">Trigger workflows</Label>
            <p className="text-xs text-muted-foreground">Start this form's workflows for records whose values change.</p>
          </div>
          <Switch aria-label="Trigger workflows" checked={!!schedule.triggerWorkflows} onCheckedChange={triggerWorkflows => set({ triggerWorkflows })} />
        </div>

        {invalid && <p className="text-xs text-destructive">{invalid}</p>}

        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <Button type="button" size="sm" variant="outline" onClick={runNow} disabled={starting || !!status?.running || !!invalid}>
            {starting || status?.running ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
            {status?.running ? 'Running' : 'Run now'}
          </Button>
          {status?.nextRunAt && <span className="text-xs text-muted-foreground">Next run: {formatDate(status.nextRunAt)}</span>}
          <span className="text-xs text-muted-foreground">Save the form to apply schedule changes.</span>
        </div>
        {statusError && <p className="text-xs text-muted-foreground">{statusError}</p>}

        {status?.runs?.length > 0 && (
          <div className="space-y-2" aria-label="Calculation run history">
            <Label className="text-sm">Recent runs</Label>
            {status.runs.slice(0, 5).map((r: any) => (
              <div key={r.id} className="rounded border px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={r.status === 'failed' ? 'destructive' : 'secondary'}>{humanize(r.status)}</Badge>
                  <span>{SOURCES[r.source] || r.source}</span>
                  <span className="text-muted-foreground">{formatDate(r.started_at)}</span>
                  <span className="ml-auto">{r.updated} updated of {r.processed}{r.failed ? `, ${r.failed} failed` : ''}</span>
                </div>
                {r.errors?.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-destructive">{r.errors.slice(0, 5).map((e: string, i: number) => <li key={i}>{e}</li>)}</ul>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
