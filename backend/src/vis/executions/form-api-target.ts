/**
 * Writes records through the TopSqill Form API.
 *
 * The Form API stores values by field ID, answers with { success, data } and finds
 * records with filter[<field id>]. Mappings use field names, so they are translated here.
 */
import { isDeepStrictEqual } from 'node:util';
import { formApiErrorMessage, type InternalApplicationConnector } from '../connectors/internal-app.connector';
import type { ConnectorResult } from '../core/connectors/index';
import type { TargetAdapter } from './record-pipeline';

type Values = Record<string, unknown>;

export function isFormApiUrl(baseUrl: string): boolean {
  try {
    return /\/form-api\/?$/i.test(new URL(baseUrl).pathname);
  } catch {
    return false;
  }
}

function fail(res: ConnectorResult, action: string): never {
  const status = res.status ? ` (HTTP ${res.status})` : '';
  const body = res.data as any;
  const reason = body?.error?.message || formApiErrorMessage(res);
  throw Object.assign(new Error(`Could not ${action}${status}${reason ? `: ${reason}` : ''}`), {
    code: 'TARGET_ERROR',
    httpStatus: res.status,
    // Without a status the request never got an answer. Trying again is safe because the form is searched first.
    retryable: !res.status || res.status === 429 || res.status >= 500,
  });
}

/** A problem with the mapping or the record, which trying again cannot fix. */
function invalid(code: string, message: string): Error {
  return Object.assign(new Error(message), { code, retryable: false });
}

const SHARED_NAME = '';

const isBlank = (value: unknown) => value === undefined || value === null || String(value).trim() === '';

export function createFormApiTargetAdapter(opts: {
  connector: InternalApplicationConnector;
  formId: string;
  matchFields: string[];
}): TargetAdapter {
  const { connector, formId, matchFields } = opts;
  const ctx = { correlationId: `target-${Date.now()}` };
  /** Values of records found by findByKeys, so an update that changes nothing is not sent. */
  const found = new Map<string, Values>();
  let fields: Promise<Map<string, string>> | null = null;

  const loadFields = async () => {
    const res = await connector.getFieldMetadata(formId, ctx);
    if (!res.ok) fail(res, 'read the form fields');
    const ids = new Map<string, string>();
    for (const field of (res.data as any).fields) {
      const id = String(field.id);
      const name = String(field.name).trim().toLowerCase();
      ids.set(name, ids.has(name) ? SHARED_NAME : id);
      ids.set(id.toLowerCase(), id);
    }
    return ids;
  };

  const fieldId = async (name: string) => {
    fields ??= loadFields().catch((error) => {
      fields = null;
      throw error;
    });
    const id = (await fields).get(name.trim().toLowerCase());
    if (id === undefined) throw invalid('MAPPING_ERROR', `The form has no field named "${name}"`);
    if (id === SHARED_NAME) throw invalid('MAPPING_ERROR', `The form has more than one field named "${name}"`);
    return id;
  };

  const byFieldId = async (payload: Values) => {
    const data: Values = {};
    for (const [name, value] of Object.entries(payload)) {
      if (value !== undefined) data[await fieldId(name)] = value;
    }
    return data;
  };

  return {
    async findByKeys(keys) {
      const wanted: Array<[string, string]> = [];
      for (const name of matchFields) {
        if (isBlank(keys[name])) {
          // Without a value to match on, every run would add the same record again.
          throw invalid('VALIDATION_ERROR', `"${name}" is empty, so this record cannot be matched`);
        }
        wanted.push([await fieldId(name), String(keys[name])]);
      }
      const query = Object.fromEntries(wanted.map(([id, value]) => [`filter[${id}]`, value]));
      const res = await connector.searchRecords(formId, { ...query, limit: 10 }, ctx);
      if (!res.ok) fail(res, 'search the form');
      const rows = (res.data as any)?.data;
      if (!Array.isArray(rows)) fail({ ...res, data: null }, 'search the form');
      // Checked again here so a server that ignores the filter can never cause the wrong record to be changed.
      const hit = rows.find((row: any) => wanted.every(([id, value]) => String(row?.submission_data?.[id] ?? '') === value));
      if (!hit?.id) return null;
      found.set(String(hit.id), hit.submission_data);
      return { id: String(hit.id) };
    },

    async create(payload) {
      const res = await connector.createRecord(formId, { data: await byFieldId(payload) }, ctx);
      if (!res.ok) fail(res, 'create the record');
      const id = (res.data as any)?.data?.id;
      if (!id) fail({ ...res, data: null }, 'read the ID of the new record');
      return { id: String(id), status: res.status };
    },

    async update(id, payload) {
      const data = await byFieldId(payload);
      const current = found.get(id);
      found.delete(id);
      if (current && Object.entries(data).every(([key, value]) => isDeepStrictEqual(current[key], value))) {
        return { id, unchanged: true };
      }
      const res = await connector.patchRecord(formId, id, { data }, ctx);
      if (!res.ok) fail(res, 'update the record');
      return { id, status: res.status };
    },
  };
}
