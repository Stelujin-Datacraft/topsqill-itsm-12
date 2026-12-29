/* eslint-disable @typescript-eslint/no-explicit-any -- Simulated tools and in-memory database for tests. */
/**
 * Posting to Slack and Microsoft Teams, from the catalogue and from a workflow. Both are simulated.
 * Run: npm run test:vis:messages (from backend/)
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';

process.env.VIS_STORE_MEMORY = '1';
process.env.VIS_PERSISTENCE = 'memory';
process.env.VIS_SECRET_MASTER_KEY = 'test-key';
process.env.PUBLIC_APP_URL = 'http://app.test/';

import { CatalogueService } from '../../src/vis/catalogue/catalogue.service';
import { VisService } from '../../src/vis/integrations/vis.service';
import { getVisStore } from '../../src/vis/store/vis.store';
import { ActionExecutors } from '../../src/workflows/engine/port/actionExecutors';
import { setEngineSupabase } from '../../src/workflows/engine/port/workflow-db';
import { inMemoryDatabase } from '../form-api/in-memory-database';

const ORG = 'org-a';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [WORKFLOW, PROJECT, FORM, RECORD, USER, GROUP, OTHER] = [1, 2, 3, 4, 5, 6, 7].map(id);
const TOKEN = 'xoxb-simulated';
const LINK = 'https://default0.0f.environment.api.powerplatform.com:443/powerautomate/workflows/abc/triggers/manual/paths/invoke?sig=hidden';

type Call = { url: URL; headers: Headers; form: URLSearchParams; json: any };
type Answer = { status?: number; body?: unknown; headers?: Record<string, string> };
let calls: Call[] = [];
let tool: (call: Call) => Answer | Error;

const slackApi = (call: Call): Answer => {
  switch (call.url.pathname) {
    case '/api/auth.test': return { body: { ok: true, team: 'Acme', user: 'topsqill' } };
    case '/api/conversations.list': return call.form.get('cursor')
      ? { body: { ok: true, channels: [{ id: 'C2', name: 'alerts', is_private: true }], response_metadata: { next_cursor: '' } } }
      : { body: { ok: true, channels: [{ id: 'C1', name: 'general' }], response_metadata: { next_cursor: 'p2' } } };
    default: return { body: { ok: true, ts: '1' } };
  }
};

globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
  const raw = String(init.body || '');
  const call = { url: new URL(String(input)), headers: new Headers(init.headers), form: new URLSearchParams(raw), json: raw.startsWith('{') ? JSON.parse(raw) : null };
  calls.push(call);
  assert.equal(init.redirect, 'manual', 'a redirect must not carry the sign-in to another server');
  const answer = tool(call);
  if (answer instanceof Error) throw answer;
  return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status ?? 200, headers: answer.headers });
}) as typeof fetch;

const vis = new VisService();
const catalogue = new CatalogueService(vis);
const store = getVisStore();
const caller = (organizationId = ORG) => ({ organizationId, authorization: 'Bearer alice', appHosts: [] });
const connectSlack = () => catalogue.connect('slack', { values: { token: TOKEN } }, caller()) as Promise<any>;
const connectTeams = () => catalogue.connect('teams', { values: { channel: 'IT Support', link: LINK } }, caller()) as Promise<any>;
const says = (pattern: RegExp) => (error: any) => {
  assert.match(error.message, pattern);
  assert.ok(!error.message.includes(TOKEN) && !error.message.includes('hidden'));
  return true;
};

let tables: Record<string, any[]>;
const step = (notificationConfig: any, context: any = {}) => ActionExecutors.executeSendNotificationAction({
  workflowId: WORKFLOW, executionId: 'e', nodeId: 'n', submissionId: RECORD, triggerData: {}, config: { actionType: 'send_notification', notificationConfig }, ...context,
} as any);
const posted = () => calls.filter((call) => call.url.pathname === '/api/chat.postMessage').map((call) => call.form.get('text'));

const tests: Array<[string, () => Promise<void>]> = [
  ['Slack is checked, saved encrypted, and lists its channels from every page', async () => {
    const { connection, note } = await connectSlack();
    assert.deepEqual([note, connection.kind, connection.name, connection.baseUrl], ['Signed in to Acme as topsqill.', 'MESSAGING', 'Slack', null]);
    assert.equal(calls[0].headers.get('authorization'), `Bearer ${TOKEN}`);
    assert.ok(!JSON.stringify([connection, vis.listConnections(), store.list('audits'), store.get('credentials', connection.credentialRefId)]).includes(TOKEN));
    assert.deepEqual(await catalogue.channels(connection.id, caller()), [{ id: 'C2', name: 'alerts', private: true }, { id: 'C1', name: 'general', private: false }]);
    assert.equal((await vis.testConnection(connection.id, caller()) as any).ok, true);
    assert.deepEqual(await catalogue.testMessage(connection.id, { channel: 'C1' }, caller()), { sent: true });
    assert.equal(calls.at(-1)!.form.get('channel'), 'C1');
  }],

  ['a Teams link is checked by posting, and only Microsoft addresses are accepted', async () => {
    tool = () => ({ status: 202 });
    const { connection } = await connectTeams();
    assert.deepEqual([connection.name, connection.config.values], ['Microsoft Teams: IT Support', { channel: 'IT Support' }]);
    assert.ok(!JSON.stringify([connection, store.get('credentials', connection.credentialRefId)]).includes('hidden'));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url.href, new URL(LINK).href);
    assert.equal(calls[0].json.attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');

    calls = [];
    for (const link of ['https://acme.webhook.office.com/webhookb2/1', 'http://a.logic.azure.com/x', 'https://evil.test/.logic.azure.com/x', 'https://logic.azure.com.evil.test/x', 'https://a@evil.test/logic.azure.com/', 'https://evil.test#.logic.azure.com/x']) {
      await assert.rejects(catalogue.connect('teams', { values: { channel: 'IT', link } }, caller()), says(/link from a Teams workflow/));
    }
    assert.deepEqual(calls, []);
  }],

  ['a refusal is explained and saves nothing', async () => {
    const before = store.list('connections').length;
    for (const [error, reason] of [['invalid_auth', /did not accept the bot token/], ['fatal_error', /refused the request \(fatal_error\)/]] as const) {
      tool = () => ({ body: { ok: false, error } });
      await assert.rejects(connectSlack(), says(reason));
    }
    tool = () => ({ status: 404 });
    await assert.rejects(connectTeams(), says(/workflow is still turned on/));
    assert.equal(store.list('connections').length, before);

    tool = slackApi;
    const { connection } = await connectSlack();
    tool = () => ({ body: { ok: false, error: 'missing_scope', needed: 'channels:read' } });
    await assert.rejects(catalogue.channels(connection.id, caller()), says(/needs the scope channels:read/));
    tool = () => ({ body: { ok: false, error: 'channel_not_found' } });
    await assert.rejects(catalogue.testMessage(connection.id, { channel: 'C9' }, caller()), says(/type \/invite/));
  }],

  ['a busy channel is tried again, but a message is never sent twice after no answer', async () => {
    const { connection } = await connectSlack();
    let busy = 1;
    calls = [];
    tool = (call) => ((busy -= 1) >= 0 ? { status: 429, headers: { 'retry-after': '0' } } : slackApi(call));
    assert.deepEqual(await catalogue.testMessage(connection.id, { channel: 'C1' }, caller()), { sent: true });
    assert.equal(calls.length, 2);
    calls = [];
    tool = () => Object.assign(new Error('late'), { name: 'TimeoutError' });
    await assert.rejects(catalogue.testMessage(connection.id, { channel: 'C1' }, caller()), says(/may or may not have been posted/));
    assert.equal(calls.length, 1);
  }],

  ['another organisation cannot use a connection, and it is never a source of records', async () => {
    const { connection } = await connectSlack();
    calls = [];
    await assert.rejects(async () => catalogue.channels(connection.id, caller('org-b')), /not found/i);
    await assert.rejects(async () => catalogue.testMessage(connection.id, { channel: 'C1' }, caller('org-b')), /not found/i);
    await assert.rejects(catalogue.startIntegration(connection.id, { list: 'users' }, caller()), /Choose what to bring in/);
    tables.workflows[0].organization_id = 'org-b';
    const other: any = await step({ type: 'slack', connectionId: connection.id, channelId: 'C1', message: 'Hi' });
    assert.deepEqual([other.success, calls.length], [false, 0]);
    assert.match(other.error, /no longer exists/);
  }],

  ['a workflow posts the record as people see it, and text from a record cannot notify everyone', async () => {
    const { connection } = await connectSlack();
    const result: any = await step({
      type: 'slack', connectionId: connection.id, channelId: 'C1', channelName: 'general',
      subject: 'New: {{Title}}', message: '{{ priority }} for {{Owner}} in {{Team}}\n{{Parent}} {{Submission ID}} {{Gone}}',
    });
    assert.equal(result.error, undefined);
    assert.deepEqual(posted(), [[
      '*New: &lt;!channel&gt; {{Owner}} &amp; co*',
      'High for Asha Rao in Service Desk',
      'PAR-1 INC-1 {{Gone}}',
      `<http://app.test/submission/${RECORD}|Open the record>`,
    ].join('\n')]);
    assert.deepEqual([result.output.sent, result.output.channel, result.output.note], [true, '#general', 'Posted to #general in Slack']);

    calls = [];
    await step({ type: 'slack', connectionId: connection.id, channelId: 'C1', message: 'x'.repeat(5000), includeLink: false });
    assert.equal(posted()[0]!.length, 3501);
  }],

  ['Teams gets a card of plain text with a button', async () => {
    tool = () => ({ status: 202 });
    const { connection } = await connectTeams();
    calls = [];
    const result: any = await step({ type: 'teams', connectionId: connection.id, subject: 'New', message: 'One\n\n[Title](http://x) {{Title}}' });
    assert.deepEqual([result.success, result.output.channel], [true, 'IT Support']);
    const card = calls[0].json.attachments[0].content;
    assert.deepEqual(card.body.map((block: any) => [block.type, block.inlines[0].text]), [['RichTextBlock', 'New'], ['RichTextBlock', 'One'], ['RichTextBlock', '[Title](http://x) <!channel> {{Owner}} & co']]);
    assert.deepEqual(card.actions, [{ type: 'Action.OpenUrl', title: 'Open the record', url: `http://app.test/submission/${RECORD}` }]);
  }],

  ['a sample connection shows the message in the run and sends nothing', async () => {
    for (const type of ['slack', 'teams']) {
      const { connection } = await catalogue.connectSample(type, {}, caller()) as any;
      assert.equal((await vis.testConnection(connection.id, caller()) as any).ok, true);
      const channels = await catalogue.channels(connection.id, caller());
      assert.equal(channels.length, type === 'slack' ? 3 : 0);
      const result: any = await step({ type, connectionId: connection.id, channelId: channels[0]?.id, message: 'About {{Title}}' });
      assert.deepEqual([result.success, result.output.sent, result.output.message], [true, false, 'About <!channel> {{Owner}} & co']);
    }
    assert.deepEqual(calls, []);
    const sample: any = store.list('connections').at(-1);
    tool = () => ({ status: 202 });
    await catalogue.updateSignIn(sample.id, { values: { channel: 'IT Support', link: LINK } }, caller());
    const real = store.get('connections', sample.id) as any;
    assert.deepEqual([real.name, real.config.sample, real.baseUrl], ['Microsoft Teams', false, null]);
  }],

  ['a step that cannot send says why', async () => {
    const { connection } = await connectSlack();
    const slack = { type: 'slack', connectionId: connection.id, channelId: 'C1' };
    const none = { submissionId: undefined };
    for (const [config, context, reason] of [
      [{ type: 'slack', message: 'Hi' }, {}, /Choose a Slack connection/],
      [{ ...slack, message: ' ' }, {}, /Enter the message/],
      [{ ...slack, channelId: '', message: 'Hi' }, {}, /Choose a Slack channel/],
      [{ ...slack, type: 'teams', message: 'Hi' }, {}, /no longer exists/],
      [{ ...slack, message: '{{Title}}' }, none, /no current record/],
      [{ ...slack, message: 'Hi' }, { submissionId: OTHER }, /does not belong to this project/],
    ] as const) {
      const result: any = await step(config, context);
      assert.equal(result.success, false);
      assert.match(result.error, reason);
    }
    assert.deepEqual(posted(), []);
    // A schedule has no record, so there is nothing to link to.
    assert.equal((await step({ ...slack, message: 'Daily reminder' }, none) as any).output.link, null);
    assert.deepEqual(posted(), ['Daily reminder']);
  }],
];

async function main() {
  const log = console.log;
  console.log = () => undefined;
  console.error = () => undefined;
  for (const [name, test] of tests) {
    const field = (n: number, label: string, type: string, options: any = []) => ({ id: `f${n}`, form_id: FORM, label, field_type: type, options });
    tables = {
      workflows: [{ id: WORKFLOW, project_id: PROJECT, organization_id: ORG }],
      forms: [{ id: FORM, name: 'Incidents', project_id: PROJECT }, { id: 'elsewhere', name: 'Other', project_id: 'p2' }],
      form_fields: [
        field(1, 'Title', 'text'), field(2, 'Priority', 'select', JSON.stringify([{ id: 'opt-high', value: 'h', label: 'High' }])),
        field(3, 'Owner', 'user-picker'), field(4, 'Team', 'group-picker'), field(5, 'Parent', 'cross-reference'),
      ],
      form_submissions: [
        { id: RECORD, form_id: FORM, submission_ref_id: 'INC-1', submission_data: { f1: '<!channel> {{Owner}} & co', f2: 'h', f3: USER, f4: [GROUP], f5: [{ id: OTHER }] } },
        { id: OTHER, form_id: 'elsewhere', submission_ref_id: 'PAR-1', submission_data: {} },
      ],
      user_profiles: [{ id: USER, first_name: 'Asha', last_name: 'Rao', email: 'asha@acme.test' }],
      groups: [{ id: GROUP, name: 'Service Desk' }],
    };
    setEngineSupabase(inMemoryDatabase({ tables, keys: {} }));
    calls = [];
    tool = slackApi;
    try {
      await test();
    } catch (error) {
      log(`FAIL ${name}`, error);
      process.exit(1);
    }
    log(`PASS ${name}`);
  }
  log(`vis-messages: ${tests.length} passed`);
  process.exit(0);
}

void main();
