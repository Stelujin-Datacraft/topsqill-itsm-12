/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory database for integration testing. */
/** Run: npx tsx backend/test/data-feeds/typed-feed-filters.test.ts */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

let data: Record<string, any[]>;
let sequence = 0;

const db: any = {
  auth: {
    getUser: async (token: string) => ({ data: { user: token === 'actor-token' ? { id: 'actor' } : null } }),
  },
  from(table: string) {
    data[table] ||= [];
    const predicates: Array<(r: any) => boolean> = [];
    let operation = 'select';
    let payload: any;
    let range: [number, number] | undefined;
    const execute = (single = false) => {
      let rows = data[table].filter(r => predicates.every(p => p(r)));
      if (operation === 'insert') {
        rows = (Array.isArray(payload) ? payload : [payload]).map(v => {
          const row = { id: `new-${++sequence}`, ...structuredClone(v) };
          data[table].push(row);
          return row;
        });
      } else if (operation === 'update') {
        rows.forEach(r => Object.assign(r, structuredClone(payload)));
      } else if (operation === 'delete') {
        data[table] = data[table].filter(r => !rows.includes(r));
      }
      const count = rows.length;
      if (range) rows = rows.slice(range[0], range[1] + 1);
      return { data: structuredClone(single ? rows[0] || null : rows), error: null, count };
    };
    const q: any = {
      select: () => q,
      eq: (k: string, v: any) => { predicates.push(r => r[k] === v); return q; },
      neq: (k: string, v: any) => { predicates.push(r => r[k] !== v); return q; },
      in: (k: string, v: any[]) => { predicates.push(r => v.includes(r[k])); return q; },
      is: (k: string, v: any) => { predicates.push(r => (r[k] ?? null) === v); return q; },
      order: () => q,
      limit: (n: number) => { range = [0, n - 1]; return q; },
      range: (a: number, b: number) => { range = [a, b]; return q; },
      insert: (v: any) => { operation = 'insert'; payload = v; return q; },
      update: (v: any) => { operation = 'update'; payload = v; return q; },
      delete: () => { operation = 'delete'; return q; },
      single: async () => execute(true),
      maybeSingle: async () => execute(true),
      then: (resolve: any, reject: any) => Promise.resolve().then(() => execute()).then(resolve, reject),
    };
    return q;
  },
};

function reset(filters: any[], extra: Record<string, any> = {}) {
  const today = new Date().toISOString().slice(0, 10);
  data = {
    data_feeds: [{
      id: 'feed', source_type: 'form', source_form_id: 'source', target_form_id: 'target',
      organization_id: 'org', created_by: 'creator', is_active: true,
      matching_type: 'field_matching', matching_rules: [{ id: '1', sourceFieldId: 'key', targetFieldId: 'tkey' }],
      field_mappings: [{ sourceFieldId: 'name', targetFieldId: 'tname' }],
      no_match_behavior: 'skip', action_on_match: 'update', source_filters: filters, ...extra,
    }],
    forms: [{ id: 'source', organization_id: 'org' }, { id: 'target', organization_id: 'org' }],
    form_fields: [
      { id: 'key', form_id: 'source', field_type: 'text' },
      { id: 'name', form_id: 'source', field_type: 'text' },
      { id: 'date', form_id: 'source', field_type: 'date' },
      { id: 'end', form_id: 'source', field_type: 'date' },
      { id: 'owner', form_id: 'source', field_type: 'user-picker' },
      { id: 'amount', form_id: 'source', field_type: 'number' },
      { id: 'tname', form_id: 'target', field_type: 'text' },
    ],
    form_submissions: [
      { id: 's1', form_id: 'source', submitted_by: 'actor', submitted_at: `${today}T10:00:00Z`, submission_data: { key: '1', name: 'One', date: today, end: today, owner: 'actor', amount: 10 } },
      { id: 's2', form_id: 'source', submitted_by: 'creator', submitted_at: '2020-01-01T10:00:00Z', submission_data: { key: '2', name: 'Two', date: '2020-01-01', end: '2020-01-02', owner: 'creator', amount: 20 } },
      { id: 't1', form_id: 'target', submission_data: { tkey: '1', tname: 'old', limit: 15 } },
      { id: 't2', form_id: 'target', submission_data: { tkey: '2', tname: 'old', limit: 15 } },
    ],
    groups: [{ id: 'g1', organization_id: 'org' }],
    group_memberships: [{ id: 'm1', group_id: 'g1', member_id: 'actor', member_type: 'user' }],
    data_feed_runs: [],
  };
}

const g = globalThis as any;
g.__feedDb = db;
g.Deno = {
  env: { get: (name: string) => name === 'SUPABASE_SERVICE_ROLE_KEY' ? 'service' : 'http://localhost' },
  serve: (handler: any) => { g.__feedHandler = handler; },
};

async function load(file: string) {
  const result = await build({
    entryPoints: [path.resolve(__dirname, '../../..', file)],
    bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent',
    plugins: [{
      name: 'mock-external',
      setup(b) {
        b.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return;
          if (args.path.startsWith('.')) {
            const base = path.resolve(args.resolveDir, args.path);
            for (const candidate of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
              if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return { path: candidate };
            }
          }
          return { path: args.path, namespace: 'mock' };
        });
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
          contents: 'export const createClient = () => globalThis.__feedDb; export class Client {}',
          loader: 'js',
        }));
      },
    }],
  });
  const mod: any = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports;
}

const typed = (fieldId: string, fieldType: string, operator: string, extra: Record<string, any> = {}) => ({
  id: '1', fieldId, fieldType, operator, value: '', typed: true, timezone: 'UTC', ...extra,
});

async function main() {
  const backend = await load('backend/src/data-feeds/engines/execute-feed.engine.ts');
  await load('supabase/functions/execute-data-feed/index.ts');

  const runners = [
    {
      name: 'backend',
      run: async (actor?: string) => backend.executeDataFeed(db, { feedId: 'feed' }, { actorId: actor }),
    },
    {
      name: 'edge',
      run: async (actor?: string) => {
        const response = await g.__feedHandler(new Request('http://localhost', {
          method: 'POST',
          headers: actor ? { authorization: 'Bearer actor-token' } : {},
          body: JSON.stringify({ feedId: 'feed' }),
        }));
        return response.json();
      },
    },
  ];

  const original = { log: console.log, warn: console.warn, error: console.error };
  let checks = 0;
  try {
    for (const runner of runners) {
      const check = async (label: string, filters: any[], expected: string[], actor?: string, extra: Record<string, any> = {}) => {
        reset(filters, extra);
        console.log = console.warn = console.error = () => {};
        let result: any;
        try { result = await runner.run(actor); }
        finally { Object.assign(console, original); }
        assert.equal(result.success, true, `${runner.name}: ${label}: ${JSON.stringify(result)}`);
        assert.equal(result.stats.errors, 0, `${runner.name}: ${label}: ${JSON.stringify(data.data_feed_runs)}`);
        const updated = data.form_submissions
          .filter(r => r.form_id === 'target' && r.submission_data.tname !== 'old')
          .map(r => r.id);
        assert.deepEqual(updated, expected, `${runner.name}: ${label}`);
        checks++;
      };

      await check('legacy equals', [{ id: '1', fieldId: 'name', operator: 'equals', value: 'two' }], ['t2']);
      await check('current date', [typed('date', 'date', 'current_day')], ['t1']);
      await check('current month', [typed('date', 'date', 'current_month')], ['t1']);
      await check('date range', [typed('date', 'date', 'between', { value: '2019-12-01', valueTo: '2020-02-01' })], ['t2']);
      await check('last days', [typed('date', 'date', 'last_days', { value: '7' })], ['t1']);
      await check('source comparison', [typed('date', 'date', 'equals', { compareToField: 'end' })], ['t1']);
      await check('target comparison', [typed('amount', 'number', 'less_than', { compareToField: 'limit', compareSource: 'target' })], ['t1']);
      await check('manual current user', [typed('owner', 'user-picker', 'is_current_user')], ['t1'], 'actor');
      await check('scheduled creator', [typed('owner', 'user-picker', 'is_current_user')], ['t2']);
      await check('group membership', [typed('owner', 'user-picker', 'user_in_group', { value: 'g1' })], ['t1']);
      await check('current user groups', [typed('owner', 'user-picker', 'in_current_user_groups')], ['t1'], 'actor');
      await check('submission metadata', [typed('__submitted_by__', 'user-picker', 'is_current_user')], ['t1'], 'actor');
      await check('combined logic', [
        typed('date', 'date', 'current_day'),
        typed('amount', 'number', 'equals', { id: '2', compareToField: 'limit', compareSource: 'target' }),
        typed('name', 'text', 'equals', { id: '3', value: 'Two' }),
      ], ['t1', 't2'], undefined, { source_filter_logic: '1 OR 2 OR 3' });

      await check('conditional deletion', [], ['t2'], 'actor', {
        action_on_match: 'conditional',
        conditional_delete_filters: [typed('owner', 'user-picker', 'is_current_user')],
      });
      assert.equal(data.form_submissions.some(r => r.id === 't1'), false);

      reset([typed('amount', 'number', 'less_than', { compareToField: 'limit', compareSource: 'target' })], { no_match_behavior: 'create' });
      data.form_submissions = data.form_submissions.filter(r => r.id !== 't1');
      console.log = console.warn = console.error = () => {};
      try { await runner.run(); } finally { Object.assign(console, original); }
      assert.equal(data.form_submissions.filter(r => r.form_id === 'target').length, 1,
        `${runner.name}: unmatched target comparison must not create a record`);
      checks++;
    }
  } finally {
    Object.assign(console, original);
  }
  console.log(`Data feed filters: ${checks} checks passed`);
}

main().catch(error => { console.error(error); process.exit(1); });
