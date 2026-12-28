/* eslint-disable @typescript-eslint/no-explicit-any -- Mock database and dynamically loaded executors. */
/**
 * Run: npx tsx backend/test/workflows/linked-record-filters.test.ts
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

async function main() {
  const Executor = await loadExecutor('backend/src/workflows/engine/port/recordActionExecutors.ts');
  const initial = () => [
    { id: 'p', form_id: 'parent', submission_ref_id: 'P1', submission_data: {} },
    { id: 'a', form_id: 'child', submission_ref_id: 'A', approval_status: 'approved', submission_data: { status: 'Active', department: 'IT', cost: 10, result: '' } },
    { id: 'b', form_id: 'child', submission_ref_id: 'B', approval_status: 'pending', submission_data: { status: 'Active', department: 'HR', cost: 20, result: '' } },
    { id: 'c', form_id: 'child', submission_ref_id: 'C', approval_status: 'approved', submission_data: { status: 'Inactive', department: 'IT', cost: 30, result: '' } },
    { id: 'd', form_id: 'child', submission_ref_id: 'D', approval_status: 'approved', submission_data: { status: 'Active', department: 'IT', cost: 40, result: '' } },
  ];
  let rows: any[] = initial();
  (globalThis as any).__combinationDb = {
    from(table: string) {
      let filtered: any[] = table === 'form_fields'
        ? ['status', 'department', 'cost', 'result'].map(id => ({ id, form_id: 'child' }))
        : [...rows];
      let payload: any;
      const execute = () => {
        if (payload) filtered.forEach(r => Object.assign(r, payload));
        return { data: filtered, error: null };
      };
      const query: any = {
        select: () => query,
        eq: (k: string, v: any) => { filtered = filtered.filter(r => r[k] === v); return query; },
        in: (k: string, v: any[]) => { filtered = filtered.filter(r => v.includes(r[k])); return query; },
        update: (v: any) => { payload = v; return query; },
        maybeSingle: async () => ({ data: filtered[0] || null, error: null }),
        then: (resolve: any, reject: any) => Promise.resolve(execute()).then(resolve, reject),
      };
      return query;
    },
  };

  const run = async (linkedRecordFilter?: any) => {
    rows = initial();
    return Executor.executeUpdateLinkedRecordsAction({
      workflowId: 'w',
      submissionId: 'p',
      triggerData: {
        formId: 'parent',
        submissionData: { children: ['A', 'B', 'C'], department: 'IT' },
      },
      config: {
        actionType: 'update_linked_records',
        crossReferenceFieldId: 'children',
        targetFormId: 'child',
        linkedRecordFilter,
        fieldConfigMode: 'field_values',
        fieldValues: [{ fieldId: 'result', valueType: 'static', staticValue: 'Updated' }],
      },
    });
  };
  const updated = () => rows.filter(r => r.submission_data.result === 'Updated').map(r => r.id);
  const c = (field: string, operator: string, value = '') => ({ field, operator, value });

  let result = await run();
  assert.equal(result.success, true, result.error);
  assert.deepEqual(updated(), ['a', 'b', 'c']);

  result = await run({ conditions: [c('status', 'equals', 'Active'), c('department', 'equals', 'IT')] });
  assert.equal(result.success, true, result.error);
  assert.deepEqual(updated(), ['a']);
  assert.equal(result.output.skippedCount, 2);

  result = await run({
    conditions: [c('status', 'equals', 'Active'), c('cost', 'greater_than', '15'), c('status', 'equals', 'Inactive')],
    logic: '(1 AND 2) OR 3',
  });
  assert.equal(result.success, true, result.error);
  assert.deepEqual(updated(), ['b', 'c']);

  result = await run({
    conditions: [
      { field: 'department', operator: 'equals', valueType: 'parent', parentField: 'department' },
      c('__approval', 'equals', 'pending'),
    ],
    logic: '1 AND NOT 2',
  });
  assert.equal(result.success, true, result.error);
  assert.deepEqual(updated(), ['a', 'c']);

  result = await run({ conditions: [c('status', 'equals', 'Missing')] });
  assert.equal(result.success, true, result.error);
  assert.deepEqual(updated(), []);
  assert.equal(result.output.updatedCount, 0);

  result = await run({ conditions: [c('status', 'equals', 'Active')], logic: '1 AND' });
  assert.equal(result.success, false);
  assert.deepEqual(updated(), []);

  result = await run({ conditions: [c('deleted-field', 'is_empty')] });
  assert.equal(result.success, false);
  assert.deepEqual(updated(), []);

}


const originalLog = console.log;
const originalError = console.error;
console.log = () => {};
console.error = () => {};
const restore = () => {
  console.log = originalLog;
  console.error = originalError;
};
main().then(() => {
  restore();
  console.log('Passed 7 linked child record filter scenarios.');
}).catch(error => {
  restore();
  console.error(error);
  process.exit(1);
});
