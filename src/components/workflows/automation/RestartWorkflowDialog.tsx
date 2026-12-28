import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { compileFilter, validateWorkflowFilter, WorkflowFilter } from '@/lib/workflow-filters';
import { Choice, displayValue, StatusBadge, WorkflowFilterEditor, workflowApi } from './common';

export interface RestartInitial {
  workflowId?: string;
  recordIds?: string[];
}

export function RestartWorkflowDialog({ initial, workflows, onClose, onDone }: {
  initial: RestartInitial;
  workflows: any[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [workflowId, setWorkflowId] = useState(initial.workflowId || '');
  const [filter, setFilter] = useState<WorkflowFilter>({ conditions: [], logic: '' });
  const [search, setSearch] = useState('');
  const [data, setData] = useState<any>(null);
  const [applied, setApplied] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set(initial.recordIds || []));
  const [allMatching, setAllMatching] = useState(false);
  const [nodeId, setNodeId] = useState('');
  const [skips, setSkips] = useState<string[]>([]);
  const [branches, setBranches] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<any>(null);
  const [page, setPage] = useState(0);
  const [requestId, setRequestId] = useState(0);

  const currentKey = JSON.stringify({ workflowId, filter, search });
  const stale = !!data && applied !== currentKey;
  const workflow = workflows.find(w => w.id === workflowId);

  const load = useCallback(async (id: string, f: WorkflowFilter, s: string, preserve = false) => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      validateWorkflowFilter(f);
      const response = await workflowApi('records', { workflowId: id, filter: f, search: s });
      setData(response);
      setApplied(JSON.stringify({ workflowId: id, filter: f, search: s }));
      setPage(0);
      setAllMatching(false);
      if (preserve) {
        const available = new Set<string>(response.records.map((r: any) => r.id));
        setSelected(prev => new Set([...prev].filter(x => available.has(x))));
      } else {
        setSelected(new Set());
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setData(null);
    setFilter({ conditions: [], logic: '' });
    setSearch('');
    setNodeId('');
    setSkips([]);
    setBranches({});
    setResult(null);
    if (workflowId) {
      const preserve = requestId === 0 && workflowId === initial.workflowId;
      if (!preserve) setSelected(new Set());
      void load(workflowId, { conditions: [], logic: '' }, '', preserve);
    }
    // Load when the selected workflow changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflowId]);

  const records: any[] = data?.records || [];
  const pageSize = 50;
  const visible = records.slice(page * pageSize, (page + 1) * pageSize);
  const displayFields = (data?.fields || []).slice(0, 3);
  const nodes: any[] = data?.nodes || [];
  const count = !data ? 0 : !data.form ? 1 : allMatching ? data.total : selected.size;

  const filterError = useMemo(() => {
    try { compileFilter(filter); return ''; }
    catch (e) { return e instanceof Error ? e.message : String(e); }
  }, [filter]);

  const toggle = (id: string) => {
    setAllMatching(false);
    setSelected(prev => {
      const next = new Set(allMatching ? records.map((r: any) => r.id) : prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const submit = async () => {
    setSubmitting(true);
    setError('');
    try {
      for (const id of skips) {
        const n = nodes.find(x => x.id === id);
        if (n?.node_type === 'condition' && !branches[id]) throw new Error(`Choose the branch to follow when skipping "${n.label}"`);
      }
      const response = await workflowApi('restart', {
        workflowId,
        filter,
        search,
        recordIds: [...selected],
        allMatching,
        withoutRecord: !data?.form,
        nodeId: nodeId || undefined,
        skipNodeIds: skips,
        skipBranches: branches,
        reason,
      });
      onDone();
      if (response.skipped?.length || response.errors?.length) setResult(response);
      else onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const recordName = (id: string | null) => {
    const r = records.find(x => x.id === id);
    return r?.submission_ref_id || id || 'No record';
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !submitting) onClose(); }}>
      <DialogContent className="w-[96vw] max-w-5xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Restart workflow</DialogTitle>
          <DialogDescription>
            Select records and choose where the workflow starts. Each restart creates a new job and keeps previous history.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3 text-sm">
            <p>Queued {result.queued.length} job(s). Skipped {result.skipped.length}. Failed {result.errors.length}.</p>
            <ul className="space-y-1 max-h-80 overflow-y-auto">
              {result.skipped.map((s: any, i: number) => <li key={`s${i}`}><strong>{recordName(s.submissionId)}</strong>: {s.reason}</li>)}
              {result.errors.map((s: any, i: number) => <li key={`e${i}`} className="text-destructive"><strong>{recordName(s.submissionId)}</strong>: {s.error}</li>)}
            </ul>
            <DialogFooter><Button onClick={onClose}>Close</Button></DialogFooter>
          </div>
        ) : (
          <>
            <Choice label="Workflow" value={workflowId} placeholder="Select a workflow"
              onChange={v => { setRequestId(x => x + 1); setWorkflowId(v); }}
              options={workflows.map(w => ({ value: w.id, label: `${w.name}${w.status !== 'active' ? ` (${w.status})` : ''}` }))} />

            {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

            {data?.form && (
              <div className="space-y-3 rounded-md border p-3">
                <div className="text-sm font-medium">Filter records in {data.form.name}</div>
                <WorkflowFilterEditor value={filter} onChange={setFilter} fields={data.fields} includeJobStatus />
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[180px] space-y-1">
                    <Label htmlFor="restart-search" className="text-xs">Search records</Label>
                    <Input id="restart-search" value={search} onChange={e => setSearch(e.target.value)}
                      placeholder="Record ID or field value"
                      onKeyDown={e => { if (e.key === 'Enter' && !filterError) void load(workflowId, filter, search); }} />
                  </div>
                  <Button type="button" variant={stale ? 'default' : 'outline'} disabled={loading || !!filterError}
                    onClick={() => void load(workflowId, filter, search)}>
                    {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Search className="h-4 w-4 mr-2" />}
                    Apply filters
                  </Button>
                </div>
              </div>
            )}

            {loading && !data && <div className="py-8 text-center"><Loader2 className="h-5 w-5 animate-spin inline" /></div>}

            {data?.form && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm" aria-live="polite">
                    <strong>{data.total}</strong> matching record(s) · <strong>{count}</strong> selected
                    {data.total > records.length && ` · Showing the first ${records.length}`}
                  </p>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={stale || loading || !data.total}
                      onClick={() => { setAllMatching(true); setSelected(new Set(records.map(r => r.id))); }}>
                      Select all matching ({data.total})
                    </Button>
                    <Button type="button" size="sm" variant="ghost" disabled={!count}
                      onClick={() => { setAllMatching(false); setSelected(new Set()); }}>
                      Clear selection
                    </Button>
                  </div>
                </div>
                {stale && <p className="text-xs text-amber-700">Filters changed. Apply filters to update the records.</p>}
                <div className="max-h-72 overflow-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted text-left">
                      <tr>
                        <th className="p-2 w-8">
                          <input type="checkbox" aria-label="Select records on this page"
                            disabled={stale || loading || !visible.length}
                            checked={visible.length > 0 && visible.every(r => allMatching || selected.has(r.id))}
                            onChange={e => {
                              const checked = e.target.checked;
                              setAllMatching(false);
                              setSelected(prev => {
                                const next = new Set(allMatching ? records.map(r => r.id) : prev);
                                visible.forEach(r => checked ? next.add(r.id) : next.delete(r.id));
                                return next;
                              });
                            }} />
                        </th>
                        <th className="p-2 font-medium">Record</th>
                        {displayFields.map((f: any) => <th key={f.id} className="p-2 font-medium">{f.label}</th>)}
                        <th className="p-2 font-medium">Latest workflow status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map(r => (
                        <tr key={r.id} className={`border-t ${allMatching || selected.has(r.id) ? 'bg-primary/5' : ''}`}>
                          <td className="p-2">
                            <input type="checkbox" aria-label={`Select ${r.submission_ref_id || r.id}`}
                              disabled={stale || loading}
                              checked={allMatching || selected.has(r.id)} onChange={() => toggle(r.id)} />
                          </td>
                          <td className="p-2 font-medium whitespace-nowrap">{r.submission_ref_id || r.id.slice(0, 8)}</td>
                          {displayFields.map((f: any) => (
                            <td key={f.id} className="p-2 max-w-[200px] truncate" title={displayValue(r.submission_data?.[f.id])}>
                              {displayValue(r.submission_data?.[f.id])}
                            </td>
                          ))}
                          <td className="p-2"><StatusBadge status={r.__job_status} /></td>
                        </tr>
                      ))}
                      {!visible.length && <tr><td colSpan={displayFields.length + 3} className="p-6 text-center text-muted-foreground">No matching records</td></tr>}
                    </tbody>
                  </table>
                </div>
                {records.length > pageSize && (
                  <div className="flex items-center justify-end gap-2 text-xs">
                    <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous</Button>
                    <span>Page {page + 1} of {Math.ceil(records.length / pageSize)}</span>
                    <Button size="sm" variant="outline" disabled={(page + 1) * pageSize >= records.length} onClick={() => setPage(p => p + 1)}>Next</Button>
                  </div>
                )}
              </div>
            )}

            {data && !data.form && <p className="text-sm">This workflow runs without a record.</p>}

            {data && (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3">
                  <Choice label="Start from" value={nodeId} onChange={setNodeId} placeholder="Beginning of workflow"
                    options={nodes.filter(n => n.node_type !== 'start').map(n => ({ value: n.id, label: `${nodes.indexOf(n) + 1}. ${n.label}` }))} />
                  <div className="space-y-1">
                    <Label htmlFor="restart-reason" className="text-xs">Reason (optional)</Label>
                    <Input id="restart-reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="Recorded in job history" />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Records with a pending or running job are skipped. Waiting jobs for selected records are replaced by the new run.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label className="text-xs">Skip nodes (optional)</Label>
                  <div className="max-h-44 overflow-auto rounded-md border divide-y">
                    {nodes.filter(n => !['start', 'end'].includes(n.node_type)).map(n => (
                      <div key={n.id} className="flex flex-wrap items-center gap-2 p-2 text-sm">
                        <label className="flex items-center gap-2 flex-1">
                          <input type="checkbox" checked={skips.includes(n.id)}
                            onChange={e => setSkips(prev => e.target.checked ? [...prev, n.id] : prev.filter(id => id !== n.id))} />
                          {nodes.indexOf(n) + 1}. {n.label}
                        </label>
                        {n.node_type === 'condition' && skips.includes(n.id) && (
                          <select aria-label={`Branch for ${n.label}`} className="h-8 rounded border bg-background px-2 text-xs"
                            value={branches[n.id] || ''} onChange={e => setBranches(prev => ({ ...prev, [n.id]: e.target.value }))}>
                            <option value="">Choose branch</option>
                            <option value="true">True branch</option>
                            <option value="false">False branch</option>
                          </select>
                        )}
                      </div>
                    ))}
                    {!nodes.some(n => !['start', 'end'].includes(n.node_type)) && <p className="p-2 text-xs text-muted-foreground">No nodes can be skipped.</p>}
                  </div>
                </div>
              </div>
            )}

            {count > 1000 && <p className="text-sm text-destructive">Restart at most 1000 records at a time. Narrow the filters.</p>}
            {workflow && workflow.status !== 'active' && <p className="text-sm text-amber-700">Activate this workflow before restarting it.</p>}
            <DialogFooter>
              <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
              <Button onClick={() => void submit()}
                disabled={submitting || loading || !data || stale || !count || count > 1000 || workflow?.status !== 'active'}>
                {submitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RotateCcw className="h-4 w-4 mr-2" />}
                {data && !data.form ? 'Restart workflow' : `Restart for ${count} record(s)`}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
