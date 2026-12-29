/* eslint-disable @typescript-eslint/no-explicit-any -- Simulated tools and in-memory database for tests. */
/**
 * Connecting catalogue tools and reading them into a form. The tools are simulated.
 * Run: npm run test:vis:catalogue (from backend/)
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.VIS_STORE_MEMORY = '1';
process.env.VIS_PERSISTENCE = 'memory';
process.env.VIS_SECRET_MASTER_KEY = 'test-key';

import { authorizeFormApi, formApiSegments, handleFormApiRequest } from '../../src/engines/form-api.engine';
import { CatalogueService } from '../../src/vis/catalogue/catalogue.service';
import { createToolReader } from '../../src/vis/catalogue/tool-connection';
import { CATALOGUE_NAMES } from '../../src/vis/catalogue/catalogue-names';
import { OWN_TOOLS } from '../../src/vis/catalogue/own-details';
import { catalogueSetups, TOOLS as ALL_TOOLS } from '../../src/vis/catalogue/tools';
import { VisService } from '../../src/vis/integrations/vis.service';
import { openSecret, sealSecret } from '../../src/vis/security/secret-provider';
import { getVisStore } from '../../src/vis/store/vis.store';
import { inMemoryDatabase } from '../form-api/in-memory-database';

/** Slack and Teams, which only take messages, are tested in vis.messages.test.ts. */
const TOOLS = [...ALL_TOOLS, ...OWN_TOOLS].filter((definition) => !definition.sends);
const ORG = 'org-a';
const FORM = '00000000-0000-4000-8000-000000000001';
const APP = 'app.test';
const GUID = '11111111-2222-3333-4444-555555555555';
const SECRET = 'sup3r-secret-value';

type Answer = { status?: number; body?: unknown; headers?: Record<string, string> };
type Call = { url: URL; method: string; headers: Headers; form: URLSearchParams; body: string };

let tables: Record<string, any[]>;
let calls: Call[] = [];
let tool: (call: Call) => Answer = () => ({ status: 404 });

const vis = new VisService();
const catalogue = new CatalogueService(vis);
const store = getVisStore();
const caller = (organizationId = ORG) => ({ organizationId, authorization: 'Bearer alice', appHosts: [APP] });

async function formApi(url: URL, init: RequestInit): Promise<Response> {
  const db = inMemoryDatabase({ tables, keys: {} });
  const auth = await authorizeFormApi(
    { method: init.method || 'GET', segments: formApiSegments(url.pathname), clientIp: '10.0.0.1', authorization: new Headers(init.headers).get('authorization') || undefined },
    { serviceClient: db, getUser: async () => ({ id: 'alice' }), getUserClient: () => db } as any,
  );
  if (!auth.ok) return Response.json({ success: false }, { status: auth.status });
  return handleFormApiRequest(new Request(url, { method: init.method, body: init.body }), auth.caller);
}

globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
  const url = new URL(String(input));
  if (url.host === APP) return formApi(url, init);
  const call = { url, method: init.method || 'GET', headers: new Headers(init.headers), form: new URLSearchParams(String(init.body || '')), body: String(init.body || '') };
  calls.push(call);
  assert.equal(url.protocol, 'https:');
  assert.equal(init.redirect, 'manual', 'a redirect must not carry the sign-in to another server');
  const { status = 200, body, headers } = tool(call);
  return new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
}) as typeof fetch;

const GOOGLE_KEY = JSON.stringify({ client_email: 'reader@example.com', private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) });

/** Answers for every field of a tool's setup form. */
function answers(key: string): Record<string, string> {
  const known: Record<string, string> = {
    instance: 'acme', site: 'acme', domain: 'acme', email: 'it@acme.test', tenant: GUID, clientId: GUID, subscription: GUID,
    region: 'ap-south-1', accessKeyId: 'AKIA0000000000000000', keyFile: GOOGLE_KEY, privateKey: JSON.parse(GOOGLE_KEY).private_key, server: 'https://reader.example.com',
    path: '/records', query: 'SELECT id, name FROM items', port: '5432', host: 'db.example.com',
  };
  const definition = [...TOOLS, ...ALL_TOOLS, ...OWN_TOOLS].find((t) => t.key === key)!;
  const pick = (field: (typeof definition.fields)[number], avoid: Set<string>) => {
    const needed = definition.lists.some((list) => list.path.includes(`{${field.key}}`));
    if (field.optional && !field.options && !needed) return '';
    const preferred = field.options?.[1]?.value ?? known[field.key] ?? (field.secret ? `${SECRET}-${field.key}` : 'reader');
    const candidates = [preferred, field.placeholder, 'https://reader.example.com', 'reader.example.com', GUID, 'reader@example.com', '1', '100', '/records', 'SELECT id FROM items', GOOGLE_KEY, 'AC' + 'a'.repeat(32), 'a'.repeat(32), 'team_reader', 'gh/acme', 'key-us21', '123-ABC-456', 'Reports/Assets.xlsx', 'https://acme.bitrix24.com/rest/1/abc123/', 'https://acme.myworkday.com/report', 'acme.okta.com', 'acme.eu.auth0.com', 'api-xxxxxxxx.duosecurity.com', 'api-acme.xdr.eu.paloaltonetworks.com', 'qualysapi.qg1.apps.qualys.in', 'api.us20.app.wiz.io', 'api44.sapsf.com', 'acme.greythr.com', 'acme.crm8.dynamics.com', 'api-in21.leadsquared.com', 'acme.operations.dynamics.com', 'acme.coupahost.com', 'acme.sharepoint.com', 'in.docusign.net', 'acme.cloud.databricks.com', 'acme.eu.qlikcloud.com', 'rest.iad-01.braze.com', 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=SECRET-link&token=SECRET-link', 'https://discord.com/api/webhooks/1/SECRET-link', 'https://chat.example.com/hooks/SECRET-link', 'https://cliq.zoho.com/api/v2/channelsbyname/it/message?zapikey=SECRET-link', 'https://prod-00.westus.logic.azure.com/workflows/SECRET-link', 'xoxb-1-SECRET', 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=abc&token=def', 'https://discord.com/api/webhooks/1/abc', 'https://chat.example.com/hooks/abc', 'https://cliq.zoho.com/api/v2/channelsbyname/it/message?zapikey=abc', 'https://prod-00.westus.logic.azure.com/workflows/abc', 'xoxb-1-abc'].filter(Boolean) as string[];
    const fits = (value: string) => value && (!field.pattern || field.pattern.test(value)) && !avoid.has(value);
    return candidates.find(fits) ?? preferred;
  };
  const open = new Set(definition.fields.filter((field) => !field.secret).map((field) => pick(field, new Set())));
  return Object.fromEntries(definition.fields.map((field) => [field.key, pick(field, field.secret ? open : new Set())]));
}

function nest(path: string, rows: unknown) {
  if (!path) return rows;
  const parts = path.split('.');
  const root: Record<string, unknown> = {};
  let cursor = root;
  for (const part of parts.slice(0, -1)) {
    cursor[part] = {};
    cursor = cursor[part] as Record<string, unknown>;
  }
  cursor[parts.at(-1)!] = rows;
  return root;
}

const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
const refused = (pattern: RegExp) => (error: any) => {
  assert.equal(error.getStatus(), 400);
  assert.match(error.message, pattern);
  assert.doesNotMatch(error.message, new RegExp(SECRET));
  return true;
};
const connect = (key: string, list: string, change: Record<string, string> = {}) =>
  catalogue.connect(key, { list, values: { ...answers(key), ...change } }, caller()) as Promise<any>;

const formTarget = () => vis.createConnection({
  organizationId: ORG, name: 'Form API', kind: 'INTERNAL_APPLICATION_API', baseUrl: `http://${APP}/api/form-api`, authType: 'NONE',
}) as any;

async function runInto(connectionId: string, list: string, mappings: Array<[string, string]>) {
  const target: any = formTarget();
  const { integrationId } = await catalogue.startIntegration(connectionId, { list, targetConnectionId: target.id }, caller());
  vis.setDirectionConnections(integrationId, { selectedFormId: FORM });
  vis.saveMappings(integrationId, mappings.map(([sourceField, targetField], i) => ({
    id: `m${i}`, sourceField, targetField, enabled: true, confidence: 'HIGH',
  })) as any);
  vis.setMatchingStrategy(integrationId, {
    mode: 'SINGLE', sourceFields: [mappings[0][0]], targetFields: [mappings[0][1]], ifFound: 'UPDATE', ifNotFound: 'CREATE',
  } as any);
  calls = [];
  return { integrationId, run: () => vis.createExecution(integrationId, { awaitCompletion: true }, caller()) as Promise<any> };
}
const counts = (e: any) => [e.status, e.recordsRead, e.recordsCreated, e.recordsUpdated, e.recordsSkipped, e.recordsFailed];
const values = () => tables.form_submissions.map((row) => row.submission_data);

const tests: Array<[string, () => Promise<void>]> = [
  ['every tool signs in and reads its first list, and nothing secret is returned', async () => {
    for (const definition of TOOLS.filter(({ key, reach }) => key !== 'aws' && reach !== 'mid')) {
      const { items } = definition.lists[0];
      const secrets = Object.entries(answers(definition.key)).filter(([key, value]) => value && definition.fields.find((f) => f.key === key)!.secret).map(([, v]) => v);
      tool = ({ method, url, body: sent }) => {
        if (definition.key === 'geotab') {
          const call = JSON.parse(sent || '{}');
          if (call.method === 'Authenticate') return { body: { result: { credentials: { database: 'acme', userName: 'reader', sessionId: 'session' }, path: 'ThisServer' } } };
          return { body: { result: [{ id: 'b1', name: 'One' }] } };
        }
        const tokenUrl = definition.auth.kind === 'token' ? new URL(definition.auth.url(answers(definition.key))) : null;
        const signingIn = Boolean(tokenUrl && url.host === tokenUrl.host && url.pathname === tokenUrl.pathname && !/search_read|execute_kw|object/.test(sent));
        if (signingIn) {
          if (definition.auth.kind === 'token' && definition.auth.at === '') return { body: 'access-token' };
          const body: Record<string, unknown> = { access_token: 'access', session_token: 'access', refresh_token: 'refresh-kept', expires_in: 3600, token: 'access', SessionId: 'access', result: 'access', credentials: { token: 'access' }, tokenInfo: { tokenValue: 'access' }, data: { access_token: 'access' } };
          const path = definition.auth.kind === 'token' ? definition.auth.at : undefined;
          if (path) {
            const parts = path.split('.');
            let cursor = body;
            for (const part of parts.slice(0, -1)) { cursor[part] = cursor[part] && typeof cursor[part] === 'object' ? cursor[part] : {}; cursor = cursor[part] as Record<string, unknown>; }
            cursor[parts.at(-1)!] = 'access';
          }
          return { body };
        }
        const rows = [{ id: 1, name: 'One', Id: 1, ID: '1', username: 'asha', customer: { id: 'c1', name: 'One' }, subscription: { id: 's1', name: 'One' }, invoice: { id: 'i1', name: 'One' }, product: { id: 'p1', name: 'One' }, contact: { id: 'k1', name: 'One' }, item: { id: 't1', name: 'One' } }];
        const candidates = [
          nest(items, rows),
          { Users: { 1: rows[0] } },
          { HOST_LIST_OUTPUT: { RESPONSE: { HOST_LIST: { HOST: rows[0] } } } },
          { response: { result: [{ 1: [rows[0]] }] } },
          { values: [['id', 'name'], [1, 'One']], text: [['id', 'name'], [1, 'One']] },
          { resultSetMetaData: { rowType: [{ name: 'id' }] }, data: [['1']] },
          { manifest: { schema: { columns: [{ name: 'id' }] } }, result: { data_array: [['1']] } },
          { schema: { fields: [{ name: 'id' }] }, rows: [{ f: [{ v: '1' }] }] },
          { data: { ownedWorkspaces: rows, sharedWorkspaces: [], ownedViews: rows, sharedViews: [] } },
          { rows: [{ dimensionValues: [{ value: '2026-12-01' }], metricValues: [{ value: '1' }, { value: '1' }, { value: '1' }, { value: '1' }] }] },
        ];
        const list = definition.lists[0];
        const body = list.rows ? candidates.find((candidate) => { try { return list.rows!(candidate, answers(definition.key)).length > 0; } catch { return false; } }) || candidates[0] : candidates[0];
        return { body };
      };
      let result;
      result = await connect(definition.key, definition.lists[0].key);
      assert.equal(result.sample.count, 1, definition.key);
      const shown = JSON.stringify([result, vis.listConnections(), store.list('audits')]);
      for (const secret of [...secrets, 'refresh-kept']) assert.ok(!shown.includes(secret), `${definition.key} returned a secret`);
      const saved = String(store.get('credentials', result.connection.credentialRefId)!._secretPayload);
      for (const secret of secrets) assert.ok(!saved.includes(secret), `${definition.key} saved a secret as plain text`);
      assert.deepEqual((await vis.testConnection(result.connection.id, caller()) as any).ok, true, definition.key);
    }
    for (const definition of [...ALL_TOOLS, ...OWN_TOOLS].filter((entry) => entry.sends)) {
      tool = () => ({ body: { ok: true, result: { username: 'topsqill' } } });
      const secrets = Object.entries(answers(definition.key)).filter(([key, value]) => value && definition.fields.find((f) => f.key === key)!.secret).map(([, v]) => v);
      const result = await catalogue.connect(definition.key, { values: answers(definition.key) }, caller()) as any;
      const shown = JSON.stringify([result, vis.listConnections(), store.list('audits')]);
      for (const secret of secrets) assert.ok(!shown.includes(secret), `${definition.key} returned a secret`);
    }
    const setup = JSON.stringify(catalogue.tools());
    assert.ok(setup.includes('Instance name') && !setup.includes('"pattern":'));
    const names = new Set(catalogueSetups().map((entry) => entry.name));
    for (const entry of CATALOGUE_NAMES) assert.ok(names.has(entry.name), `${entry.name} has no setup`);
    assert.equal(CATALOGUE_NAMES.length, 1325);
  }],

  ['each kind of sign-in is sent the way the tool expects', async () => {
    const list = (items: string) => ({ body: { [items]: [{ id: 1 }] } });
    tool = () => list('result');
    await connect('servicenow', 'incidents');
    assert.equal(calls[0].url.host, 'acme.service-now.com');
    assert.equal(calls[0].headers.get('authorization'), basic('reader', `${SECRET}-password`));

    calls = [];
    tool = () => list('assets');
    await connect('tenable', 'assets');
    assert.equal(calls[0].headers.get('x-apikeys'), `accessKey=${SECRET}-accessKey;secretKey=${SECRET}-secretKey`);

    calls = [];
    tool = ({ method }) => (method === 'POST' ? { body: { access_token: 'abc', expires_in: 3600 } } : list('value'));
    await connect('azure', 'resources');
    assert.equal(calls[0].url.href, `https://login.microsoftonline.com/${GUID}/oauth2/v2.0/token`);
    assert.equal(calls[0].form.get('scope'), 'https://management.azure.com/.default');
    assert.equal(calls[1].headers.get('authorization'), 'Bearer abc');
    assert.ok(calls[1].url.pathname.startsWith(`/subscriptions/${GUID}/resources`));
  }],

  ['the one-time Zoho code is swapped for a sign-in that keeps working', async () => {
    tool = ({ method, form }) => {
      if (method !== 'POST') return { body: { data: [{ id: 1, Owner: { name: 'Asha' } }] } };
      if (form.get('grant_type') === 'authorization_code') return { body: { access_token: 'first', refresh_token: 'keeps-working' } };
      return form.get('refresh_token') === 'keeps-working' ? { body: { access_token: 'next', expires_in: 3600 } } : { body: { error: 'invalid_code' } };
    };
    const { connection } = await connect('zoho-crm', 'leads');
    assert.equal(calls[0].url.host, 'accounts.zoho.in');
    assert.equal(calls.at(-1)!.headers.get('authorization'), 'Zoho-oauthtoken next');
    const saved = JSON.parse(openSecret(String(store.get('credentials', connection.credentialRefId)!._secretPayload)));
    assert.deepEqual(Object.keys(saved).sort(), ['clientSecret', 'refreshToken']);

    tool = () => ({ body: { error: 'invalid_code' } });
    await assert.rejects(connect('zoho-crm', 'leads'), refused(/did not accept the sign-in.*invalid_code/));
  }],

  ['a wrong sign-in, a missing permission or a wrong address saves nothing and says why', async () => {
    const before = [store.list('connections').length, store.list('credentials').length];
    const cases: Array<[string, string, Answer, RegExp]> = [
      ['servicenow', 'incidents', { status: 401, body: { error: { message: `User Not Authenticated ${SECRET}-password` } } }, /did not accept the sign-in.*User Not Authenticated \*\*\*/],
      ['servicenow', 'incidents', { status: 403, body: {} }, /may not read incidents\. It needs: Read access to the incident table/],
      ['servicenow', 'incidents', { status: 200, body: '<html>Your instance is hibernating</html>' }, /answered, but not with ServiceNow data/],
      ['servicenow', 'incidents', { status: 302, headers: { location: 'https://evil.test' } }, /answered, but not with ServiceNow data/],
      ['servicenow', 'incidents', { status: 200, body: { hello: 1 } }, /did not return a list of incidents/],
      ['servicenow', 'incidents', { status: 429 }, /too many requests/],
      ['entra-id', 'users', { status: 400, body: { error: 'unauthorized_client', error_description: 'AADSTS700016: Application was not found.\r\nTrace ID: 1' } }, /AADSTS700016: Application was not found\."$/],
    ];
    for (const [key, list, answer, reason] of cases) {
      tool = () => answer;
      await assert.rejects(connect(key, list), refused(reason));
    }
    // Jira reads issues for anyone, so a wrong token is only seen on the account.
    tool = ({ url }) => (url.pathname.endsWith('/myself') ? { status: 401 } : { body: { issues: [{ id: 1 }] } });
    await assert.rejects(connect('jira', 'issues'), refused(/did not accept the sign-in/));
    assert.deepEqual([store.list('connections').length, store.list('credentials').length], before);
  }],

  ['values that would change the address or headers are refused before anything is sent', async () => {
    for (const [key, list, change] of [
      ['servicenow', 'incidents', { instance: 'evil.test/' }],
      ['servicenow', 'incidents', { instance: 'acme.service-now.com' }],
      ['jira', 'issues', { site: 'acme@evil.test#' }],
      ['salesforce', 'account', { domain: 'acme.evil' }],
      ['crowdstrike', 'hosts', { cloud: 'evil.test' }],
      ['zoho-crm', 'leads', { region: 'evil' }],
      ['aws', 'servers', { region: 'evil.test/' }],
      ['aws', 'servers', { accessKeyId: 'ASIA0000000000000000' }],
      ['entra-id', 'users', { tenant: '../evil' }],
      ['tenable', 'assets', { accessKey: 'a\r\nX-Other: 1' }],
      ['servicenow', 'incidents', { password: '  ' }],
    ] as const) {
      await assert.rejects(connect(key, list, change as any), refused(/should be|from the list|not valid|Enter the/));
    }
    await assert.rejects(connect('servicenow', 'nothing'), refused(/Choose what to bring in/));
    await assert.rejects(catalogue.connect('not-a-real-tool', {}, caller()), /cannot be connected yet/);
    assert.deepEqual(calls, []);
  }],

  ['Jira issues reach a form over several pages, and a second run changes only what changed', async () => {
    let status = 'Open';
    const issue = (n: number, assignee?: string) => ({
      id: String(n), key: `IT-${n}`, self: 'https://acme.atlassian.net/x',
      fields: { summary: `Issue ${n}`, status: { name: n === 1 ? status : 'Open', iconUrl: 'x' }, labels: ['vpn', 'mac'], assignee: assignee ? { displayName: assignee } : null },
    });
    tool = ({ url }) => {
      if (url.pathname.endsWith('/myself')) return { body: { accountId: 'a' } };
      return url.searchParams.get('nextPageToken') === 'p2'
        ? { body: { issues: [issue(3)], isLast: true } }
        : { body: { issues: [issue(1), issue(2, 'Asha')], nextPageToken: 'p2' } };
    };
    const { connection, sample } = await connect('jira', 'issues');
    assert.deepEqual(sample.record, { id: '2', key: 'IT-2', summary: 'Issue 2', 'status.name': 'Open', labels: 'vpn, mac', 'assignee.displayName': 'Asha', assignee: null });

    const { run } = await runInto(connection.id, 'issues', [['key', 'Hostname'], ['status.name', 'OS'], ['assignee.displayName', 'Notes']]);
    assert.deepEqual(counts(await run()), ['SUCCESS', 3, 3, 0, 0, 0]);
    assert.deepEqual(calls.map((c) => c.url.searchParams.get('nextPageToken')), [null, 'p2']);
    assert.ok(calls.every((c) => c.url.searchParams.get('jql')!.startsWith('created >= "2000-01-01"')));
    assert.deepEqual(values().map((v) => v['f-host']).sort(), ['IT-1', 'IT-2', 'IT-3']);
    status = 'Done';
    assert.deepEqual(counts(await run()), ['SUCCESS', 3, 0, 1, 2, 0]);
  }],

  ['ServiceNow is read by position, and Microsoft by the next address on its own server', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ number: `INC${i}`, sys_id: `s${i}`, state: 'New' }));
    tool = ({ url }) => {
      const from = Number(url.searchParams.get('sysparm_offset') || 0);
      return { body: { result: rows.slice(from, from + 2) } };
    };
    const snow = await connect('servicenow', 'incidents');
    const first = await runInto(snow.connection.id, 'incidents', [['number', 'Hostname'], ['state', 'OS']]);
    assert.deepEqual(counts(await first.run()), ['SUCCESS', 5, 5, 0, 0, 0]);
    assert.deepEqual(calls.map((c) => c.url.searchParams.get('sysparm_offset')), [null, '2', '4', '5']);

    let next = 'https://graph.microsoft.com/v1.0/users?$skiptoken=2';
    tool = ({ method, url }) => {
      if (method === 'POST') return { body: { access_token: 'abc', expires_in: 3600 } };
      return url.search.includes('skiptoken') ? { body: { value: [{ id: 'u2', displayName: 'Ravi' }] } } : { body: { value: [{ id: 'u1', displayName: 'Asha' }], '@odata.nextLink': next } };
    };
    const entra = await connect('entra-id', 'users');
    const second = await runInto(entra.connection.id, 'users', [['id', 'Hostname'], ['displayName', 'OS']]);
    assert.deepEqual(counts(await second.run()), ['SUCCESS', 2, 2, 0, 0, 0]);
    next = 'https://evil.test/v1.0/users';
    assert.match((await second.run()).errorMessage, /next page on another server/);
    assert.ok(calls.every((c) => c.url.host !== 'evil.test'));
  }],

  ['an expired token is renewed once, and a busy tool is tried again', async () => {
    let issued = 0;
    let accepted = 'token-1';
    let busy = 0;
    tool = ({ method, headers }) => {
      if (method === 'POST') return { body: { access_token: `token-${issued += 1}`, expires_in: 1800 } };
      if (busy > 0) { busy -= 1; return { status: 429, headers: { 'retry-after': '0' } }; }
      return headers.get('authorization') === `Bearer ${accepted}` ? { body: { resources: [{ device_id: 'd1', hostname: 'pc' }], meta: { pagination: {} } } } : { status: 401 };
    };
    const { connection } = await connect('crowdstrike', 'hosts');
    const { run } = await runInto(connection.id, 'hosts', [['device_id', 'Hostname'], ['hostname', 'OS'], ['serial_number', 'Notes']]);
    assert.equal(issued, 1);
    accepted = 'token-2';
    busy = 2;
    // `serial_number` is missing from the record, which is how Falcon shows an empty value.
    assert.deepEqual(counts(await run()), ['SUCCESS', 1, 1, 0, 0, 0]);
    assert.equal(issued, 2);
    accepted = 'none';
    const failed = await run();
    assert.equal(failed.status, 'FAILED');
    assert.match(failed.errorMessage, /did not accept the sign-in/);
    assert.equal(issued, 3);
  }],

  ['AWS is signed by its own SDK, read to the last page, and explains a refusal', async () => {
    const asked: Array<{ service: string; form: URLSearchParams; body: any }> = [];
    let refuse = '';
    const server = createServer((req, res) => {
      let text = '';
      req.on('data', (chunk) => { text += chunk; });
      req.on('end', () => {
        const signed = /Credential=AKIA0{16}\/\d{8}\/([\w-]+)\/([\w-]+)\/aws4_request/.exec(String(req.headers.authorization));
        assert.ok(signed, 'the request is not signed');
        const form = new URLSearchParams(text);
        asked.push({ service: signed[2], form, body: text.startsWith('{') ? JSON.parse(text) : null });
        if (refuse) {
          res.writeHead(refuse === 'UnauthorizedOperation' ? 403 : refuse === 'RequestLimitExceeded' ? 503 : 401);
          return res.end(`<Response><Errors><Error><Code>${refuse}</Code><Message>AWS says no</Message></Error></Errors></Response>`);
        }
        if (signed[2] === 'tagging') {
          res.setHeader('content-type', 'application/x-amz-json-1.1');
          return res.end(JSON.stringify({ ResourceTagMappingList: [{ ResourceARN: 'arn:aws:s3:::files', Tags: [] }, { ResourceARN: 'arn:aws:rds:ap-south-1:1:db:main', Tags: [{ Key: 'Name', Value: 'Main' }] }], PaginationToken: '' }));
        }
        if (signed[2] === 'lambda') {
          res.setHeader('content-type', 'application/json');
          return res.end(JSON.stringify({ Functions: [{ FunctionName: 'f', FunctionArn: 'arn:f', Environment: { Variables: { DB_PASSWORD: SECRET } } }] }));
        }
        const instance = (id: string, name: string) => `<item><ownerId>1</ownerId><instancesSet><item><instanceId>${id}</instanceId><instanceState><code>16</code><name>running</name></instanceState><launchTime>2026-12-01T09:15:00.000Z</launchTime><tagSet><item><key>Name</key><value>${name}</value></item><item><key>owner</key><value>Asha</value></item></tagSet></item></instancesSet></item>`;
        // The second page is empty, and there is still a third.
        const pages: Record<string, string> = {
          '': `<reservationSet>${instance('i-1', 'web')}</reservationSet><nextToken>two</nextToken>`,
          two: '<reservationSet/><nextToken>three</nextToken>',
          three: `<reservationSet>${instance('i-2', 'mail')}</reservationSet>`,
        };
        return res.end(`<DescribeInstancesResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${pages[form.get('NextToken') || '']}</DescribeInstancesResponse>`);
      });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    process.env.AWS_ENDPOINT_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const { connection, sample } = await connect('aws', 'servers');
      assert.ok(!JSON.stringify([connection, vis.listConnections()]).includes(SECRET));
      assert.deepEqual(
        ['InstanceId', 'Name', 'State.Name', 'LaunchTime', 'Tags', 'Tag.owner'].map((name) => sample.record[name]),
        ['i-1', 'web', 'running', '2026-12-01T09:15:00.000Z', 'Name=web, owner=Asha', 'Asha'],
      );
      asked.length = 0;
      const { run } = await runInto(connection.id, 'servers', [['InstanceId', 'Hostname'], ['Name', 'OS'], ['Tag.owner', 'Notes']]);
      asked.length = 0;
      assert.deepEqual(counts(await run()), ['SUCCESS', 2, 2, 0, 0, 0]);
      assert.deepEqual(asked.map(({ service, form }) => [service, form.get('NextToken'), form.get('MaxResults')]), [['ec2', null, '200'], ['ec2', 'two', '200'], ['ec2', 'three', '200']]);
      assert.deepEqual(values().map((v) => [v['f-host'], v['f-os'], v['f-notes']]), [['i-1', 'web', 'Asha'], ['i-2', 'mail', 'Asha']]);

      const resources = await connect('aws', 'resources');
      assert.deepEqual([resources.sample.count, resources.sample.record.Service, resources.sample.record.Name], [2, 'rds', 'Main']);
      const functions = await connect('aws', 'functions');
      assert.ok(functions.sample.record.FunctionName === 'f' && !JSON.stringify(functions).includes(SECRET), 'environment variables must not be read');

      for (const [code, reason] of [
        ['AuthFailure', /did not accept the sign-in.*AWS says no/], ['UnauthorizedOperation', /may not read servers\. It needs: The permission ec2:DescribeInstances/], ['RequestLimitExceeded', /too many requests/],
      ] as const) {
        refuse = code;
        await assert.rejects(connect('aws', 'servers'), refused(reason));
      }
      server.close();
      server.closeAllConnections();
      await assert.rejects(connect('aws', 'servers'), refused(/Could not reach/));
    } finally {
      delete process.env.AWS_ENDPOINT_URL;
      server.close();
    }
  }],

  ['the suggested match is a mapped field, so records are not added twice', async () => {
    tool = () => ({ body: { result: [{ number: 'INC1', os: 'Linux', hostname: 'pc-1' }] } });
    const { connection } = await connect('servicenow', 'incidents');
    const { integrationId } = await runInto(connection.id, 'incidents', [['number', 'Hostname']]);
    const target = (vis.getIntegration(integrationId) as any).directions[0].targetConnectionId;
    await vis.discoverSchema(integrationId, { connectionId: target, formId: FORM }, caller());
    const mappings = await vis.suggestMappings(integrationId, { connectionId: target, formId: FORM });
    const { sourceFields, targetFields } = (vis.getIntegration(integrationId) as any).directions[0].matchingStrategy;
    assert.ok(mappings.some((m: any) => m.enabled !== false && m.sourceField === sourceFields[0] && m.targetField === targetFields[0]), JSON.stringify({ sourceFields, targetFields, mappings }));
  }],

  ['a sign-in can be replaced, and the old one stays when the new one is wrong', async () => {
    let password = `${SECRET}-password`;
    tool = ({ headers }) => (headers.get('authorization') === basic('reader', password) ? { body: { result: [{ number: 1 }] } } : { status: 401 });
    const { connection } = await connect('servicenow', 'incidents');
    const change = (value: string) => catalogue.updateSignIn(connection.id, { values: { ...answers('servicenow'), password: value } }, caller());
    await assert.rejects(change('wrong'), refused(/did not accept/));
    assert.equal((await vis.testConnection(connection.id, caller()) as any).ok, true);
    password = 'changed';
    assert.equal((await vis.testConnection(connection.id, caller()) as any).ok, false);
    await change('changed');
    assert.equal((await vis.testConnection(connection.id, caller()) as any).ok, true);
  }],

  ['another organisation cannot use a connection, and deleting one deletes its key', async () => {
    tool = () => ({ body: { result: [{ number: 1 }] } });
    const { connection } = await connect('servicenow', 'incidents');
    calls = [];
    for (const attempt of [
      catalogue.updateSignIn(connection.id, { values: answers('servicenow') }, caller('org-b')),
      catalogue.startIntegration(connection.id, { list: 'incidents' }, caller('org-b')),
    ]) await assert.rejects(attempt, /not found/i);
    assert.equal((await vis.testConnection(connection.id, caller('org-b')) as any).ok, false);
    assert.deepEqual(calls, []);
    vis.deleteConnection(connection.id);
    assert.ok(!store.get('credentials', connection.credentialRefId));
  }],

  ['a list without records does not start an integration', async () => {
    tool = () => ({ body: { result: [] } });
    const { connection, sample } = await connect('servicenow', 'incidents');
    assert.equal(sample.record, null);
    const target: any = formTarget();
    const before = store.list('integrations').length;
    await assert.rejects(
      catalogue.startIntegration(connection.id, { list: 'incidents', targetConnectionId: target.id }, caller()),
      /has no incidents this sign-in can see/,
    );
    assert.equal(store.list('integrations').length, before);
  }],

  ['every list of every tool can be tried with sample data, without contacting the tool', async () => {
    for (const definition of TOOLS) {
      const { connection } = await catalogue.connectSample(definition.key, { list: definition.lists[0].key }, caller()) as any;
      assert.equal(connection.baseUrl, null);
      assert.equal((await vis.testConnection(connection.id, caller()) as any).ok, true, definition.key);
      for (const list of definition.lists) {
        const name = `${definition.key} ${list.key}`;
        const { sample } = await catalogue.startIntegration(connection.id, { list: list.key, targetConnectionId: formTarget().id }, caller());
        assert.ok(sample.record![list.idField], `${name} has no ${list.idField}`);
        const reader = createToolReader(store, store.get('connections', connection.id)!, { endpointConfig: { list: list.key } } as any, ORG);
        const ids: unknown[] = [];
        for (let page = await reader.readPage(); ; page = await reader.readPage()) {
          ids.push(...page.items.map((item: any) => item[list.idField]));
          if (page.done) break;
        }
        assert.equal(ids.length, name === 'jira projects' ? 3 : 12, name);
        assert.equal(new Set(ids).size, ids.length, `${name} repeats a record`);
      }
    }
    assert.deepEqual(calls, []);
  }],

  ['sample records reach a form once, and the connection can become a real one', async () => {
    const { connection } = await catalogue.connectSample('servicenow', { list: 'incidents' }, caller()) as any;
    const { run } = await runInto(connection.id, 'incidents', [['number', 'Hostname'], ['short_description', 'OS']]);
    assert.deepEqual(counts(await run()), ['SUCCESS', 12, 12, 0, 0, 0]);
    assert.deepEqual(counts(await run()).slice(0, 4), ['SUCCESS', 12, 0, 0]);
    assert.deepEqual(calls, []);

    tool = ({ url }) => ({ body: { result: Number(url.searchParams.get('sysparm_offset')) ? [] : [{ number: 'INC1', short_description: 'Real' }] } });
    await catalogue.updateSignIn(connection.id, { values: answers('servicenow') }, caller());
    assert.equal(calls[0].url.host, 'acme.service-now.com');
    const real = store.get('connections', connection.id) as any;
    assert.deepEqual([connection.name, real.name, real.config.sample], ['ServiceNow (sample data)', 'ServiceNow', false]);
    assert.equal(counts(await run())[1], 1);
  }],

  ['keys are encrypted, and keys saved before that still work', async () => {
    assert.equal(openSecret('saved-before'), 'saved-before');
    const sealed = sealSecret('abc');
    assert.notEqual(sealed, sealSecret('abc'));
    assert.equal(openSecret(sealed), 'abc');
    process.env.VIS_SECRET_MASTER_KEY = 'another-key';
    assert.throws(() => openSecret(sealed), /can no longer be read/);
    process.env.VIS_SECRET_MASTER_KEY = 'test-key';

    const conn: any = vis.createConnection({ organizationId: ORG, name: 'By hand', baseUrl: 'https://api.acme.test', authType: 'API_KEY', secret: 'by-hand-key' });
    assert.ok(!String(store.get('credentials', conn.credentialRefId)!._secretPayload).includes('by-hand-key'));
    tool = ({ headers }) => (headers.get('authorization') === 'Bearer by-hand-key' ? { body: [] } : { status: 401 });
    // The generic connector does its own redirects, so only the result is checked here.
    const guarded = globalThis.fetch;
    globalThis.fetch = ((url: any, init: any) => guarded(url, { ...init, redirect: 'manual' })) as typeof fetch;
    assert.equal((await vis.testConnection(conn.id, caller()) as any).ok, true);
    tool = () => ({ status: 401 });
    const bad: any = await vis.testConnection(conn.id, caller());
    assert.deepEqual([bad.ok, bad.error], [false, 'The sign-in was refused (HTTP 401)']);
    globalThis.fetch = guarded;
  }],
];

async function main() {
  const log = console.log;
  console.log = () => undefined;
  for (const [name, test] of tests) {
    tables = {
      user_profiles: [{ id: 'alice', organization_id: ORG }],
      forms: [{ id: FORM, organization_id: ORG, project_id: 'p', reference_id: 'F', name: 'Devices' }],
      form_fields: [
        { id: 'f-host', form_id: FORM, label: 'Hostname', field_type: 'text' },
        { id: 'f-os', form_id: FORM, label: 'OS', field_type: 'text' },
        { id: 'f-notes', form_id: FORM, label: 'Notes', field_type: 'textarea' },
      ],
      form_submissions: [],
    };
    calls = [];
    try {
      await test();
    } catch (error) {
      log(`FAIL ${name}`);
      throw error;
    }
    log(`PASS ${name}`);
  }
  log(`vis-catalogue: ${tests.length} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
