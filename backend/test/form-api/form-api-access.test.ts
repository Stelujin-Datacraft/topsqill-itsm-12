/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory database for access tests. */
/**
 * Who may use the Form API and Integration Studio's server API.
 * Run: npx tsx test/form-api/form-api-access.test.ts (from backend/)
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

process.env.VIS_STORE_MEMORY = '1';
process.env.VIS_PERSISTENCE = 'memory';

import {
  authorizeFormApi,
  formApiPermission,
  formApiSegments,
  handleFormApiRequest,
  isFormApiHealth,
} from '../../src/engines/form-api.engine';
import { FormApiController } from '../../src/form-api/form-api.controller';
import { FormApiGuard } from '../../src/form-api/form-api.guard';
import { formApiAuth, isOwnFormApi, VisAccessGuard } from '../../src/vis/security/vis-caller';
import { getVisStore } from '../../src/vis/store/vis.store';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ORG_A = uuid(1);
const ORG_B = uuid(2);
const PROJECT_1 = uuid(11);
const PROJECT_2 = uuid(12);
const ALICE = uuid(21);
const BOB = uuid(22);
const FORM_A1 = uuid(31);
const FORM_A2 = uuid(32);
const FORM_B = uuid(33);
const RECORD_A1 = uuid(41);
const RECORD_A2 = uuid(42);
const RECORD_B = uuid(43);

let tables: Record<string, any[]>;
let keys: Record<string, any>;
let sequence = 100;

function reset() {
  tables = {
    user_profiles: [
      { id: ALICE, organization_id: ORG_A },
      { id: BOB, organization_id: ORG_B },
    ],
    forms: [
      { id: FORM_A1, organization_id: ORG_A, project_id: PROJECT_1, reference_id: 'A1', name: 'A1' },
      { id: FORM_A2, organization_id: ORG_A, project_id: PROJECT_2, reference_id: 'A2', name: 'A2' },
      { id: FORM_B, organization_id: ORG_B, project_id: uuid(13), reference_id: 'B', name: 'B' },
    ],
    form_fields: [],
    form_submissions: [
      { id: RECORD_A1, form_id: FORM_A1, submission_ref_id: 'A1-1', submission_data: { x: 1 }, submitted_by: ALICE },
      { id: RECORD_A2, form_id: FORM_A2, submission_ref_id: 'A2-1', submission_data: { x: 2 }, submitted_by: ALICE },
      { id: RECORD_B, form_id: FORM_B, submission_ref_id: 'B-1', submission_data: { x: 3 }, submitted_by: BOB },
    ],
  };
  keys = {};
}

/** `canWrite: false` behaves like row-level security: the write succeeds but touches no row. */
function database(canWrite = true): any {
  return {
    rpc: async (name: string, args: any) => {
      assert.equal(name, 'validate_api_key');
      const key = keys[args.key_hash_param];
      return { data: key ? [key] : [], error: null };
    },
    from(table: string) {
      const filters: Array<(row: any) => boolean> = [];
      let operation = 'select';
      let payload: any;
      const run = () => {
        let rows = tables[table].filter((row) => filters.every((f) => f(row)));
        if (operation === 'insert') {
          rows = [payload].flat().map((value: any) => ({ id: uuid(sequence++), ...value }));
          tables[table].push(...rows);
        } else if (operation !== 'select' && !canWrite) {
          rows = [];
        } else if (operation === 'update') {
          rows.forEach((row) => Object.assign(row, payload));
        } else if (operation === 'delete') {
          tables[table] = tables[table].filter((row) => !rows.includes(row));
        }
        return { data: structuredClone(rows), error: null, count: rows.length };
      };
      const single = async () => {
        const result = run();
        return { ...result, data: result.data[0] ?? null };
      };
      const query: any = {
        select: () => query,
        order: () => query,
        range: () => query,
        limit: () => query,
        eq: (column: string, value: any) => { filters.push((row) => row[column] === value); return query; },
        in: (column: string, values: any[]) => { filters.push((row) => values.includes(row[column])); return query; },
        insert: (value: any) => { operation = 'insert'; payload = value; return query; },
        update: (value: any) => { operation = 'update'; payload = value; return query; },
        delete: () => { operation = 'delete'; return query; },
        maybeSingle: single,
        single,
        then: (resolve: any, reject: any) => Promise.resolve().then(run).then(resolve, reject),
      };
      return query;
    },
  };
}

function addKey(value: string, overrides: any = {}) {
  keys[createHash('sha256').update(value).digest('hex')] = {
    api_key_id: uuid(51),
    organization_id: ORG_A,
    project_id: null,
    allowed_ips: null,
    permissions: { forms: ['read'], submissions: ['read', 'create', 'update', 'delete'] },
    ...overrides,
  };
}

const userClient = { current: database() };
const deps = () => ({
  serviceClient: database(),
  getUser: async (authorization: string) => (
    ({ 'Bearer alice': { id: ALICE }, 'Bearer bob': { id: BOB }, 'Bearer stranger': { id: uuid(99) } } as any)[authorization] ?? null
  ),
  getUserClient: () => userClient.current,
});

async function call(method: string, route: string, credentials: any = {}, body?: any) {
  const url = `http://app.test/api/form-api${route}`;
  const segments = formApiSegments(new URL(url).pathname);
  const auth = await authorizeFormApi({ method, segments, clientIp: '10.0.0.1', ...credentials }, deps());
  if (!auth.ok) return { status: auth.status, code: auth.code, body: null as any };
  const response = await handleFormApiRequest(
    new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body) }),
    auth.caller,
  );
  const json: any = await response.json();
  return { status: response.status, code: json.error?.code, body: json.data };
}

const alice = { authorization: 'Bearer alice' };
const key = { apiKey: 'tsk_good' };

const tests: Array<[string, () => Promise<void> | void]> = [
  ['the edge function copy matches the engine', () => {
    const root = path.resolve(__dirname, '../../..');
    assert.equal(
      fs.readFileSync(path.join(root, 'supabase/functions/form-api/handler.ts'), 'utf8'),
      fs.readFileSync(path.join(root, 'backend/src/engines/form-api.engine.ts'), 'utf8'),
      'Run "npm run sync:form-api" in backend/',
    );
  }],

  ['every route but health needs a caller', async () => {
    const routes: Array<[string, string]> = [
      ['GET', '/forms'],
      ['GET', `/forms/${FORM_A1}`],
      ['GET', `/forms/${FORM_A1}/records`],
      ['POST', `/forms/${FORM_A1}/records`],
      ['POST', `/forms/${FORM_A1}/records/bulk`],
      ['PUT', `/forms/${FORM_A1}/records/${RECORD_A1}`],
      ['PATCH', `/forms/${FORM_A1}/records/${RECORD_A1}`],
      ['DELETE', `/forms/${FORM_A1}/records/${RECORD_A1}`],
      ['DELETE', `/forms/${FORM_A1}/records/bulk`],
    ];
    const before = structuredClone(tables);
    for (const [method, route] of routes) {
      assert.equal((await call(method, route)).status, 401, `${method} ${route} without a login`);
      assert.equal((await call(method, route, { authorization: 'Bearer anon-key' })).status, 401, `${method} ${route} with the public key`);
      assert.equal((await call(method, route, { apiKey: 'tsk_wrong' })).status, 401, `${method} ${route} with a wrong key`);
      const direct = await handleFormApiRequest(new Request(`http://app.test/form-api${route}`, { method }), null);
      assert.equal(direct.status, 401, `${method} ${route} reaching the handler with no caller`);
    }
    assert.deepEqual(tables, before);
    assert.equal(isFormApiHealth('GET', ['health']), true);
    assert.equal(isFormApiHealth('POST', ['health']), false);
    assert.equal(isFormApiHealth('GET', ['health', 'forms']), false);
  }],

  ['the Nest controller is behind the guard', async () => {
    const guards = Reflect.getMetadata('__guards__', FormApiController) || [];
    assert.ok(guards.includes(FormApiGuard));
    const { getUser, getUserClient, serviceClient } = deps();
    const guard = new FormApiGuard({
      getServiceClient: () => serviceClient,
      getUserFromToken: getUser,
      getClientForUser: getUserClient,
    } as any);
    const attempt = (url: string, headers: any = {}) => {
      const req: any = { method: 'GET', originalUrl: url, headers, ip: '10.0.0.1' };
      return guard.canActivate({
        switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ on: () => undefined }) }),
      } as any);
    };
    await assert.rejects(attempt('/api/form-api/forms'), (e: any) => e.getStatus() === 401);
    assert.equal(await attempt('/api/form-api/health'), true);
    assert.equal(await attempt('/api/form-api/forms', { authorization: 'Bearer alice' }), true);
  }],

  ['a signed-in user reaches only their own organization', async () => {
    const list = await call('GET', '/forms', alice);
    assert.deepEqual(list.body.map((f: any) => f.id), [FORM_A1, FORM_A2]);
    for (const form of [FORM_B, 'B']) {
      assert.equal((await call('GET', `/forms/${form}/records`, alice)).status, 404);
      assert.equal((await call('POST', `/forms/${form}/records`, alice, { data: {} })).status, 404);
      assert.equal((await call('DELETE', `/forms/${form}/records/${RECORD_B}`, alice)).status, 404);
    }
    assert.equal((await call('GET', '/forms', { authorization: 'Bearer stranger' })).status, 403);
    assert.equal(tables.form_submissions.length, 3);
  }],

  ['a record is reached only through its own form', async () => {
    for (const record of [RECORD_B, 'B-1', RECORD_A2]) {
      assert.equal((await call('GET', `/forms/${FORM_A1}/records/${record}`, key)).status, 404);
      assert.equal((await call('PATCH', `/forms/${FORM_A1}/records/${record}`, key, { data: { x: 9 } })).status, 404);
      assert.equal((await call('DELETE', `/forms/${FORM_A1}/records/${record}`, key)).status, 404);
    }
    const bulk = await call('DELETE', `/forms/${FORM_A1}/records/bulk`, key, { ids: [RECORD_A1, RECORD_A2, RECORD_B] });
    assert.deepEqual(bulk.body, { deleted: 1, ids: [RECORD_A1] });
    assert.deepEqual(tables.form_submissions.map((r) => r.id), [RECORD_A2, RECORD_B]);
  }],

  ['a user cannot record a change as someone else', async () => {
    const created = await call('POST', `/forms/${FORM_A1}/records`, alice, { data: {}, submitted_by: BOB });
    assert.equal(created.body.submitted_by, ALICE);
    const updated = await call('PATCH', `/forms/${FORM_A1}/records/${RECORD_A1}`, alice, { data: {}, approved_by: BOB });
    assert.equal(updated.body.approved_by, ALICE);
  }],

  ['a write blocked by the database rules is reported', async () => {
    userClient.current = database(false);
    assert.equal((await call('PATCH', `/forms/${FORM_A1}/records/${RECORD_A1}`, alice, { data: { x: 5 } })).status, 403);
    assert.equal((await call('DELETE', `/forms/${FORM_A1}/records/${RECORD_A1}`, alice)).status, 403);
  }],

  ['an API key works within its permissions, project and address list', async () => {
    assert.equal((await call('GET', `/forms/${FORM_A1}/records`, key)).status, 200);
    assert.equal((await call('GET', '/forms', { authorization: 'Bearer tsk_good' })).status, 200);
    assert.equal((await call('GET', `/forms/${FORM_B}/records`, key)).status, 404);

    addKey('tsk_read', { permissions: { forms: ['read'], submissions: ['read'] } });
    const readOnly = { apiKey: 'tsk_read' };
    assert.equal((await call('GET', `/forms/${FORM_A1}/records`, readOnly)).status, 200);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const route = `/forms/${FORM_A1}/records${method === 'POST' ? '' : `/${RECORD_A1}`}`;
      assert.equal((await call(method, route, readOnly, {})).code, 'PERMISSION_DENIED', method);
    }

    addKey('tsk_project', { project_id: PROJECT_1 });
    assert.deepEqual((await call('GET', '/forms', { apiKey: 'tsk_project' })).body.map((f: any) => f.id), [FORM_A1]);
    assert.equal((await call('GET', `/forms/${FORM_A2}/records`, { apiKey: 'tsk_project' })).status, 404);

    addKey('tsk_ip', { allowed_ips: ['192.0.2.1'] });
    assert.equal((await call('GET', '/forms', { apiKey: 'tsk_ip' })).code, 'IP_NOT_ALLOWED');
    assert.equal((await call('GET', '/forms', { apiKey: 'tsk_ip', clientIp: '192.0.2.1' })).status, 200);
  }],

  ['an API key may name only its own users', async () => {
    const route = `/forms/${FORM_A1}/records`;
    assert.equal((await call('POST', route, key, { data: {}, submitted_by: ALICE })).body.submitted_by, ALICE);
    assert.equal((await call('POST', route, key, { data: {}, submitted_by: BOB })).code, 'INVALID_USER');
    assert.equal((await call('POST', route, key, { data: {} })).body.submitted_by, null);
  }],

  ['permissions follow the method, whatever the letter case', () => {
    assert.deepEqual(formApiPermission('DELETE', ['forms', FORM_A1, 'records', 'bulk']), { resource: 'submissions', action: 'delete' });
    assert.deepEqual(formApiPermission('post', ['forms', FORM_A1, 'Records']), { resource: 'submissions', action: 'create' });
    assert.deepEqual(formApiPermission('GET', ['forms', FORM_A1, 'fields']), { resource: 'forms', action: 'read' });
  }],

  ['Studio passes a session on only to this app', () => {
    const hosts = ['app.test'];
    assert.equal(isOwnFormApi('https://app.test/api/form-api', hosts), true);
    assert.equal(isOwnFormApi('https://evil.test/api/form-api', hosts), false);
    assert.equal(isOwnFormApi('https://app.test.evil.test/api/form-api', hosts), false);
    assert.equal(isOwnFormApi('https://app.test@evil.test/api/form-api', hosts), false);
    assert.equal(isOwnFormApi('https://app.test/other', hosts), false);

    const store = getVisStore();
    const caller = { organizationId: ORG_A, authorization: 'Bearer alice', appHosts: hosts };
    assert.deepEqual(formApiAuth(store, null, 'https://app.test/api/form-api', ORG_A, caller), {
      type: 'BEARER_TOKEN', extra: { token: 'alice' },
    });
    assert.equal(formApiAuth(store, null, 'https://evil.test/api/form-api', ORG_A, caller), undefined);

    const secret = store.create('credentials', { _secretPayload: 'tsk_saved' } as any);
    const connection: any = store.create('connections', {
      organizationId: ORG_A, baseUrl: 'https://other.test/form-api', authType: 'BEARER', credentialRefId: secret.id,
    } as any);
    assert.equal((formApiAuth(store, connection, connection.baseUrl, ORG_A)?.extra as any).token, 'tsk_saved');
    assert.equal(formApiAuth(store, connection, 'https://evil.test/form-api', ORG_A), undefined);
    assert.equal(formApiAuth(store, connection, connection.baseUrl, ORG_B), undefined);
  }],

  ['Studio needs a login and keeps organizations apart', async () => {
    const store = getVisStore();
    const own: any = store.create('integrations', { organizationId: ORG_A, name: 'own' } as any);
    const other: any = store.create('integrations', { organizationId: ORG_B, name: 'other' } as any);
    const run: any = store.create('executions', { integrationId: other.id } as any);
    const guard = new VisAccessGuard(
      { getAllAndOverride: () => false } as any,
      { getOrgIdForUser: async (id: string) => (id === ALICE ? ORG_A : null) } as any,
    );
    const attempt = (route: string, extra: any = {}) => guard.canActivate({
      getHandler: () => null,
      getClass: () => null,
      switchToHttp: () => ({ getRequest: () => ({ path: route, headers: { host: 'app.test' }, user: { id: ALICE }, ...extra }) }),
    } as any);
    const status = (code: number) => (error: any) => error.getStatus() === code;

    await assert.rejects(attempt('/api/vis/integrations', { user: undefined }), status(401));
    await assert.rejects(attempt('/api/vis/integrations', { user: { id: BOB } }), status(403));
    assert.equal(await attempt(`/api/vis/integrations/${own.id}`), true);
    await assert.rejects(attempt(`/api/vis/integrations/${other.id}`), status(404));
    await assert.rejects(attempt(`/api/vis/executions/${run.id}`), status(404));
    await assert.rejects(attempt('/api/vis/logs', { query: { integrationId: other.id } }), status(404));
    await assert.rejects(attempt('/api/vis/anything', { body: { integrationId: other.id } }), status(404));
  }],
];

async function main() {
  console.log = () => undefined;
  for (const [name, test] of tests) {
    reset();
    addKey('tsk_good');
    userClient.current = database();
    await test();
    process.stdout.write(`PASS ${name}\n`);
  }
  process.stdout.write(`form-api-access: ${tests.length} passed\n`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
