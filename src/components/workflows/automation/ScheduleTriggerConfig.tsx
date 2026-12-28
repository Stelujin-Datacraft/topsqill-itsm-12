import React, { useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormSelector } from '../FormSelector';
import { describeSchedule, nextScheduleRun, SCHEDULE_FREQUENCIES, validateSchedule, WorkflowSchedule } from '@/lib/workflow-schedule';
import { validateWorkflowFilter } from '@/lib/workflow-filters';
import { Choice, formatDate, useFormFieldList, WorkflowFilterEditor } from './common';

export function defaultSchedule(): WorkflowSchedule {
  return {
    frequency: 'daily',
    time: '09:00',
    interval: 1,
    minute: 0,
    dayOfMonth: 1,
    month: 1,
    quarterMonth: 1,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
}

export function validateScheduleConfig(c: any): string | null {
  try {
    validateSchedule(c.schedule);
    if (c.schedule.frequency === 'once' && !nextScheduleRun(c.schedule)) {
      return 'Select a future date and time for the schedule';
    }
    if (c.scheduleRunMode !== 'once') {
      if (!(c.triggerFormId || c.formId || c.sourceFormId)) return 'Select a form, or choose to run the workflow once without a record';
      validateWorkflowFilter(c.scheduleFilter);
    }
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function ScheduleTriggerConfig({ config, onChange, projectId, lockForm = false, note }: {
  config: any;
  onChange: (config: any) => void;
  projectId?: string;
  lockForm?: boolean;
  note?: string;
}) {
  const schedule: WorkflowSchedule = config.schedule || defaultSchedule();
  const formId = config.triggerFormId || config.formId || config.sourceFormId || '';
  const mode = config.scheduleRunMode || (formId ? 'records' : 'once');
  const fields = useFormFieldList(formId);
  const set = (patch: Partial<WorkflowSchedule>) => onChange({ ...config, schedule: { ...schedule, ...patch } });
  const timezones = useMemo(() => {
    const supported = (Intl as any).supportedValuesOf?.('timeZone') as string[] | undefined;
    const list = new Set(['UTC', ...(supported || ['Asia/Kolkata', 'Asia/Calcutta', 'Europe/London', 'America/New_York'])]);
    if (schedule.timezone) list.add(schedule.timezone);
    return [...list].sort().map(tz => ({ value: tz, label: tz === 'Asia/Calcutta' ? 'Asia/Kolkata (India)' : tz.replace(/_/g, ' ') }));
  }, [schedule.timezone]);

  const preview = useMemo(() => {
    try {
      const runs: Date[] = [];
      let after = new Date();
      for (let i = 0; i < 3; i++) {
        const next = nextScheduleRun(schedule, after);
        if (!next) break;
        runs.push(next);
        after = next;
      }
      return { runs, error: '' };
    } catch (e) {
      return { runs: [] as Date[], error: e instanceof Error ? e.message : String(e) };
    }
  }, [config.schedule]); // eslint-disable-line react-hooks/exhaustive-deps

  const f = schedule.frequency;
  return (
    <div className="space-y-4">
      <Choice label="Frequency" value={f} options={SCHEDULE_FREQUENCIES}
        onChange={v => set({ frequency: v as WorkflowSchedule['frequency'], interval: 1 })} />

      {(f === 'minutely' || f === 'hourly') && (
        <div className="space-y-1">
          <Label htmlFor="schedule-interval" className="text-xs">Repeat every ({f === 'minutely' ? 'minutes' : 'hours'})</Label>
          <Input id="schedule-interval" type="number" min={1} max={f === 'minutely' ? 1440 : 168}
            value={schedule.interval ?? 1} onChange={e => set({ interval: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </div>
      )}
      {f === 'hourly' && (
        <div className="space-y-1">
          <Label htmlFor="schedule-minute" className="text-xs">Minute of the hour</Label>
          <Input id="schedule-minute" type="number" min={0} max={59} value={schedule.minute ?? 0}
            onChange={e => set({ minute: Number(e.target.value) })} />
        </div>
      )}
      {f === 'once' && (
        <div className="space-y-1">
          <Label htmlFor="schedule-date" className="text-xs">Date</Label>
          <Input id="schedule-date" type="date" value={schedule.date || ''} onChange={e => set({ date: e.target.value })} />
        </div>
      )}
      {f === 'annually' && (
        <Choice label="Month" value={schedule.month ?? 1} onChange={v => set({ month: Number(v) })}
          options={months.map((m, i) => ({ value: i + 1, label: m }))} />
      )}
      {f === 'quarterly' && (
        <Choice label="Month of each quarter" value={schedule.quarterMonth ?? 1} onChange={v => set({ quarterMonth: Number(v) })}
          options={[
            { value: 1, label: 'First month (Jan, Apr, Jul, Oct)' },
            { value: 2, label: 'Second month (Feb, May, Aug, Nov)' },
            { value: 3, label: 'Third month (Mar, Jun, Sep, Dec)' },
          ]} />
      )}
      {['monthly', 'quarterly', 'annually'].includes(f) && (
        <Choice label="Day of month" value={schedule.dayOfMonth ?? 1} onChange={v => set({ dayOfMonth: Number(v) })}
          options={[
            ...Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: String(i + 1) })),
            { value: -1, label: 'Last day of the month' },
          ]} />
      )}
      {!['minutely', 'hourly'].includes(f) && (
        <div className="space-y-1">
          <Label htmlFor="schedule-time" className="text-xs">Time</Label>
          <Input id="schedule-time" type="time" value={schedule.time || '09:00'} onChange={e => set({ time: e.target.value })} />
        </div>
      )}
      <Choice label="Time zone" value={schedule.timezone || 'UTC'} onChange={v => set({ timezone: v })} options={timezones} />

      {f !== 'once' && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="schedule-start" className="text-xs">Start date (optional)</Label>
            <Input id="schedule-start" type="date" value={schedule.startDate || ''} onChange={e => set({ startDate: e.target.value || undefined })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="schedule-end" className="text-xs">End date (optional)</Label>
            <Input id="schedule-end" type="date" value={schedule.endDate || ''} onChange={e => set({ endDate: e.target.value || undefined })} />
          </div>
        </div>
      )}

      <div className="rounded-md border bg-blue-50 p-3 text-xs text-blue-800 space-y-1">
        {preview.error ? <p role="alert" className="text-destructive">{preview.error}</p> : (
          <>
            <p className="font-medium">{describeSchedule(schedule)}</p>
            {preview.runs.length ? (
              <>
                <p>Next runs (your local time):</p>
                <ul className="list-disc pl-4">{preview.runs.map(r => <li key={r.getTime()}>{formatDate(r.toISOString())}</li>)}</ul>
              </>
            ) : <p>No upcoming runs.</p>}
          </>
        )}
      </div>

      <Choice label="Scheduled execution" value={mode}
        onChange={v => onChange({ ...config, schedule, scheduleRunMode: v })}
        options={[
          { value: 'records', label: 'Run for each matching record' },
          { value: 'once', label: 'Run once without a record' },
        ]} />
      {mode === 'records' && (
        <>
          <div className="space-y-1">
            <Label className="text-xs">Form</Label>
            {lockForm ? (
              <p className="rounded-md border bg-muted/40 px-2 py-2 text-sm">{config.triggerFormName || 'Workflow form'}</p>
            ) : (
              <FormSelector value={formId} projectId={projectId} placeholder="Select a form"
                onValueChange={(id, name) => onChange({
                  ...config, schedule, scheduleRunMode: 'records',
                  triggerFormId: id, formId: id, sourceFormId: id, triggerFormName: name,
                  scheduleFilter: { conditions: [], logic: '' },
                })} />
            )}
          </div>
          {formId && (
            <div className="space-y-2">
              <Label className="text-xs">Record filters</Label>
              <WorkflowFilterEditor value={config.scheduleFilter} fields={fields}
                onChange={scheduleFilter => onChange({ ...config, schedule, scheduleFilter })} />
            </div>
          )}
        </>
      )}
      <p className="text-xs text-muted-foreground">{note || 'Save and activate the workflow to start its schedule.'}</p>
    </div>
  );
}
