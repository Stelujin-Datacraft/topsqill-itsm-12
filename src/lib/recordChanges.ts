/** Live notifications that a form's records were added, changed or deleted. */

/* eslint-disable @typescript-eslint/no-explicit-any -- Works with any Supabase-compatible client. */
interface RealtimeClient {
  channel: (name: string) => any;
  removeChannel: (channel: any) => unknown;
}

/** Wait this long after the last change, because one save can change many records. */
const SETTLE_MS = 500;
/** During a steady stream of changes (an import, a data feed), still update this often. */
const MAX_WAIT_MS = 5000;

const FORM_IN_QUERY = /\b(?:FROM|JOIN)\s+["'“”]?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/gi;

/** Forms a report query reads. Empty for anything but a plain SELECT, which must not be run again by itself. */
export function formsReadByQuery(query: string | undefined): string[] {
  if (!query || !/^\s*SELECT\b/i.test(query)) return [];
  return [...new Set([...query.matchAll(FORM_IN_QUERY)].map(match => match[1].toLowerCase()))];
}

/**
 * Collects a burst of changes into one call. Nothing runs while the page is hidden;
 * the update happens once when it is shown again.
 */
export function createChangeBatcher(run: () => void, isHidden: () => boolean = () => false) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstChange = 0;
  let waiting = false;
  const flush = () => {
    timer = undefined;
    firstChange = 0;
    if (isHidden()) { waiting = true; return; }
    waiting = false;
    run();
  };
  return {
    changed() {
      const now = Date.now();
      firstChange ||= now;
      clearTimeout(timer);
      timer = setTimeout(flush, Math.max(0, Math.min(SETTLE_MS, firstChange + MAX_WAIT_MS - now)));
    },
    shown() { if (waiting && !isHidden()) flush(); },
    stop() { clearTimeout(timer); waiting = false; },
  };
}

/** One connection per form, shared by every chart, card and table on the page that uses it. */
export function createRecordChanges(client: RealtimeClient) {
  const forms = new Map<string, { channel: any; listeners: Set<() => void> }>();
  let sequence = 0;

  return function subscribe(formId: string, listener: () => void): () => void {
    let entry = forms.get(formId);
    if (!entry) {
      const listeners = new Set<() => void>();
      const notify = () => [...listeners].forEach(l => l());
      const change = (event: string, filter?: string) => ({ event, schema: 'public', table: 'form_submissions', ...(filter && { filter }) });
      const own = `form_id=eq.${formId}`;
      let joined = false;
      const channel = client
        .channel(`record-changes-${formId}-${++sequence}`)
        .on('postgres_changes', change('INSERT', own), notify)
        .on('postgres_changes', change('UPDATE', own), notify)
        // Deletes carry only the record ID, so they cannot be limited to one form.
        .on('postgres_changes', change('DELETE'), notify)
        .subscribe((status: string) => {
          if (status !== 'SUBSCRIBED') return;
          // Changes made while the connection was down were not delivered.
          if (joined) notify();
          joined = true;
        });
      entry = { channel, listeners };
      forms.set(formId, entry);
    }
    const { channel, listeners } = entry;
    // Wrapped so that the same function can be registered more than once.
    const own = () => listener();
    listeners.add(own);
    return () => {
      if (!listeners.delete(own) || listeners.size) return;
      forms.delete(formId);
      void client.removeChannel(channel);
    };
  };
}
