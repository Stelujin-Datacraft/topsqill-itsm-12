/** Reads records from a REST source connection. */
import type { RestConnector } from '../connectors/rest.connector';
import type { SourceReader } from './source-processor';

type Row = Record<string, unknown>;

const LIST_KEYS = ['resources', 'devices', 'items', 'records', 'results', 'rows', 'value', 'data'];

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** The list of records in a response, or null when there is none. */
export function recordsIn(body: unknown): Row[] | null {
  if (Array.isArray(body)) return body.filter(isRow);
  if (!isRow(body)) return null;
  for (const key of LIST_KEYS) {
    if (Array.isArray(body[key])) return (body[key] as unknown[]).filter(isRow);
  }
  if (isRow(body.data)) return recordsIn(body.data);
  const lists = Object.values(body).filter((value) => Array.isArray(value) && value.length > 0 && value.every(isRow));
  return lists.length === 1 ? (lists[0] as Row[]) : null;
}

function nextLink(body: unknown): string | null {
  if (!isRow(body)) return null;
  const links = [body.links, body._links, body.paging, body.pagination].filter(isRow);
  for (const value of [body.next, body.next_url, body.nextUrl, body.nextLink, body['@odata.nextLink'], ...links.map((l) => l.next)]) {
    const link = isRow(value) ? value.href : value;
    if (typeof link === 'string' && link) return link;
  }
  return null;
}

function reportedTotal(body: unknown): number {
  if (!isRow(body)) return 0;
  const meta = isRow(body.meta) ? body.meta : {};
  const pagination = isRow(meta.pagination) ? meta.pagination : {};
  return Math.max(0, ...[body.total, body.total_count, meta.total, pagination.total].map(Number).filter(Number.isFinite));
}

export function createRestSourceReader(opts: {
  connector: RestConnector;
  baseUrl: string;
  path: string;
  warn: (message: string) => void;
}): SourceReader {
  const start = `${opts.baseUrl.replace(/\/$/, '')}/${opts.path.replace(/^\//, '')}`;
  const seen = new Set<string>();
  let url: string | null = start;
  let read = 0;

  return {
    async readPage() {
      if (!url) return { items: [], done: true };
      const current: string = url;
      // A key can be part of the query, so it is left out of messages.
      const shown = current.split('?')[0];
      seen.add(current);
      const res = await opts.connector.request('GET', current, {}, { correlationId: `source-${Date.now()}` });
      if (!res.ok) throw new Error(`Could not read the source at ${shown}: ${res.error}`);
      const items = recordsIn(res.data);
      if (!items) throw new Error(`The source at ${shown} did not return a list of records`);
      read += items.length;

      url = null;
      const link = nextLink(res.data);
      if (link) {
        const next = new URL(link, current);
        // The source's key must not be sent to another server.
        if (next.origin === new URL(start).origin && !seen.has(next.href)) url = next.href;
      }
      const total = reportedTotal(res.data);
      if (!url && total > read) {
        opts.warn(`The source reports ${total} records but returned ${read}. Raise the page size in the connection's list path to read the rest.`);
      }
      return { items, done: !url };
    },
  };
}
