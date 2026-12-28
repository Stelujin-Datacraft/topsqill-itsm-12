/* eslint-disable @typescript-eslint/no-explicit-any -- Mock database and dynamically loaded executors. */
/**
 * Run: npx tsx backend/test/workflows/change-field-value.test.ts
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from 'esbuild';

async function loadExecutor(file: string) {
  const result = await build({
    entryPoints: [path.resolve(__dirname, '../../..', file)],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    plugins: [{
      name: 'mock-workflow-dependencies',
      setup(b) {
        b.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return;
          if (args.path.endsWith('/workflow-filters') || args.path.endsWith('/typed-filters') || args.path.endsWith('/filter-identity') || args.path.endsWith('/action-record-filters')) {
            return { path: path.resolve(args.resolveDir, args.path + '.ts') };
          }
          return { path: args.path, namespace: 'mock' };
        });
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
          contents: `
            export const engineDb = () => globalThis.__combinationDb;
            export const workflowDb = () => globalThis.__combinationDb;
            export const logRecordFieldChanges = async () => {};
            export const detectRecordChanges = () => [];
            export const appendCrossRefLink = () => {};
            export const findMatchingChildRecords = () => [];
            export class ActionExecutors {}
            export class RecordAssignment { static async load() { return null; } }
          `,
          loader: 'js',
        }));
      },
    }],
  });
  const mod: any = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports.RecordActionExecutors;
}

async function scenario(Executor: any, bulk: boolean, failBulk = false) {
  const fields = [
    { id: 'text', field_type: 'text' },
    { id: 'phone', field_type: 'phone' },
    { id: 'number', field_type: 'number' },
    { id: 'currency', field_type: 'currency' },
    { id: 'flag', field_type: 'toggle-switch' },
    { id: 'list', field_type: 'multi-select' },
    { id: 'empty', field_type: 'text' },
    { id: 'quoted', field_type: 'text' },
  ];
  const rows: Record<string, any>[] = [
    { id: 'current', form_id: 'source', submission_data: { text: 'Original' } },
    { id: 'other', form_id: 'source', submission_data: { text: 'Other' } },
    { id: 'target1', form_id: 'target', submission_data: { text: 'One', keep: 'unchanged' } },
    { id: 'target2', form_id: 'target', submission_data: { text: 'Two', keep: 'unchanged' } },
  ];

  (globalThis as any).__combinationDb = {
    async rpc(name: string, args: any) {
      assert.equal(name, 'bulk_update_submission_field');
      if (failBulk) return { data: null, error: { message: 'Database update failed' } };
      // Simulate serialization over the HTTP API.
      const value = JSON.parse(JSON.stringify(args))._new_value;
      const targets = rows.filter(r => r.form_id === args._form_id);
      for (const row of targets) row.submission_data[args._field_id] = value;
      return { data: targets.length, error: null };
    },
    from(table: string) {
      let filtered = table === 'form_fields' ? [...fields] as any[] : table === 'form_submissions' ? [...rows] : [];
      let payload: any;
      const execute = (single = false) => {
        if (payload) filtered.forEach(r => Object.assign(r, payload));
        return { data: single ? filtered[0] || null : filtered, error: null };
      };
      const query: any = {
        select: () => query,
        in: (key: string, values: any[]) => { filtered = filtered.filter(r => values.includes(r[key])); return query; },
        eq: (key: string, value: any) => { filtered = filtered.filter(r => r[key] === value); return query; },
        update: (value: any) => { payload = value; return query; },
        single: async () => execute(true),
        maybeSingle: async () => execute(true),
        then: (resolve: any, reject: any) => Promise.resolve(execute()).then(resolve, reject),
      };
      return query;
    },
  };

  const result = await Executor.executeChangeFieldValueAction({
    workflowId: 'workflow',
    submissionId: 'current',
    triggerData: {
      formId: 'source',
      submissionData: {
        sourceText: '3 servers need repair',
        sourcePhone: '0012345',
        sourceNumber: '1,250',
        sourceCurrency: '₹ 99.50',
      },
    },
    config: {
      targetFormId: bulk ? 'target' : 'source',
      fieldUpdates: [
        { targetFieldId: 'text', valueType: 'dynamic', dynamicValuePath: 'sourceText', dynamicFieldType: 'text' },
        { targetFieldId: 'phone', valueType: 'dynamic', dynamicValuePath: 'sourcePhone', dynamicFieldType: 'phone' },
        { targetFieldId: 'number', valueType: 'dynamic', dynamicValuePath: 'sourceNumber', dynamicFieldType: 'text' },
        { targetFieldId: 'currency', valueType: 'static', staticValue: '₹ 99.50' },
        { targetFieldId: 'flag', valueType: 'static', staticValue: false },
        { targetFieldId: 'list', valueType: 'static', staticValue: ['A', 'B'] },
        { targetFieldId: 'empty', valueType: 'static', staticValue: null },
        { targetFieldId: 'quoted', valueType: 'static', staticValue: '"Literal quotes"' },
      ],
    },
  });

  if (failBulk) {
    assert.equal(result.success, false);
    assert.match(result.error, /Database update failed/);
    return;
  }

  assert.equal(result.success, true, result.error);
  const expected = {
    text: '3 servers need repair',
    phone: '0012345',
    number: 1250,
    currency: 99.5,
    flag: false,
    list: ['A', 'B'],
    empty: null,
    quoted: '"Literal quotes"',
  };
  if (bulk) {
    for (const row of rows.slice(2)) assert.deepEqual(row.submission_data, { ...expected, keep: 'unchanged' });
    assert.equal(rows[0].submission_data.text, 'Original');
  } else {
    assert.deepEqual(rows[0].submission_data, expected);
    assert.equal(rows[2].submission_data.text, 'One');
  }
  assert.equal(rows[1].submission_data.text, 'Other');
}

async function main() {
  const original = { log: console.log, warn: console.warn, error: console.error };
  try {
    for (const file of [
      'backend/src/workflows/engine/port/recordActionExecutors.ts',
      'src/services/workflow/recordActionExecutors.ts',
    ]) {
      const Executor = await loadExecutor(file);
      console.log = () => {};
      console.warn = () => {};
      console.error = () => {};
      await scenario(Executor, false);
      await scenario(Executor, true);
      await scenario(Executor, true, true);
    }
  } finally {
    Object.assign(console, original);
  }
  console.log('Passed 6 Change Field Value regression scenarios.');
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
