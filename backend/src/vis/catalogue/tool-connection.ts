/** Saved connections to catalogue tools: their sign-in, sample and reader for runs. */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DirectionConfig } from '../core/types/index';
import type { SourceReader } from '../executions/source-processor';
import { openSecret, sealSecret } from '../security/secret-provider';
import type { VisRecord, VisStore } from '../store/vis.store';
import { directFetch, midFetch } from '../mid/mid-fetch';
import { ToolClient, type ToolClientOptions } from './tool-client';
import { findTool, type ToolDefinition, type ToolList, type ToolValues } from './tools';
import { withOwnAuth } from './own-details';

/** What a catalogue connection keeps next to its encrypted sign-in. */
export interface ToolConfig {
  tool?: string;
  list?: string;
  values?: ToolValues;
  /** Uses made-up records instead of an account. */
  sample?: boolean;
  /** MID server that reaches this connection. */
  mid?: string;
}

export const configOf = (conn: VisRecord | null | undefined): ToolConfig => (conn?.config as ToolConfig | undefined) || {};

/** The catalogue tool a connection belongs to, or undefined for a connection set up by hand. */
export function toolOf(conn: VisRecord | null | undefined): ToolDefinition | undefined {
  return findTool(configOf(conn).tool);
}

export function listOf(tool: ToolDefinition, key: unknown): ToolList {
  const list = tool.lists.find((entry) => entry.key === key);
  if (!list) throw new BadRequestException(`Choose what to bring in from ${tool.name}.`);
  return list;
}

/** The saved sign-in. It is only used for the organization that saved it. */
export function savedValues(store: VisStore, conn: VisRecord, organizationId: string | null | undefined): ToolValues {
  if (!organizationId || conn.organizationId !== organizationId) throw new NotFoundException('Connection not found');
  const sealed = store.get('credentials', String(conn.credentialRefId))?._secretPayload;
  if (typeof sealed !== 'string') throw new BadRequestException(`"${conn.name}" has no saved sign-in. Update it on the connection.`);
  return { ...configOf(conn).values, ...JSON.parse(openSecret(sealed)) };
}

export function clientOptions(tool: ToolDefinition, values: ToolValues, conn: { mid?: string; organizationId?: string | null; sample?: boolean }, patient = false, store?: VisStore, credentialId?: string): ToolClientOptions {
  const ready = withOwnAuth(tool, values);
  const mid = conn.mid;
  const fetcher = conn.sample ? undefined
    : mid && conn.organizationId ? midFetch(mid, conn.organizationId, values)
      : ready.reach === 'mid' ? undefined
        : directFetch(ready.reach === 'either' || ready.fields.some((field) => field.key === 'server'));
  return {
    patient,
    sample: Boolean(conn.sample),
    fetcher: fetcher ?? ready.fetcher?.(values),
    save: store && credentialId ? (next) => {
      const sealed = store.get('credentials', credentialId);
      if (!sealed) return;
      const open = Object.fromEntries(ready.fields.filter((field) => !field.secret).map((field) => [field.key, next[field.key]]).filter(([, value]) => value));
      store.update('credentials', credentialId, { _secretPayload: sealSecret(JSON.stringify(Object.fromEntries(Object.entries(next).filter(([key]) => !(key in open))))), updatedAt: new Date().toISOString() });
    } : undefined,
  };
}

export function clientFor(tool: ToolDefinition, values: ToolValues, options: ToolClientOptions): ToolClient {
  return new ToolClient(withOwnAuth(tool, values), values, options);
}

/** Reads the connection's lists. */
export function savedClient(store: VisStore, conn: VisRecord, organizationId: string | null | undefined, patient = false): ToolClient {
  const tool = toolOf(conn)!;
  const values = savedValues(store, conn, organizationId);
  return clientFor(tool, values, clientOptions(tool, values, { mid: configOf(conn).mid, organizationId, sample: configOf(conn).sample }, patient, store, String(conn.credentialRefId)));
}

const SAMPLE_SIZE = 25;

export interface ToolSample {
  list: string;
  count: number;
  /** One record with every field the first records have. */
  record: Record<string, unknown> | null;
}

export async function readSample(client: ToolClient, list: ToolList): Promise<ToolSample> {
  const { records } = await client.page(list, client.start(list, SAMPLE_SIZE), 0);
  const seen = records.slice(0, SAMPLE_SIZE);
  if (!seen.length) return { list: list.key, count: 0, record: null };
  const filled = (row: Record<string, unknown>) => Object.values(row).filter((value) => value !== null && value !== '').length;
  const fullest = seen.reduce((best, row) => (filled(row) > filled(best) ? row : best));
  const everyField = Object.fromEntries(seen.flatMap((row) => Object.keys(row)).map((name) => [name, null]));
  return { list: list.key, count: records.length, record: { ...everyField, ...fullest } };
}

export async function testToolConnection(store: VisStore, conn: VisRecord, organizationId: string | null | undefined) {
  const tool = toolOf(conn)!;
  const list = listOf(tool, configOf(conn).list);
  try {
    const client = savedClient(store, conn, organizationId);
    await client.check();
    const sample = await readSample(client, list);
    const note = sample.count ? `${tool.name} answered with ${list.label.toLowerCase()}.` : `${tool.name} answered, but has no ${list.label.toLowerCase()} this sign-in can see.`;
    return { ok: true, status: 200, data: { note }, probed: list.label };
  } catch (error) {
    const status = error instanceof Error && 'httpStatus' in error ? (error as { httpStatus?: number }).httpStatus : undefined;
    return { ok: false, status, error: error instanceof Error ? error.message : String(error), probed: list.label };
  }
}

export function createToolReader(
  store: VisStore,
  conn: VisRecord,
  direction: DirectionConfig,
  organizationId: string | null | undefined,
): SourceReader {
  const tool = toolOf(conn)!;
  const list = listOf(tool, direction.endpointConfig?.list ?? configOf(conn).list);
  const client = savedClient(store, conn, organizationId, true);
  const empty = Object.fromEntries(
    (direction.mappings || [])
      .filter((mapping) => mapping.defaultValue === undefined)
      .map((mapping) => [mapping.sourceField, null]),
  );
  const seen = new Set<string>();
  let url: string | null = client.start(list);
  let read = 0;

  return {
    async readPage() {
      if (!url) return { items: [], done: true };
      seen.add(url);
      const page = await client.page(list, url, read);
      read += page.records.length;
      url = page.next && !seen.has(page.next) ? page.next : null;
      return { items: page.records.map((record) => ({ ...empty, ...record })), done: !url };
    },
  };
}
