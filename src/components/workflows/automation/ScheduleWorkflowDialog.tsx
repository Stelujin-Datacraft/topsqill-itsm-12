import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { nextScheduleRun, WorkflowSchedule } from '@/lib/workflow-schedule';
import { WorkflowFilter } from '@/lib/workflow-filters';
import { Choice, humanize, workflowApi } from './common';
import { defaultSchedule, ScheduleTriggerConfig, validateScheduleConfig } from './ScheduleTriggerConfig';

export interface ScheduleInitial {
  workflowId?: string;
  startNodeId?: string;
}

interface ScheduleConfig {
  triggerFormId?: string;
  triggerFormName?: string;
  schedule?: WorkflowSchedule;
  scheduleRunMode?: 'records' | 'once';
  scheduleFilter?: WorkflowFilter;
}

interface LoadedSchedule {
  startNodeId: string;
  existing: boolean;
  triggerType: string;
  formLocked: boolean;
  workflowStatus: string;
  config: ScheduleConfig;
}

export function ScheduleWorkflowDialog({ initial, workflows, projectId, onClose, onDone }: {
  initial: ScheduleInitial;
  workflows: Array<{ id: string; name: string; status?: string }>;
  projectId: string;
  onClose: () => void;
  onDone: (existing: boolean) => void;
}) {
  const [workflowId, setWorkflowId] = useState(initial.workflowId || '');
  const [loaded, setLoaded] = useState<LoadedSchedule | null>(null);
  const [config, setConfig] = useState<(ScheduleConfig & { schedule: WorkflowSchedule }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoaded(null);
    setConfig(null);
    setError('');
    if (!workflowId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    workflowApi<LoadedSchedule>('schedule', {
      workflowId,
      action: 'get',
      startNodeId: workflowId === initial.workflowId ? initial.startNodeId : undefined,
    }).then(result => {
      if (cancelled) return;
      setLoaded(result);
      setConfig({
        ...result.config,
        schedule: result.config.schedule || defaultSchedule(),
        scheduleRunMode: result.config.scheduleRunMode || (result.config.triggerFormId ? 'records' : 'once'),
      });
    }).catch(e => {
      if (!cancelled) setError(e instanceof Error ? e.message : String(e));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [workflowId, initial.workflowId, initial.startNodeId]);

  const save = async () => {
    if (!loaded || !config) return;
    const invalid = validateScheduleConfig(config)
      || (nextScheduleRun(config.schedule) ? null : 'This schedule has no upcoming runs. Choose a future date.');
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await workflowApi('schedule', { workflowId, startNodeId: loaded.startNodeId, action: 'save', config });
      onDone(loaded.existing);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent className="w-[96vw] max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{loaded?.existing ? 'Edit schedule' : 'Schedule workflow'}</DialogTitle>
          <DialogDescription>Choose when this workflow should run automatically.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Choice label="Workflow to schedule" value={workflowId} onChange={setWorkflowId} placeholder="Select a workflow"
            disabled={saving || Boolean(initial.startNodeId)}
            options={workflows.map(w => ({ value: w.id, label: w.status && w.status !== 'active' ? `${w.name} (${humanize(w.status)})` : w.name }))} />

          {loading && <div className="py-6 text-center"><Loader2 className="inline h-6 w-6 animate-spin text-muted-foreground" /></div>}

          {loaded && config && (
            <>
              {loaded.triggerType !== 'schedule' && (
                <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
                  This schedule runs in addition to the workflow's current trigger: {humanize(loaded.triggerType)}.
                </p>
              )}
              <ScheduleTriggerConfig config={config} projectId={projectId} lockForm={loaded.formLocked}
                onChange={next => { setConfig(next); setError(''); }}
                note={loaded.workflowStatus === 'active'
                  ? 'The schedule starts as soon as you save it.'
                  : `This workflow is ${loaded.workflowStatus}. The schedule will start once the workflow is activated.`} />
            </>
          )}

          {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving || loading || !config}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
