import { useCallback, useEffect, useRef, useState } from 'react';
import { Calculator, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { calculationsApi } from '@/lib/calculations/server';
import type { FreshCalculations } from '@/hooks/useFreshCalculations';
import { cn } from '@/lib/utils';

interface Props {
  formId: string;
  fresh: FreshCalculations;
  /** Called when every record has been recalculated. */
  onDone: () => void;
  className?: string;
}

const count = (n: number) => `${n.toLocaleString()} record${n === 1 ? '' : 's'}`;

/** Recalculates every record of a form from its list. */
export function RecalculateButton({ formId, fresh, onDone, className }: Props) {
  const [running, setRunning] = useState(false);
  const [processed, setProcessed] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => { setRunning(false); setProcessed(0); }, [formId]);
  useEffect(() => { if (fresh.running) setRunning(true); }, [fresh.running]);

  const poll = useCallback(async () => {
    const status = await calculationsApi('status', { formId });
    const run = status.runs?.[0];
    if (status.running) { setProcessed(run?.processed || 0); return; }
    setRunning(false);
    setProcessed(0);
    done.current();
    if (!run) return;
    if (run.status === 'failed') toast.error(run.errors?.[0] || 'Recalculation failed');
    else if (run.failed) toast.warning(`Recalculated ${count(run.processed)}, ${count(run.updated)} updated. ${run.errors?.[0] || 'Some values could not be calculated.'}`);
    else toast.success(run.updated ? `Recalculated ${count(run.processed)}, ${count(run.updated)} updated` : `All ${count(run.processed)} already up to date`);
  }, [formId]);

  useEffect(() => {
    if (!running) return;
    let failures = 0;
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try { await poll(); failures = 0; }
      catch (err) { if (++failures >= 5) { setRunning(false); toast.error(err instanceof Error ? err.message : String(err)); } }
      finally { busy = false; }
    }, 1500);
    return () => clearInterval(timer);
  }, [running, poll]);

  if (!fresh.calculated || !fresh.canRun) return null;

  const start = async () => {
    setRunning(true);
    try { await calculationsApi('run', { formId, scope: 'all' }); }
    catch (err) { setRunning(false); toast.error(err instanceof Error ? err.message : String(err)); }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn('h-7 shrink-0 px-2', className)}
      onClick={start}
      disabled={running}
      title="Re-run calculated fields for every row in this form (use after formula or rule changes)"
      data-testid="recalculate-all"
    >
      {running ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Calculator className="h-3.5 w-3.5 mr-1 text-module-query" />}
      {running ? `Recalculating${processed ? ` ${processed.toLocaleString()}` : ''}` : 'Recalculate'}
    </Button>
  );
}
