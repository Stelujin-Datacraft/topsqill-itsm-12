import { WORKFLOW_ACTIONS } from '@/lib/workflowActionLabels';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, Ban, CheckCircle2, Circle, Clock, Loader2, RotateCcw, SkipForward, Undo2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { duration, formatDate, formatDuration, humanize, sourceLabel, StatusBadge, workflowApi } from './common';

export type JobRef = { queueId?: string; executionId?: string };

function branchLabel(c: any): string {
  const branch = [c.condition_type, c.source_handle].find(v => v && v !== 'default');
  return branch ? humanize(branch) : '';
}

function scrollIntoView(element: HTMLDivElement | null) {
  element?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export function HistoryDetails({ item }: { item: any }) {
  const details = item.details || {};
  const entries = Object.entries(details).filter(([k, v]) =>
    v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)
    && !['retryCount'].includes(k));
  return (
    <div className="text-xs space-y-1">
      {item.message && <p className={item.status === 'failed' ? 'text-destructive break-words' : 'break-words'}>{item.message}</p>}
      {entries.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">Details</summary>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2">{JSON.stringify(Object.fromEntries(entries), null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

export function WorkflowJobDetails({ initial, onClose, onChanged }: {
  initial: JobRef;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [ref, setRef] = useState<JobRef>(initial);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ action: string; nodeId?: string; title: string; description: string } | null>(null);
  const [branch, setBranch] = useState('');
  const [reason, setReason] = useState('');
  const { toast } = useToast();

  const load = useCallback(async () => {
    try {
      const result = await workflowApi('detail', ref);
      setData(result);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [ref]);

  useEffect(() => {
    setData(null);
    setConfirm(null);
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  const nodes: any[] = data?.nodes || [];
  const connections: any[] = data?.connections || [];
  const logs: any[] = data?.logs || [];
  const queue = data?.queue;
  const execution = data?.execution;
  const current = data?.currentNodeId;
  const running = queue?.status === 'processing' || execution?.status === 'running';
  const superseded = !!queue?.trigger_data?.supersededByIntervention;
  const editable = !!data?.canManage && !running && !superseded && !busy;
  const active = data?.workflow?.status === 'active';

  const previous = useMemo(() => {
    const seen = new Set<string>();
    if (!current) return seen;
    const stack = [current];
    while (stack.length) {
      const id = stack.pop();
      for (const c of connections) {
        if (c.target_node_id === id && !seen.has(c.source_node_id)) {
          seen.add(c.source_node_id);
          stack.push(c.source_node_id);
        }
      }
    }
    seen.delete(current);
    return seen;
  }, [connections, current]);

  const nodeName = (id?: string | null) => nodes.find(n => n.id === id)?.label || (id ? 'Removed node' : '—');
  const trigger = execution?.trigger_data || queue?.trigger_data || {};
  const status = ['waiting', 'paused', 'running'].includes(execution?.status)
    ? execution.status
    : queue?.status || execution?.status;

  const request = (action: string, node?: any) => {
    setBranch('');
    setReason('');
    if (action === 'move') {
      setConfirm({
        action, nodeId: node.id,
        title: previous.has(node.id) ? `Return to ${node.label}` : `Run from ${node.label}`,
        description: `A new job will start at "${node.label}" and continue through the following nodes. Changes already made to records remain.`,
      });
    } else if (action === 'skip') {
      const future = node.id !== current && (queue?.status === 'pending' || execution?.status === 'waiting');
      setConfirm({
        action, nodeId: node.id,
        title: `Skip ${node.label}`,
        description: future
          ? `This job will skip "${node.label}" when it reaches that node.`
          : node.id === current || ['failed', 'cancelled'].includes(execution?.status)
            ? `A new job will continue without executing "${node.label}".`
            : `A new job will start at "${node.label}", skip it, and continue to the following nodes.`,
      });
    } else if (action === 'restart') {
      setConfirm({ action, title: 'Restart workflow', description: 'A new job will run this workflow from the beginning for the same record.' });
    } else if (action === 'retry') {
      setConfirm({ action, title: 'Retry job', description: execution?.status === 'failed' && current
        ? `A new job will retry from "${nodeName(current)}".`
        : 'A new job will retry this workflow.' });
    } else if (action === 'cancel') {
      setConfirm({ action, title: 'Cancel job', description: 'This job and any scheduled automatic retry will be cancelled.' });
    }
  };

  const submit = async () => {
    if (!confirm) return;
    setBusy(true);
    setError('');
    try {
      const node = nodes.find(n => n.id === confirm.nodeId);
      const body: any = { ...ref, action: confirm.action, nodeId: confirm.nodeId, reason };
      if (confirm.action === 'skip' && node?.node_type === 'condition') {
        if (!branch) throw new Error('Choose which branch to follow');
        body.skipBranches = { [node.id]: branch };
      }
      const result = await workflowApi('control', body);
      toast({ title: confirm.title, description: result.queueId ? 'A new job was added to the queue.' : 'The job was updated.' });
      setConfirm(null);
      onChanged();
      if (result.queueId) setRef({ queueId: result.queueId });
      else await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmNode = nodes.find(n => n.id === confirm?.nodeId);
  const canCancel = data && (
    ['pending', 'failed'].includes(queue?.status) || ['waiting', 'paused'].includes(execution?.status)
    || (!queue && execution?.status === 'failed')
  );
  const replacement = [...(data?.history || [])].reverse().find((h: any) => h.details?.newQueueId);

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="w-[96vw] max-w-6xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{data?.workflow?.name || 'Workflow job'}</DialogTitle>
          <DialogDescription>
            {data ? `${data.record?.submission_ref_id || (queue?.submission_id ? queue.submission_id : 'No record')} · Job ${(queue?.id || execution?.id || '').slice(0, 8)}` : 'Loading job details…'}
          </DialogDescription>
        </DialogHeader>

        {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {!data && !error && <div className="py-10 text-center"><Loader2 className="inline h-5 w-5 animate-spin" /></div>}

        {data && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={status} />
                <span className="text-sm text-muted-foreground">{sourceLabel(queue?.trigger_source || trigger.triggerSource)}</span>
              </div>
              {data.canManage && !superseded && (
                <div className="flex flex-wrap gap-2">
                  {queue && ['failed', 'cancelled'].includes(queue.status) && (
                    <Button size="sm" variant="outline" disabled={!editable || !active} onClick={() => request('retry')}>
                      <RotateCcw className="h-4 w-4 mr-1" /> Retry
                    </Button>
                  )}
                  <Button size="sm" variant="outline" disabled={!editable || !active} onClick={() => request('restart')}>
                    <RotateCcw className="h-4 w-4 mr-1" /> Restart from beginning
                  </Button>
                  {canCancel && (
                    <Button size="sm" variant="outline" className="text-destructive" disabled={!editable} onClick={() => request('cancel')}>
                      <Ban className="h-4 w-4 mr-1" /> Cancel job
                    </Button>
                  )}
                </div>
              )}
            </div>

            {running && <p className="text-sm text-blue-700">This job is running. Controls become available when it finishes or waits.</p>}
            {superseded && (
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-3 text-sm">
                This job was replaced by a later manual action.
                {replacement && <Button size="sm" variant="outline" onClick={() => setRef({ queueId: replacement.details.newQueueId })}>Open replacement job</Button>}
              </div>
            )}
            {!active && <p className="text-sm text-amber-700">This workflow is {data.workflow.status}. Activate it to restart or continue jobs.</p>}

            <dl className="grid grid-cols-2 gap-3 rounded-md border p-3 text-sm md:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">Queued</dt><dd>{formatDate(queue?.created_at || execution?.started_at)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Started</dt><dd>{formatDate(execution?.started_at || queue?.started_at)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Finished</dt><dd>{formatDate(execution?.completed_at || queue?.completed_at)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Duration</dt><dd>{duration(execution?.started_at || queue?.started_at, execution?.completed_at || queue?.completed_at)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Automatic retries</dt><dd>{queue ? `${queue.retry_count || 0} / ${queue.max_retries ?? 0}` : '—'}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Next automatic retry</dt><dd>{formatDate(queue?.next_retry_at)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Scheduled resume</dt><dd>{formatDate(execution?.scheduled_resume_at)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Current / last node</dt><dd>{nodeName(current)}</dd></div>
            </dl>

            {(execution?.error_message || queue?.last_error) && (
              <div className="rounded-md bg-muted p-3 text-sm break-words">{execution?.error_message || queue?.last_error}</div>
            )}

            {confirm && (
              <div ref={scrollIntoView} className="rounded-md border border-primary/40 bg-primary/5 p-4 space-y-3" role="region" aria-label="Confirm workflow action">
                <p className="font-medium">{confirm.title}</p>
                <p className="text-sm text-muted-foreground">{confirm.description}</p>
                {confirm.action === 'skip' && confirmNode?.node_type === 'condition' && (
                  <div className="space-y-1">
                    <Label htmlFor="skip-branch">Follow branch</Label>
                    <select id="skip-branch" className="block h-9 rounded-md border bg-background px-2 text-sm" value={branch} onChange={e => setBranch(e.target.value)}>
                      <option value="">Choose branch</option>
                      <option value="true">True branch</option>
                      <option value="false">False branch</option>
                    </select>
                  </div>
                )}
                <div className="space-y-1">
                  <Label htmlFor="control-reason">Reason (optional)</Label>
                  <Input id="control-reason" value={reason} onChange={e => setReason(e.target.value)} />
                </div>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(null)}>Back</Button>
                  <Button size="sm" disabled={busy || (confirm.action === 'skip' && confirmNode?.node_type === 'condition' && !branch)}
                    onClick={() => void submit()}>
                    {busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Confirm
                  </Button>
                </div>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
              <section className="space-y-2 min-w-0">
                <h3 className="font-semibold">Workflow path</h3>
                <ol className="space-y-0" aria-label="Workflow path">
                  {nodes.map((n, index) => {
                    const nodeLogs = logs.filter(l => l.node_id === n.id);
                    const last = nodeLogs[nodeLogs.length - 1];
                    const isCurrent = current === n.id;
                    const markedSkip = Array.isArray(trigger.skipNodeIds) && trigger.skipNodeIds.includes(n.id);
                    const nodeStatus = isCurrent && execution?.status === 'waiting' ? 'waiting' : last?.status;
                    const incoming = connections.filter(c => c.target_node_id === n.id);
                    const outgoing = connections.filter(c => c.source_node_id === n.id);
                    const Icon = nodeStatus === 'completed' ? CheckCircle2
                      : nodeStatus === 'failed' ? XCircle
                      : nodeStatus === 'skipped' ? SkipForward
                      : nodeStatus === 'running' ? Loader2
                      : nodeStatus === 'waiting' ? Clock : Circle;
                    const color = nodeStatus === 'completed' ? 'text-emerald-600'
                      : nodeStatus === 'failed' ? 'text-red-600'
                      : nodeStatus === 'skipped' ? 'text-orange-600'
                      : nodeStatus === 'running' ? 'text-blue-600 animate-spin'
                      : nodeStatus === 'waiting' ? 'text-violet-600' : 'text-muted-foreground';
                    return (
                      <li key={n.id}>
                        <div className={`rounded-md border p-3 ${isCurrent ? 'border-primary ring-1 ring-primary/30' : ''} ${nodeStatus === 'failed' ? 'bg-red-50/50' : 'bg-background'}`}>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex gap-2 min-w-0">
                              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium">{index + 1}. {n.label}</span>
                                  {isCurrent && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">{['waiting', 'running', 'pending', 'failed'].includes(status) ? 'Current' : 'Last executed'}</span>}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {humanize(n.node_type)}{n.actionType ? ` · ${WORKFLOW_ACTIONS[n.actionType]?.label || humanize(n.actionType)}` : ''}
                                  {last?.duration_ms != null ? ` · ${formatDuration(last.duration_ms)}` : ''}
                                  {last?.started_at ? ` · ${formatDate(last.started_at)}` : ''}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              {nodeStatus ? <StatusBadge status={nodeStatus} /> : <span className="text-xs text-muted-foreground">{markedSkip ? 'Will be skipped' : 'Not executed'}</span>}
                            </div>
                          </div>
                          {incoming.length > 0 && (incoming.length > 1 || incoming[0].source_node_id !== nodes[index - 1]?.id || incoming.some(c => branchLabel(c))) && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              From: {incoming.map(c => `${nodeName(c.source_node_id)}${branchLabel(c) ? ` (${branchLabel(c)})` : ''}`).join(', ')}
                            </p>
                          )}
                          {outgoing.length > 1 || outgoing.some(c => branchLabel(c)) ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Next: {outgoing.map(c => `${branchLabel(c) ? `${branchLabel(c)} → ` : ''}${nodeName(c.target_node_id)}`).join(', ')}
                            </p>
                          ) : null}
                          {last?.error_message && <p className="mt-2 text-xs text-destructive break-words">{last.error_message}</p>}
                          {last?.output_data && Object.keys(last.output_data).length > 0 && (
                            <details className="mt-2 text-xs">
                              <summary className="cursor-pointer text-muted-foreground">View result</summary>
                              <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2">{JSON.stringify(last.output_data, null, 2)}</pre>
                            </details>
                          )}
                          {data.canManage && !superseded && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <Button type="button" size="sm" variant="outline" className="h-7 text-xs"
                                disabled={!editable || !active} onClick={() => request('move', n)}>
                                <Undo2 className="h-3 w-3 mr-1" />
                                {previous.has(n.id) ? 'Return to this node' : 'Run from this node'}
                              </Button>
                              {!['start', 'end'].includes(n.node_type) && (
                                <Button type="button" size="sm" variant="outline" className="h-7 text-xs"
                                  disabled={!editable || !active || (markedSkip && (queue?.status === 'pending' || execution?.status === 'waiting'))}
                                  onClick={() => request('skip', n)}>
                                  <SkipForward className="h-3 w-3 mr-1" /> Skip node
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                        {index < nodes.length - 1 && (
                          <div className="flex h-5 items-center pl-4 text-muted-foreground" aria-hidden="true">
                            {connections.some(c => c.source_node_id === n.id && c.target_node_id === nodes[index + 1].id)
                              ? <ArrowDown className="h-4 w-4" /> : <span className="h-4 border-l border-dashed ml-2" />}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {logs.some(l => !nodes.some(n => n.id === l.node_id)) && (
                  <div className="rounded-md border p-3 text-xs space-y-1">
                    <p className="font-medium">Previously executed nodes removed from the workflow</p>
                    {logs.filter(l => !nodes.some(n => n.id === l.node_id)).map(l => (
                      <p key={l.id}>{l.node_label || l.node_id} · {humanize(l.status)} · {formatDate(l.started_at)}</p>
                    ))}
                  </div>
                )}
              </section>

              <aside className="space-y-4 min-w-0">
                {(trigger.originalQueueId || trigger.originalExecutionId || trigger.parentExecutionId) && (
                  <section className="rounded-md border p-3 space-y-2">
                    <h3 className="font-semibold text-sm">Origin</h3>
                    <div className="flex flex-wrap gap-2">
                      {(trigger.originalQueueId || trigger.originalExecutionId) && (
                        <Button size="sm" variant="outline" onClick={() => setRef(trigger.originalQueueId
                          ? { queueId: trigger.originalQueueId } : { executionId: trigger.originalExecutionId })}>
                          Previous job
                        </Button>
                      )}
                      {trigger.parentExecutionId && (
                        <Button size="sm" variant="outline" onClick={() => setRef({ executionId: trigger.parentExecutionId })}>
                          Triggering workflow
                        </Button>
                      )}
                    </div>
                  </section>
                )}

                {data.children.length > 0 && (
                  <section className="rounded-md border p-3 space-y-2">
                    <h3 className="font-semibold text-sm">Triggered workflows</h3>
                    {data.children.map((c: any) => (
                      <button key={c.id} type="button" className="flex w-full items-center justify-between gap-2 rounded p-1 text-left text-sm hover:bg-muted"
                        onClick={() => setRef({ queueId: c.id })}>
                        <span>{c.workflows?.name || 'Workflow'}</span><StatusBadge status={c.status} />
                      </button>
                    ))}
                  </section>
                )}

                <section className="rounded-md border p-3">
                  <h3 className="font-semibold text-sm mb-3">Job history</h3>
                  {data.history.length ? (
                    <ol className="space-y-3 border-l pl-3">
                      {data.history.map((h: any) => (
                        <li key={h.id} className="space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="text-sm font-medium">{humanize(h.event)}</span>
                            {h.status && <StatusBadge status={h.status} />}
                          </div>
                          <p className="text-xs text-muted-foreground">{formatDate(h.created_at)}</p>
                          <HistoryDetails item={h} />
                          {h.details?.newQueueId && (
                            <button type="button" className="text-xs text-primary underline" onClick={() => setRef({ queueId: h.details.newQueueId })}>
                              Open new job
                            </button>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : <p className="text-sm text-muted-foreground">No history recorded.</p>}
                </section>

                {data.relatedRuns.length > 0 && (
                  <section className="rounded-md border p-3 space-y-2">
                    <h3 className="font-semibold text-sm">Runs for this record</h3>
                    <div className="max-h-72 overflow-auto space-y-1">
                      {data.relatedRuns.map((r: any) => (
                        <button key={r.id} type="button"
                          className={`flex w-full items-center justify-between gap-2 rounded p-2 text-left text-xs hover:bg-muted ${r.id === execution?.id ? 'bg-primary/5' : ''}`}
                          onClick={() => setRef({ executionId: r.id })}>
                          <span>{formatDate(r.started_at)}<span className="block text-muted-foreground">{duration(r.started_at, r.completed_at)}</span></span>
                          <StatusBadge status={r.status} />
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </aside>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
