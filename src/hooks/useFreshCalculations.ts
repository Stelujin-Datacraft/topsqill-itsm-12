import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { backend as supabase } from '@/services/api';
import { calculationsApi } from '@/lib/calculations/server';

type Values = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- Form values vary by field type.
interface Row { id: string; submission_data?: Values }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SETTLE_MS = 150;
const BATCH = 200;
const withoutCalculations = new Map<string, number>();

export function patchRows<T extends Row>(rows: T[], changes: Record<string, Values>): T[] {
  let touched = false;
  const next = rows.map(r => {
    const c = changes[r.id];
    if (!c) return r;
    touched = true;
    return { ...r, submission_data: { ...(r.submission_data || {}), ...c } };
  });
  return touched ? next : rows;
}

export interface FreshCalculations {
  /** The form has calculations that can be updated in the background. */
  calculated: boolean;
  canRun: boolean;
  running: boolean;
  calculating: boolean;
  /** Check the visible rows again. */
  recheck: () => void;
}

/**
 * Recalculates the rows on screen after they are shown. Only values that changed are returned to `onChanges`.
 * `live` also applies changes made to these records by others.
 */
export function useFreshCalculations(formId: string | undefined, rows: Row[], onChanges: (changes: Record<string, Values>) => void, live = false): FreshCalculations {
  const [state, setState] = useState({ calculated: false, canRun: false, running: false });
  const [calculating, setCalculating] = useState(false);
  const [round, setRound] = useState(0);
  const done = useRef(new Set<string>());
  const apply = useRef(onChanges);
  apply.current = onChanges;
  const current = useRef<string>();
  useEffect(() => {
    current.current = formId;
    return () => { current.current = undefined; };
  }, [formId]);

  const ids = useMemo(() => [...new Set(rows.map(r => r.id).filter(id => UUID.test(id)))], [rows]);
  const key = ids.join(',');

  useEffect(() => {
    done.current = new Set();
    setState({ calculated: false, canRun: false, running: false });
  }, [formId]);

  useEffect(() => {
    if (!formId || !key) return;
    if (Date.now() - (withoutCalculations.get(formId) || 0) < 60_000) return;
    const due = key.split(',').filter(id => !done.current.has(id));
    if (!due.length) return;
    // Results still apply after paging on, because the rows may already be on screen again.
    const same = () => current.current === formId;
    const timer = setTimeout(async () => {
      due.forEach(id => done.current.add(id));
      setCalculating(true);
      try {
        for (let i = 0; i < due.length && same(); i += BATCH) {
          const part = due.slice(i, i + BATCH);
          const res = await calculationsApi('refresh', { formId, ids: part, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
          if (!same()) return;
          if (!res.calculated) { withoutCalculations.set(formId, Date.now()); return; }
          setState({ calculated: true, canRun: !!res.canRun, running: !!res.running });
          if (Object.keys(res.changes || {}).length) apply.current(res.changes);
        }
      } catch (err) {
        due.forEach(id => done.current.delete(id));
        console.warn('Calculated values could not be refreshed:', err);
      } finally {
        if (same()) setCalculating(false);
      }
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [formId, key, round]);

  useEffect(() => {
    if (!formId || !live || !state.calculated) return;
    let pending: Record<string, Values> = {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel(`calculated-values-${formId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'form_submissions', filter: `form_id=eq.${formId}` }, payload => {
        const row = payload.new as Row;
        if (!row?.id || !row.submission_data) return;
        pending[row.id] = row.submission_data;
        timer ??= setTimeout(() => { const c = pending; pending = {}; timer = undefined; apply.current(c); }, 300);
      })
      .subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [formId, live, state.calculated]);

  const recheck = useCallback(() => { done.current = new Set(); setRound(n => n + 1); }, []);
  return { ...state, calculating, recheck };
}
