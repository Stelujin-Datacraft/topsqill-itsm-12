import { useEffect, useRef, useState } from 'react';
import { backend as supabase } from '@/services/api';
import { createChangeBatcher, createRecordChanges } from '@/lib/recordChanges';

const subscribe = createRecordChanges(supabase);

/** Calls `onChange` shortly after records of any of these forms are added, changed or deleted. */
export function useOnRecordChanges(formIds: Array<string | null | undefined>, onChange: () => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  const key = [...new Set(formIds.filter(Boolean))].sort().join(',');

  useEffect(() => {
    if (!key) return;
    const batch = createChangeBatcher(() => latest.current(), () => document.hidden);
    const stops = key.split(',').map(formId => subscribe(formId, batch.changed));
    document.addEventListener('visibilitychange', batch.shown);
    return () => {
      batch.stop();
      stops.forEach(stop => stop());
      document.removeEventListener('visibilitychange', batch.shown);
    };
  }, [key]);
}

/** A number that goes up when records of these forms change. Add it to the dependencies of a data-loading effect. */
export function useRecordsVersion(...formIds: Array<string | null | undefined>): number {
  const [version, setVersion] = useState(0);
  useOnRecordChanges(formIds, () => setVersion(v => v + 1));
  return version;
}
