/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory database and HTTP servers for tests. */
/**
 * Integration Studio runs from a REST source into a form, over HTTP.
 * Run: npm run test:vis:form-runs (from backend/)
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.VIS_STORE_MEMORY = '1';
process.env.VIS_PERSISTENCE = 'memory';

import { authorizeFormApi, formApiSegments, handleFormApiRequest } from '../../src/engines/form-api.engine';
import { VisService } from '../../src/vis/integrations/vis.service';
import { inMemoryDatabase } from '../form-api/in-memory-database';

const ORG = 'org-a';
const ALICE = 'alice';
const FORM = '00000000-0000-4000-8000-000000000001';
const [HOSTNAME, SYSTEM, NOTES] = ['f-host', 'f-os', 'f-notes'];

const record = (n: number) => `00000000-0000-4000-8000-00000000010${n}`;

let tables: Record<string, any[]>;
let source: (req: IncomingMessage) => { status?: number; body: unknown };
let sourceRequests: IncomingMessage[] = [];
let writes: string[] = [];
let failWrites = 0;

async function serve(handler: (req: IncomingMessage, body: string) => Promise<{ status: number; body: string }>) {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      const result = await handler(req, body);
      res.writeHead(result.status, { 'content-type': 'application/json' }).end(result.body);
    });
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const formApi = async (req: IncomingMessage, body: string) => {
  const url = new URL(req.url!, 'http://app.test');
  const db = inMemoryDatabase({ tables, keys: {} });
  if (req.method !== 'GET') {
    writes.push(req.method!);
    if (failWrites > 0) {
      failWrites -= 1;
      return { status: 422, body: JSON.stringify({ success: false, error: { message: 'Not accepted' } }) };
    }
  }
  const auth = await authorizeFormApi(
    { method: req.method!, segments: formApiSegments(url.pathname), clientIp: '10.0.0.1', authorization: req.headers.authorization },
    {
      serviceClient: db,
      getUser: async (authorization: string) => (authorization === 'Bearer alice' ? { id: ALICE } : null),
      getUserClient: () => db,
    } as any,
  );
  if (!auth.ok) return { status: auth.status, body: JSON.stringify({ success: false, error: { message: auth.message } }) };
  const response = await handleFormApiRequest(new Request(url, { method: req.method, body: body || undefined }), auth.caller);
  return { status: response.status, body: await response.text() };
};

let appHost = '';
let sourceHost = '';
const vis = new VisService();
const caller = () => ({ organizationId: ORG, authorization: 'Bearer alice', appHosts: [appHost] });
const values = () => tables.form_submissions.map((row) => row.submission_data);

async function integration(overrides: { source?: any; match?: string } = {}) {
  const from: any = vis.createConnection({
    name: 'Source', kind: 'REST_API', baseUrl: `http://${sourceHost}`, authType: 'NONE',
    allowPrivateNetwork: true, config: { listPath: '/devices' }, organizationId: ORG, ...overrides.source,
  });
  const to: any = vis.createConnection({
    name: 'Form API', kind: 'INTERNAL_APPLICATION_API', baseUrl: `http://${appHost}/api/form-api`, authType: 'NONE',
    allowPrivateNetwork: true, organizationId: ORG,
  });
  const { id }: any = vis.createIntegration({
    organizationId: ORG,
    name: 'Devices',
    promptText: 'Get all devices from ServiceNow every 15 minutes and create or update records in our internal Device form.',
  });
  await vis.analyzeIntegration(id);
  vis.setDirectionConnections(id, { sourceConnectionId: from.id, targetConnectionId: to.id, selectedFormId: FORM });
  vis.saveMappings(id, [
    { id: 'm1', sourceField: 'host', targetField: 'Hostname', enabled: true, confidence: 'HIGH' },
    { id: 'm2', sourceField: 'os', targetField: 'OS', enabled: true, confidence: 'HIGH' },
  ] as any);
  vis.setMatchingStrategy(id, {
    mode: 'SINGLE', sourceFields: ['host'], targetFields: [overrides.match || 'Hostname'], ifFound: 'UPDATE', ifNotFound: 'CREATE',
  } as any);
  return id as string;
}

const run = (id: string) => vis.createExecution(id, { awaitCompletion: true }, caller()) as Promise<any>;
const counts = (e: any) => [e.recordsRead, e.recordsCreated, e.recordsUpdated, e.recordsSkipped, e.recordsFailed];
const errors = (e: any) => e.deadLetters.map((d: any) => d.errorMessage);

const tests: Array<[string, () => Promise<void>]> = [
  ['a run writes the source records, and only what changed after that', async () => {
    let rows = [{ host: 'pc-1', os: 'Linux' }, { host: 'pc-2', os: 'Windows' }];
    source = () => ({ body: { resources: rows } });
    const id = await integration();
    const first = await run(id);
    assert.equal(first.status, 'SUCCESS', JSON.stringify(errors(first)));
    assert.deepEqual(counts(first), [2, 2, 0, 0, 0]);
    assert.deepEqual(values().sort((a, b) => a[HOSTNAME].localeCompare(b[HOSTNAME])), [
      { [HOSTNAME]: 'pc-1', [SYSTEM]: 'Linux' }, { [HOSTNAME]: 'pc-2', [SYSTEM]: 'Windows' },
    ]);
    assert.equal(tables.form_submissions[0].submitted_by, ALICE);

    tables.form_submissions.find((r) => r.submission_data[HOSTNAME] === 'pc-1')!.submission_data[NOTES] = 'typed by hand';
    rows = [{ host: 'pc-1', os: 'Debian' }, { host: 'pc-2', os: 'Windows' }];
    writes = [];
    assert.deepEqual(counts(await run(id)), [2, 0, 1, 1, 0]);
    assert.deepEqual(writes, ['PATCH']);
    assert.equal(tables.form_submissions.length, 2);
    assert.deepEqual(values().find((v) => v[HOSTNAME] === 'pc-1'), { [HOSTNAME]: 'pc-1', [SYSTEM]: 'Debian', [NOTES]: 'typed by hand' });
  }],

  ['numbers match whether they are stored as numbers or text', async () => {
    tables.form_submissions = [
      { id: record(1), form_id: FORM, submission_data: { [HOSTNAME]: 7, [SYSTEM]: 'old' } },
      { id: record(2), form_id: FORM, submission_data: { [HOSTNAME]: '8', [SYSTEM]: 'old' } },
      { id: record(3), form_id: 'another-form', submission_data: { [HOSTNAME]: 7, [SYSTEM]: 'old' } },
    ];
    source = () => ({ body: [{ host: 7, os: 'new' }, { host: 8, os: 'new' }] });
    assert.deepEqual(counts(await run(await integration())), [2, 0, 2, 0, 0]);
    assert.deepEqual(values().map((v) => v[SYSTEM]), ['new', 'new', 'old']);
  }],

  ['the same record twice in one run is created once', async () => {
    source = () => ({ body: [{ id: 1, host: 'pc-1', os: 'A' }, { id: 2, host: 'pc-1', os: 'B' }, { id: 3, host: 'pc-1', os: 'B' }] });
    const result = await run(await integration());
    assert.equal(result.recordsCreated, 1);
    assert.equal(result.recordsFailed, 0);
    assert.equal(tables.form_submissions.length, 1);
  }],

  ['every page is read, but a link to another server is not followed', async () => {
    source = (req) => (req.url === '/devices'
      ? { body: { items: [{ host: 'pc-1', os: 'A' }], next: '/devices?page=2' } }
      : { body: { items: [{ host: 'pc-2', os: 'A' }], next: 'http://evil.test/devices', total: 5 } });
    const result = await run(await integration());
    assert.deepEqual(counts(result), [2, 2, 0, 0, 0]);
    assert.deepEqual(sourceRequests.map((r) => r.url), ['/devices', '/devices?page=2']);
    assert.ok(result.logs.some((l: any) => /reports 5 records but returned 2/.test(l.message)));
  }],

  ['the saved key is sent to the source, and the session is not', async () => {
    source = () => ({ body: [] });
    await run(await integration({ source: { authType: 'API_KEY', secret: 'source-key' } }));
    await run(await integration());
    assert.deepEqual(sourceRequests.map((r) => r.headers.authorization), ['Bearer source-key', undefined]);
  }],

  ['a source that fails ends the run with the reason', async () => {
    for (const [answer, reason] of [
      [{ status: 500, body: {} }, /Could not read the source at .*HTTP 500/],
      [{ body: { message: 'hello' } }, /did not return a list of records/],
    ] as const) {
      source = () => answer;
      const result = await run(await integration({ source: { config: { listPath: '/devices?token=hidden' } } }));
      assert.equal(result.status, 'FAILED');
      assert.match(result.errorMessage, reason);
      assert.doesNotMatch(result.errorMessage, /hidden/);
    }
    assert.deepEqual(writes, []);
  }],

  ['bad records are reported and do not stop the good ones', async () => {
    const bad = Array.from({ length: 12 }, (_, i) => ({ id: i, host: '', os: 'A' }));
    source = () => ({ body: [...bad, { id: 99, host: 'pc-1', os: 'A' }] });
    const result = await run(await integration());
    assert.equal(result.status, 'PARTIAL_SUCCESS');
    assert.deepEqual(counts(result), [13, 1, 0, 0, 12]);
    assert.match(errors(result)[0], /"Hostname" is empty/);

    source = () => ({ body: [{ host: 'pc-2', os: 'A' }] });
    assert.match(errors(await run(await integration({ match: 'Author' })))[0], /no field named "Author"/);
    tables.form_fields.push({ id: 'f-host-2', form_id: FORM, label: 'Hostname', field_type: 'text' });
    assert.match(errors(await run(await integration()))[0], /more than one field named "Hostname"/);
    assert.equal(tables.form_submissions.length, 1);
  }],

  ['a failed record can be retried into the form', async () => {
    source = () => ({ body: [{ host: 'pc-1', os: 'A' }, { host: 'pc-2', os: 'A' }] });
    failWrites = 2;
    const id = await integration();
    const failed = await run(id);
    assert.equal(failed.status, 'FAILED');
    assert.match(errors(failed)[0], /Could not create the record \(HTTP 422\): Not accepted/);
    const retried: any = await vis.retryFailedRecords(failed.id, {}, caller());
    assert.deepEqual([retried.status, ...counts(retried)], ['SUCCESS', 2, 2, 0, 0, 0]);
    assert.deepEqual(values().map((v) => v[HOSTNAME]).sort(), ['pc-1', 'pc-2']);
  }],

  ['a run needs a source, a target and a form', async () => {
    const id = await integration();
    const directions = (vis.getIntegration(id) as any).directions;
    for (const [missing, reason] of [
      ['sourceConnectionId', /source connection/], ['targetConnectionId', /target connection/], ['selectedFormId', /target form/],
    ] as const) {
      (vis as any).patchCurrentVersion(id, { directions: [{ ...directions[0], [missing]: null }] });
      await assert.rejects(run(id), reason);
    }
    (vis as any).patchCurrentVersion(id, { directions });
    await assert.rejects(vis.createExecution(id, {}, { ...caller(), organizationId: 'org-b' }), /source connection/);
    assert.deepEqual(sourceRequests, []);
  }],
];

async function main() {
  const log = console.log;
  console.log = () => undefined;
  appHost = await serve(formApi);
  sourceHost = await serve(async (req) => {
    sourceRequests.push(req);
    const { status = 200, body } = source(req);
    return { status, body: JSON.stringify(body) };
  });
  for (const [name, test] of tests) {
    tables = {
      user_profiles: [{ id: ALICE, organization_id: ORG }],
      forms: [{ id: FORM, organization_id: ORG, project_id: 'p', reference_id: 'F', name: 'Devices' }],
      form_fields: [
        { id: HOSTNAME, form_id: FORM, label: 'Hostname', field_type: 'text' },
        { id: SYSTEM, form_id: FORM, label: 'OS', field_type: 'text' },
        { id: NOTES, form_id: FORM, label: 'Notes', field_type: 'textarea' },
      ],
      form_submissions: [],
    };
    sourceRequests = [];
    writes = [];
    failWrites = 0;
    await test();
    log(`PASS ${name}`);
  }
  log(`vis-form-runs: ${tests.length} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
