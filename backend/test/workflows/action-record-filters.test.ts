/* eslint-disable @typescript-eslint/no-explicit-any -- Mock database and dynamically loaded executors. */
/** Run: npx tsx backend/test/workflows/action-record-filters.test.ts */
import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from 'esbuild';
import { setEngineSupabase } from '../../src/workflows/engine/port/workflow-db';
import { executeTriggerAction } from '../../src/workflows/automation/trigger-action';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = id(1), A = id(2), B = id(3), C = id(4), D = id(5), E = id(6);
const W = id(10), W2 = id(11), PROJECT = id(12);

let dbData: Record<string, any[]>;
let counter = 100;

function reset() {
  dbData = {
    forms: ['parent', 'child', 'other', 'created'].map(f => ({ id: f, name: f, project_id: PROJECT })),
    form_fields: [
      ...['status', 'department', 'result'].map(f => ({ id: f, form_id: 'child' })),
      ...['kind'].map(f => ({ id: f, form_id: 'other' })),
      ...['children', 'others', 'links', 'department'].map(f => ({ id: f, form_id: 'parent' })),
    ],
    form_submissions: [
      { id: P, form_id: 'parent', submission_ref_id: 'P', submission_data: { department: 'IT', children: ['A', 'B', 'C'], others: ['D', 'E'], links: [] } },
      { id: A, form_id: 'child', submission_ref_id: 'A', approval_status: 'approved', submission_data: { status: 'Active', department: 'IT', result: '' } },
      { id: B, form_id: 'child', submission_ref_id: 'B', approval_status: 'pending', submission_data: { status: 'Active', department: 'HR', result: '' } },
      { id: C, form_id: 'child', submission_ref_id: 'C', approval_status: 'approved', submission_data: { status: 'Inactive', department: 'IT', result: '' } },
      { id: D, form_id: 'other', submission_ref_id: 'D', submission_data: { kind: 'Yes' } },
      { id: E, form_id: 'other', submission_ref_id: 'E', submission_data: { kind: 'No' } },
    ],
    workflows: [
      { id: W, name: 'Source', project_id: PROJECT, status: 'active', form_id: 'parent' },
      { id: W2, name: 'Target', project_id: PROJECT, status: 'active', form_id: 'child' },
    ],
    workflow_nodes: [{ id: id(20), workflow_id: W2, node_type: 'start', config: { triggerFormId: 'child' } }],
    workflow_instance_logs: [{ id: id(30), execution_id: id(31), node_id: id(32), status: 'completed', output_data: { createdRecordIds: [A, B, C] } }],
  };
}

const db: any = {
  async rpc(name: string, args: any) {
    if (name === 'bulk_update_submission_field') {
      const rows = dbData.form_submissions.filter(r => r.form_id === args._form_id);
      rows.forEach(r => { r.submission_data[args._field_id] = args._new_value; });
      return { data: rows.length, error: null };
    }
    return { data: null, error: null };
  },
  from(table: string) {
    dbData[table] ||= [];
    let filters: Array<(r: any) => boolean> = [];
    let operation = 'select';
    let payload: any;
    let range: [number, number] | undefined;
    const execute = (single = false) => {
      let rows = dbData[table].filter(r => filters.every(f => f(r)));
      if (operation === 'insert') {
        const values = Array.isArray(payload) ? payload : [payload];
        rows = values.map(v => {
          const n = ++counter;
          const row = { id: id(n), submission_ref_id: `N${n}`, ...structuredClone(v) };
          dbData[table].push(row);
          return row;
        });
      } else if (operation === 'update') {
        rows.forEach(r => Object.assign(r, structuredClone(payload)));
      }
      if (range) rows = rows.slice(range[0], range[1] + 1);
      return { data: structuredClone(single ? rows[0] || null : rows), error: null };
    };
    const q: any = {
      select: () => q,
      eq: (k: string, v: any) => { filters.push(r => r[k] === v); return q; },
      neq: (k: string, v: any) => { filters.push(r => r[k] !== v); return q; },
      in: (k: string, v: any[]) => { filters.push(r => v.includes(r[k])); return q; },
      is: (k: string, v: any) => { filters.push(r => (r[k] ?? null) === v); return q; },
      order: () => q,
      limit: (n: number) => { range = [0, n - 1]; return q; },
      range: (a: number, b: number) => { range = [a, b]; return q; },
      insert: (v: any) => { operation = 'insert'; payload = v; return q; },
      update: (v: any) => { operation = 'update'; payload = v; return q; },
      single: async () => execute(true),
      maybeSingle: async () => execute(true),
      then: (resolve: any, reject: any) => Promise.resolve(execute()).then(resolve, reject),
    };
    return q;
  },
};

async function load(file: string) {
  const result = await build({
    entryPoints: [path.resolve(__dirname, '../../..', file)],
    bundle: true, write: false, platform: 'node', format: 'cjs',
    plugins: [{
      name: 'mock',
      setup(b) {
        b.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return;
          if (args.path.endsWith('/workflow-filters') || args.path.endsWith('/typed-filters') || args.path.endsWith('/filter-identity') || args.path.endsWith('/action-record-filters') || args.path.endsWith('/crossRefLinkHelpers')) {
            return { path: path.resolve(args.resolveDir, args.path + '.ts') };
          }
          return { path: args.path, namespace: 'mock' };
        });
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
          contents: `
            export const engineDb = () => globalThis.__actionFilterDb;
            export const workflowDb = () => globalThis.__actionFilterDb;
            export const logRecordFieldChanges = async () => {};
            export const detectRecordChanges = () => [];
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

const c = (field: string, operator: string, value = '') => ({ field, operator, value });
const parent = (field: string, parentField: string) => ({ field, operator: 'equals', valueType: 'parent', parentField });
const filter = (conditions: any[], logic = '') => ({ conditions, logic });
const row = (recordId: string) => dbData.form_submissions.find(r => r.id === recordId);

async function main() {
  (globalThis as any).__actionFilterDb = db;
  let count = 0;
  for (const file of ['backend/src/workflows/engine/port/recordActionExecutors.ts', 'src/services/workflow/recordActionExecutors.ts']) {
    const X = await load(file);
    const run = async (method: string, config: any) => X[method]({
      workflowId: W, submissionId: P, submitterId: 'user', config,
      triggerData: { formId: 'parent', submissionId: P, submissionData: structuredClone(row(P).submission_data) },
    });
    const update = (targetFormId: string, recordFilter?: any, field = 'result', value = 'Updated') =>
      run('executeChangeFieldValueAction', {
        actionType: 'change_field_value', targetFormId, recordFilter,
        fieldUpdates: [{ targetFieldId: field, valueType: 'static', staticValue: value }],
      });
    const changed = () => [A, B, C].filter(r => row(r).submission_data.result === 'Updated');

    reset();
    let r = await update('child', filter([c('status', 'equals', 'Active'), parent('department', 'department'), c('__approval', 'equals', 'pending')], '(1 AND 2) OR 3'));
    assert.equal(r.success, true, r.error);
    assert.deepEqual(changed(), [A, B]);
    assert.equal(r.output.skippedCount, 1);
    count++;

    reset();
    r = await update('child', filter([c('status', 'equals', 'Active')]), 'status', 'Closed');
    assert.equal(r.success, true, r.error);
    assert.deepEqual([A, B, C].map(x => row(x).submission_data.status), ['Closed', 'Closed', 'Inactive']);
    count++;

    reset();
    r = await update('child');
    assert.equal(r.success, true, r.error);
    assert.deepEqual(changed(), [A, B, C]);
    count++;

    reset();
    r = await update('parent', filter([c('department', 'equals', 'HR')]), 'department', 'Changed');
    assert.equal(r.success, true, r.error);
    assert.equal(row(P).submission_data.department, 'IT');
    r = await update('parent', filter([c('department', 'equals', 'IT')]), 'department', 'Changed');
    assert.equal(r.success, true, r.error);
    assert.equal(row(P).submission_data.department, 'Changed');
    count++;

    reset();
    r = await update('child', filter([c('deleted', 'is_empty')]));
    assert.equal(r.success, false);
    r = await update('child', filter([c('status', 'equals', 'Active')], '1 AND'));
    assert.equal(r.success, false);
    assert.deepEqual(changed(), []);
    count++;

    const link = (config: any) => run('executeLinkExistingRecordAction', {
      actionType: 'link_existing_record', crossReferenceFieldId: 'links', targetFormId: 'child', ...config,
    });
    const links = () => row(P).submission_data.links.map((l: any) => typeof l === 'string' ? l : l.submission_ref_id);

    reset();
    const lf = filter([parent('department', 'department'), c('status', 'equals', 'Active')], '1 OR 2');
    r = await link({ linkRecordFilter: lf });
    assert.equal(r.success, true, r.error);
    assert.deepEqual(links(), ['A', 'B', 'C']);
    r = await link({ linkRecordFilter: lf });
    assert.equal(r.success, true, r.error);
    assert.deepEqual(links(), ['A', 'B', 'C']);
    count++;

    reset();
    r = await link({ fieldMappings: [{ sourceFieldId: 'department', targetFieldId: 'department' }], matchScope: 'first' });
    assert.equal(r.success, true, r.error);
    assert.deepEqual(links(), ['A', 'C']);
    count++;

    reset();
    row(P).submission_data.department = '';
    row(B).submission_data.department = '';
    r = await link({ linkRecordFilter: filter([parent('department', 'department'), c('__ref', 'equals', 'A')], '1 OR 2') });
    assert.equal(r.success, true, r.error);
    assert.deepEqual(links(), ['A']);
    r = await link({ linkRecordFilter: filter([]) });
    assert.equal(r.success, false);
    count++;

    const combo = (config: any = {}) => run('executeCreateCombinationRecordsAction', {
      actionType: 'create_combination_records', combinationMode: 'dual',
      sourceCrossRefFieldId: 'children', sourceLinkedFormId: 'child',
      secondSourceCrossRefFieldId: 'others', secondSourceLinkedFormId: 'other',
      targetFormId: 'created', preventDuplicates: false,
      targetLinkFields: [{ targetFieldId: 'first', linkTo: 'first_source' }, { targetFieldId: 'second', linkTo: 'second_source' }],
      ...config,
    });
    const created = () => dbData.form_submissions.filter(x => x.form_id === 'created');

    reset();
    r = await combo({
      sourceRecordFilter: filter([c('status', 'equals', 'Active'), parent('department', 'department')], '1 AND 2'),
      secondSourceRecordFilter: filter([c('kind', 'equals', 'Yes')]),
    });
    assert.equal(r.success, true, r.error);
    assert.equal(created().length, 1);
    assert.equal(created()[0].submission_data.first[0].submission_ref_id, 'A');
    assert.equal(created()[0].submission_data.second[0].submission_ref_id, 'D');
    count++;

    reset();
    r = await combo({ combinationMode: 'single', sourceRecordFilter: filter([c('status', 'equals', 'Active')]) });
    assert.equal(r.success, true, r.error);
    assert.equal(created().length, 2);
    count++;

    reset();
    r = await combo({ sourceRecordFilter: filter([c('status', 'equals', 'Missing')]) });
    assert.equal(r.success, true, r.error);
    assert.equal(created().length, 0);
    r = await combo({ secondSourceRecordFilter: filter([c('status', 'equals', 'Active')]) });
    assert.equal(r.success, false);
    assert.equal(created().length, 0);
    r = await combo();
    assert.equal(r.success, true, r.error);
    assert.equal(created().length, 6);
    count++;
  }

  setEngineSupabase(db);
  for (const mode of ['linked', 'created']) {
    reset();
    const config: any = {
      actionType: 'trigger_automation', triggerTarget: 'workflow', targetWorkflowId: W2,
      triggerRecordMode: mode, triggerCrossReferenceFieldId: 'children',
      triggerSelectionFormId: 'child',
      triggerSelectionFilter: filter([parent('department', 'department'), c('status', 'equals', 'Inactive')], '1 AND NOT 2'),
    };
    const context = {
      workflowId: W, executionId: id(31), submissionId: P, config,
      triggerData: { formId: 'parent', submissionData: row(P).submission_data },
    };
    let r = await executeTriggerAction(context);
    assert.equal(r.success, true, r.error);
    assert.deepEqual(r.output.queued.map((q: any) => q.submissionId ?? q.submission_id), [A], JSON.stringify(r.output));
    count++;

    reset();
    delete config.triggerSelectionFilter;
    r = await executeTriggerAction(context);
    assert.equal(r.success, true, r.error);
    assert.equal(r.output.queuedCount, 3);
    count++;
  }
  return count;
}

const original = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {};
console.warn = () => {};
console.error = () => {};
main().then(count => {
  Object.assign(console, original);
  console.log(`Passed ${count} workflow action filter scenarios.`);
}).catch(error => {
  Object.assign(console, original);
  console.error(error);
  process.exit(1);
});
