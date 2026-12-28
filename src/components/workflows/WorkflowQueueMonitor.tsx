import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock, Download, History, Inbox, Loader2, Pause, Pencil, Play, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useProject } from '@/contexts/ProjectContext';
import { useToast } from '@/hooks/use-toast';
import { describeSchedule } from '@/lib/workflow-schedule';
import { Choice, duration, formatDate, humanize, SOURCE_OPTIONS, sourceLabel, StatusBadge, workflowApi } from './automation/common';
import { RestartInitial, RestartWorkflowDialog } from './automation/RestartWorkflowDialog';
import { ScheduleInitial, ScheduleWorkflowDialog } from './automation/ScheduleWorkflowDialog';
import { HistoryDetails, JobRef, WorkflowJobDetails } from './automation/WorkflowJobDetails';

const PAGE_SIZE = 50;

function Pager({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-xs text-muted-foreground">
      <span>{total ? `${page * PAGE_SIZE + 1}–${Math.min(total, (page + 1) * PAGE_SIZE)} of ${total}` : '0 results'}</span>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => onChange(page - 1)}>Previous</Button>
        <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>Next</Button>
      </div>
    </div>
  );
}

function jobStatus(item: any): string {
  if (item.execution && ['waiting', 'paused', 'running'].includes(item.execution.status)) return item.execution.status;
  if (item.execution?.status === 'cancelled' && item.status === 'completed') return 'cancelled';
  return item.status;
}

function csvCell(value: any): string {
  let s = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function WorkflowQueueMonitor() {
  const { currentProject } = useProject();
  const projectId = currentProject?.id;
  const { toast } = useToast();
  const [tab, setTab] = useState('jobs');
  const [workflowId, setWorkflowId] = useState('');
  const [status, setStatus] = useState('all');
  const [source, setSource] = useState('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [restart, setRestart] = useState<RestartInitial | null>(null);
  const [detail, setDetail] = useState<JobRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulk, setBulk] = useState<'restart' | 'cancel' | null>(null);
  const [scheduleDialog, setScheduleDialog] = useState<ScheduleInitial | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const [history, setHistory] = useState<any>({ items: [], total: 0 });
  const [historyPage, setHistoryPage] = useState(0);
  const [event, setEvent] = useState('all');
  const [historyStatus, setHistoryStatus] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [historyError, setHistoryError] = useState('');
  const sequence = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search); setPage(0); setHistoryPage(0); }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(0);
    setHistoryPage(0);
    setSelected(new Set());
  }, [workflowId, status, source, projectId]);

  useEffect(() => {
    setOverview(null);
    setWorkflowId('');
    setDetail(null);
    setRestart(null);
    setScheduleDialog(null);
    setRemoving(null);
  }, [projectId]);

  const load = useCallback(async (silent = false) => {
    if (!projectId) return;
    const id = ++sequence.current;
    if (!silent) setLoading(true);
    try {
      const result = await workflowApi('overview', { projectId, workflowId, status, source, search: query, page });
      if (id === sequence.current) {
        setOverview(result);
        setError('');
      }
    } catch (e) {
      if (id === sequence.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === sequence.current) setLoading(false);
    }
  }, [projectId, workflowId, status, source, query, page]);

  const historyParams = useCallback(() => ({
    projectId,
    workflowId,
    event,
    status: historyStatus,
    search: query,
    from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
    to: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
  }), [projectId, workflowId, event, historyStatus, query, from, to]);

  const loadHistory = useCallback(async () => {
    if (!projectId) return;
    try {
      const result = await workflowApi('history', { ...historyParams(), page: historyPage });
      setHistory(result);
      setHistoryError('');
    } catch (e) {
      setHistoryError(e instanceof Error ? e.message : String(e));
    }
  }, [projectId, historyParams, historyPage]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (tab === 'history') void loadHistory(); }, [tab, loadHistory]);
  useEffect(() => {
    const timer = setInterval(() => {
      void load(true);
      if (tab === 'history') void loadHistory();
    }, 10000);
    return () => clearInterval(timer);
  }, [load, loadHistory, tab]);

  const refresh = useCallback(() => {
    void load(true);
    if (tab === 'history') void loadHistory();
  }, [load, loadHistory, tab]);

  const items: any[] = overview?.items || [];
  const workflows: any[] = overview?.workflows || [];
  const counts = overview?.counts || {};
  const totalAll = Object.values(counts).reduce((a: number, b: any) => a + Number(b || 0), 0) as number;
  const selectedItems = items.filter(i => selected.has(i.id));

  const control = async (item: any, action: 'retry' | 'cancel') => {
    setBusy(true);
    try {
      const result = await workflowApi('control', { queueId: item.id, action });
      toast({ title: action === 'retry' ? 'Retry queued' : 'Job cancelled' });
      if (result.queueId) setDetail({ queueId: result.queueId });
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const runBulk = async () => {
    if (!bulk) return;
    setBusy(true);
    let succeeded = 0;
    const errors: string[] = [];
    const seen = new Set<string>();
    try {
      for (const item of selectedItems) {
        const key = `${item.workflow_id}:${item.submission_id || item.id}`;
        if (bulk === 'restart' && seen.has(key)) continue;
        seen.add(key);
        try {
          await workflowApi('control', { queueId: item.id, action: bulk });
          succeeded++;
        } catch (e) {
          errors.push(`${item.record?.submission_ref_id || item.workflows?.name || item.id}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      toast({
        title: bulk === 'restart' ? `${succeeded} job(s) restarted` : `${succeeded} job(s) cancelled`,
        description: errors.length ? errors.slice(0, 5).join('\n') : undefined,
        variant: errors.length ? 'destructive' : 'default',
      });
      setSelected(new Set());
      setBulk(null);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const scheduleAction = async (s: any, action: 'pause' | 'resume' | 'run' | 'remove') => {
    setBusy(true);
    try {
      const result = await workflowApi('schedule', { workflowId: s.workflow_id, startNodeId: s.start_node_id, action });
      toast({
        title: action === 'pause' ? 'Schedule paused' : action === 'resume' ? 'Schedule resumed' : action === 'remove' ? 'Schedule removed' : 'Scheduled workflow queued',
        description: action === 'run' ? `${result.queued} job(s) queued, ${result.skipped} skipped.` : s.workflow_name,
      });
    } catch (e) {
      toast({ title: 'Schedule action failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setBusy(false);
      setRemoving(null);
      refresh();
    }
  };

  const exportHistory = async () => {
    setBusy(true);
    try {
      const rows: any[] = [];
      for (let p = 0; p < 100; p++) {
        const result = await workflowApi('history', { ...historyParams(), page: p });
        rows.push(...result.items);
        if (rows.length >= result.total || !result.items.length) break;
      }
      const header = ['Time', 'Workflow', 'Record', 'Event', 'Status', 'User', 'Message', 'Queue job', 'Execution', 'Details'];
      const csv = [header, ...rows.map(h => [
        h.created_at, h.workflows?.name, h.record?.submission_ref_id || h.submission_id,
        h.event, h.status, h.actor || 'System', h.message, h.queue_id, h.execution_id, h.details,
      ])].map(row => row.map(csvCell).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `workflow-history-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast({ title: 'Export failed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  if (!currentProject) return null;

  const schedules = (overview?.schedules || []).filter((s: any) => !workflowId || s.workflow_id === workflowId);
  const openSchedule = () => setScheduleDialog({ workflowId: workflowId || undefined });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { key: 'all', label: 'All jobs', value: totalAll },
          { key: 'pending', label: 'Pending', value: counts.pending || 0 },
          { key: 'processing', label: 'Processing', value: counts.processing || 0 },
          { key: 'completed', label: 'Completed', value: counts.completed || 0 },
          { key: 'failed', label: 'Failed', value: counts.failed || 0 },
          { key: 'cancelled', label: 'Cancelled', value: counts.cancelled || 0 },
        ].map(s => (
          <button key={s.key} type="button"
            className={`rounded-lg border bg-card p-3 text-left hover:bg-muted/50 ${tab === 'jobs' && status === s.key ? 'border-primary ring-1 ring-primary/20' : ''}`}
            onClick={() => { setStatus(s.key); setTab('jobs'); }}>
            <span className="block text-xs text-muted-foreground">{s.label}</span>
            <span className="block text-xl font-semibold">{s.value}</span>
          </button>
        ))}
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2"><Inbox className="h-5 w-5" /> Workflow Queue</CardTitle>
            <CardDescription>Monitor jobs, restart workflows, and manage schedules.</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => { void load(); if (tab === 'history') void loadHistory(); }} disabled={loading}>
              <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
            <Button size="sm" onClick={() => setRestart({ workflowId: workflowId || undefined })}>
              <RotateCcw className="h-4 w-4 mr-2" /> Restart workflows
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="mb-4 h-auto flex-wrap">
              <TabsTrigger value="jobs"><Inbox className="h-4 w-4 mr-1" /> Jobs</TabsTrigger>
              <TabsTrigger value="schedules"><CalendarClock className="h-4 w-4 mr-1" /> Schedules ({overview?.schedules?.length || 0})</TabsTrigger>
              <TabsTrigger value="history"><History className="h-4 w-4 mr-1" /> Job history</TabsTrigger>
            </TabsList>

            <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Choice label="Workflow" value={workflowId} onChange={setWorkflowId} placeholder="All workflows"
                options={workflows.map(w => ({ value: w.id, label: w.name }))} />
              {tab === 'schedules' && schedules.length > 0 && (
                <div className="flex items-end sm:justify-end lg:col-span-3">
                  <Button size="sm" onClick={openSchedule}><Plus className="h-4 w-4 mr-1" /> Schedule workflow</Button>
                </div>
              )}
              {tab !== 'schedules' && (
                <div className="space-y-1">
                  <Label htmlFor="queue-record-search" className="text-xs font-medium">Record</Label>
                  <Input id="queue-record-search" className="h-9" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by record ID" />
                </div>
              )}
              {tab === 'jobs' && (
                <>
                  <Choice label="Status" value={status} onChange={setStatus}
                    options={[{ value: 'all', label: 'All statuses' }, ...['pending', 'processing', 'completed', 'failed', 'cancelled'].map(s => ({ value: s, label: humanize(s) }))]} />
                  <Choice label="Source" value={source} onChange={setSource}
                    options={[{ value: 'all', label: 'All sources' }, ...SOURCE_OPTIONS]} />
                </>
              )}
              {tab === 'history' && (
                <>
                  <Choice label="Event" value={event} onChange={v => { setEvent(v); setHistoryPage(0); }}
                    options={[{ value: 'all', label: 'All events' }, ...[
                      'queued', 'processing', 'requeued', 'queue_completed', 'queue_failed', 'queue_cancelled',
                      'execution_running', 'execution_waiting', 'execution_completed', 'execution_failed', 'execution_cancelled',
                      'triggered_workflow', 'triggered_data_feed', 'triggered_integration', 'triggered_sql',
                      'schedule_created', 'schedule_updated', 'schedule_removed', 'schedule_triggered', 'schedule_run_manually', 'schedule_paused', 'schedule_resumed', 'schedule_error',
                      'manual_restart', 'job_restarted', 'moved_to_node', 'node_skipped_by_user', 'node_marked_skipped', 'cancelled_by_user',
                    ].map(s => ({ value: s, label: humanize(s) }))]} />
                  <Choice label="Event status" value={historyStatus} onChange={v => { setHistoryStatus(v); setHistoryPage(0); }}
                    options={[{ value: 'all', label: 'All statuses' }, ...['pending', 'processing', 'running', 'waiting', 'completed', 'failed', 'cancelled'].map(s => ({ value: s, label: humanize(s) }))]} />
                  <div className="space-y-1">
                    <Label htmlFor="history-from" className="text-xs">From</Label>
                    <Input id="history-from" type="date" className="h-9" value={from} onChange={e => { setFrom(e.target.value); setHistoryPage(0); }} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="history-to" className="text-xs">To</Label>
                    <Input id="history-to" type="date" className="h-9" value={to} onChange={e => { setTo(e.target.value); setHistoryPage(0); }} />
                  </div>
                </>
              )}
            </div>

            {error && <div role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

            <TabsContent value="jobs" className="mt-0">
              {selectedItems.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-sm">
                  <span className="mr-2 font-medium">{selectedItems.length} selected</span>
                  {bulk ? (
                    <>
                      <span>{bulk === 'restart' ? 'Restart the selected jobs from the beginning?' : 'Cancel the selected jobs?'}</span>
                      <Button size="sm" disabled={busy} onClick={() => void runBulk()}>
                        {busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Confirm
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setBulk(null)}>Back</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setBulk('restart')}><RotateCcw className="h-3.5 w-3.5 mr-1" /> Restart selected</Button>
                      <Button size="sm" variant="outline" onClick={() => setBulk('cancel')}>Cancel selected</Button>
                      <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
                    </>
                  )}
                </div>
              )}
              {loading && !overview ? (
                <div className="py-8 text-center"><Loader2 className="inline h-6 w-6 animate-spin text-muted-foreground" /></div>
              ) : items.length === 0 ? (
                <div className="py-10 text-center text-muted-foreground">
                  <Inbox className="mx-auto mb-3 h-10 w-10 opacity-50" />
                  <p>No workflow jobs found</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="p-2 w-8">
                          <input type="checkbox" aria-label="Select all jobs on this page"
                            checked={items.length > 0 && items.every(i => selected.has(i.id))}
                            onChange={e => setSelected(e.target.checked ? new Set(items.map(i => i.id)) : new Set())} />
                        </th>
                        <th className="p-2 font-medium">Status</th>
                        <th className="p-2 font-medium">Workflow</th>
                        <th className="p-2 font-medium">Record</th>
                        <th className="p-2 font-medium">Source</th>
                        <th className="p-2 font-medium">Created</th>
                        <th className="p-2 font-medium">Duration</th>
                        <th className="p-2 font-medium">Retries</th>
                        <th className="p-2 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map(item => (
                        <tr key={item.id} className="border-t align-top hover:bg-muted/20">
                          <td className="p-2">
                            <input type="checkbox" aria-label={`Select job ${item.id.slice(0, 8)}`} checked={selected.has(item.id)}
                              onChange={e => setSelected(prev => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(item.id); else next.delete(item.id);
                                return next;
                              })} />
                          </td>
                          <td className="p-2"><StatusBadge status={jobStatus(item)} /></td>
                          <td className="p-2">
                            <button type="button" className="text-left font-medium hover:underline" onClick={() => setDetail({ queueId: item.id })}>
                              {item.workflows?.name || 'Unknown'}
                            </button>
                            {(item.last_error || (item.execution?.status === 'failed' && item.execution?.error_message)) && (
                              <p className="mt-1 max-w-[260px] truncate text-xs text-destructive" title={item.last_error || item.execution?.error_message}>
                                {item.last_error || item.execution?.error_message}
                              </p>
                            )}
                          </td>
                          <td className="p-2 whitespace-nowrap">{item.record?.submission_ref_id || (item.submission_id ? item.submission_id.slice(0, 8) : '—')}</td>
                          <td className="p-2 whitespace-nowrap">{sourceLabel(item.trigger_source)}</td>
                          <td className="p-2 whitespace-nowrap text-xs text-muted-foreground">{formatDate(item.created_at)}</td>
                          <td className="p-2 whitespace-nowrap text-xs">{duration(item.started_at, item.completed_at)}</td>
                          <td className="p-2 text-xs">{item.retry_count || 0}/{item.max_retries ?? 0}</td>
                          <td className="p-2">
                            <div className="flex gap-1">
                              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setDetail({ queueId: item.id })}>View path</Button>
                              {['failed', 'cancelled'].includes(item.status) && !item.trigger_data?.supersededByIntervention && (
                                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={busy} onClick={() => void control(item, 'retry')}>Retry</Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Pager page={page} total={overview?.total || 0} onChange={p => { setPage(p); setSelected(new Set()); }} />
            </TabsContent>

            <TabsContent value="schedules" className="mt-0">
              {schedules.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  <CalendarClock className="mx-auto mb-3 h-10 w-10 opacity-50" />
                  <p>{workflowId ? 'This workflow is not scheduled.' : 'No scheduled workflows.'}</p>
                  {workflows.length > 0 ? (
                    <>
                      <p className="mt-1">Create a schedule to run a workflow automatically at the times you choose.</p>
                      <Button size="sm" className="mt-4" onClick={openSchedule}><Plus className="h-4 w-4 mr-1" /> Schedule workflow</Button>
                    </>
                  ) : (
                    <p className="mt-1">{overview ? 'Create a workflow first, then come back here to schedule it.' : 'Loading schedules…'}</p>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="p-2 font-medium">Workflow</th>
                        <th className="p-2 font-medium">Schedule</th>
                        <th className="p-2 font-medium">State</th>
                        <th className="p-2 font-medium">Next run</th>
                        <th className="p-2 font-medium">Last run</th>
                        <th className="p-2 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {schedules.map((s: any) => (
                        <tr key={s.start_node_id} className="border-t align-top">
                          <td className="p-2 font-medium">
                            {s.workflow_name}
                            {s.trigger_type && s.trigger_type !== 'schedule' && (
                              <div className="text-xs font-normal text-muted-foreground">Keeps {humanize(s.trigger_type)} trigger</div>
                            )}
                          </td>
                          <td className="p-2">{describeSchedule(s.schedule)}</td>
                          <td className="p-2">
                            <StatusBadge status={s.workflow_status !== 'active' ? s.workflow_status : s.paused ? 'paused' : 'active'} />
                          </td>
                          <td className="p-2 text-xs">{s.paused ? '—' : formatDate(s.next_run_at)}</td>
                          <td className="p-2 text-xs">
                            {formatDate(s.last_run_at)}
                            {s.last_status && <div className="mt-1"><StatusBadge status={s.last_status} /></div>}
                            {s.last_error && <p className="mt-1 max-w-[240px] text-destructive">{s.last_error}</p>}
                          </td>
                          <td className="p-2">
                            {removing === s.start_node_id ? (
                              <div className="space-y-1 text-xs">
                                <p>{s.trigger_type === 'schedule' ? 'Remove this schedule? The workflow trigger will become Manual.' : 'Remove this schedule?'}</p>
                                <div className="flex gap-1">
                                  <Button size="sm" variant="destructive" className="h-7 px-2 text-xs" disabled={busy}
                                    onClick={() => void scheduleAction(s, 'remove')}>Confirm remove</Button>
                                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={busy}
                                    onClick={() => setRemoving(null)}>Back</Button>
                                </div>
                              </div>
                            ) : (
                            <div className="flex flex-wrap gap-1">
                              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy}
                                onClick={() => setScheduleDialog({ workflowId: s.workflow_id, startNodeId: s.start_node_id })}>
                                <Pencil className="h-3 w-3 mr-1" /> Edit
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy}
                                onClick={() => void scheduleAction(s, s.paused ? 'resume' : 'pause')}>
                                {s.paused ? <Play className="h-3 w-3 mr-1" /> : <Pause className="h-3 w-3 mr-1" />}
                                {s.paused ? 'Resume' : 'Pause'}
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 px-2 text-xs"
                                disabled={busy || s.workflow_status !== 'active'} onClick={() => void scheduleAction(s, 'run')}>
                                Run now
                              </Button>
                              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={busy}
                                onClick={() => setRemoving(s.start_node_id)}>
                                <Trash2 className="h-3 w-3 mr-1" /> Remove
                              </Button>
                            </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </TabsContent>

            <TabsContent value="history" className="mt-0">
              <div className="mb-2 flex justify-end">
                <Button size="sm" variant="outline" disabled={busy || !history.total} onClick={() => void exportHistory()}>
                  <Download className="h-4 w-4 mr-1" /> Export CSV
                </Button>
              </div>
              {historyError && <div role="alert" className="mb-3 text-sm text-destructive">{historyError}</div>}
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="p-2 font-medium">Time</th>
                      <th className="p-2 font-medium">Workflow</th>
                      <th className="p-2 font-medium">Record</th>
                      <th className="p-2 font-medium">Event</th>
                      <th className="p-2 font-medium">Status</th>
                      <th className="p-2 font-medium">User</th>
                      <th className="p-2 font-medium">Job</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.items.map((h: any) => (
                      <tr key={h.id} className="border-t align-top">
                        <td className="p-2 whitespace-nowrap text-xs text-muted-foreground">{formatDate(h.created_at)}</td>
                        <td className="p-2 font-medium">{h.workflows?.name || 'Unknown'}</td>
                        <td className="p-2 whitespace-nowrap">{h.record?.submission_ref_id || '—'}</td>
                        <td className="p-2 min-w-[180px]">
                          <div>{humanize(h.event)}</div>
                          <HistoryDetails item={h} />
                        </td>
                        <td className="p-2">{h.status ? <StatusBadge status={h.status} /> : '—'}</td>
                        <td className="p-2 text-xs">{h.actor || 'System'}</td>
                        <td className="p-2">
                          {(h.queue_id || h.execution_id) && (
                            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs"
                              onClick={() => setDetail(h.queue_id ? { queueId: h.queue_id } : { executionId: h.execution_id })}>
                              View path
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!history.items.length && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No job history found</td></tr>}
                  </tbody>
                </table>
              </div>
              <Pager page={historyPage} total={history.total || 0} onChange={setHistoryPage} />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {restart && (
        <RestartWorkflowDialog initial={restart} workflows={workflows}
          onClose={() => setRestart(null)} onDone={() => {
            refresh();
            toast({ title: 'Restart requested', description: 'New jobs were added to the workflow queue.' });
          }} />
      )}
      {scheduleDialog && (
        <ScheduleWorkflowDialog initial={scheduleDialog} workflows={workflows} projectId={currentProject.id}
          onClose={() => setScheduleDialog(null)} onDone={existing => {
            setScheduleDialog(null);
            refresh();
            toast({ title: existing ? 'Schedule updated' : 'Schedule created' });
          }} />
      )}
      {detail && <WorkflowJobDetails initial={detail} onClose={() => setDetail(null)} onChanged={refresh} />}
    </div>
  );
}
