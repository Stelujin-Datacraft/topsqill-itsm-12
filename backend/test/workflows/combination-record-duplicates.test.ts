/* eslint-disable @typescript-eslint/no-explicit-any -- Mock database and dynamically loaded executors. */
/**
 * Run: npx tsx backend/test/workflows/combination-record-duplicates.test.ts
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from 'esbuild';

type Row = { id: string; form_id: string; submission_ref_id: string; submission_data: Record<string, any> };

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

function reference(value: any): string | null {
  if (Array.isArray(value)) value = value[0];
  if (!value) return null;
  return typeof value === 'string' ? value : value.submission_ref_id || value.id || null;
}

async function scenario(Executor: any, mode: 'single' | 'dual', lookup: 'rpc' | 'legacy' | 'error', prevention?: boolean) {
  let counter = 0;
  const parent: Row = {
    id: 'parent', form_id: 'audits', submission_ref_id: 'AUDIT1',
    submission_data: {
      assets: ['A1', 'A2'].map(submission_ref_id => ({ submission_ref_id, form_id: 'assets' })),
      controls: ['C1', 'C2'].map(submission_ref_id => ({ submission_ref_id, form_id: 'controls' })),
      checks: [],
    },
  };
  const rows: Row[] = [parent];
  const add = (form_id: string, submission_data: Record<string, any>) => {
    counter++;
    const row = { id: `id-${counter}`, form_id, submission_ref_id: `CHECK${counter}`, submission_data };
    rows.push(row);
    return row;
  };
  // Force duplicate lookup to continue beyond a full page.
  for (let i = 0; i < 500; i++) add('checks', {});

  const db = {
    async rpc(_name: string, args: any) {
      if (lookup === 'error') return { data: null, error: { message: 'RPC unavailable' } };
      const page = rows.filter(r => r.form_id === args.p_form_id).slice(args.p_offset, args.p_offset + args.p_limit);
      const keys = page.map(r => {
        const parts = args.p_field_ids.map((f: string) => {
          const value = r.submission_data[f];
          if (lookup === 'legacy') return value ? JSON.stringify(value) : null;
          return reference(value);
        }).filter(Boolean);
        return { combo_key: parts.length ? parts.sort().join('|') : null };
      });
      if (lookup === 'legacy') {
        return { data: [...new Set(keys.map(k => k.combo_key).filter(Boolean))].map(combo_key => ({ combo_key })), error: null };
      }
      return { data: keys, error: null };
    },
    from(table: string) {
      assert.equal(table, 'form_submissions');
      let filtered = [...rows];
      let operation = 'select';
      let payload: any;
      const execute = (single = false) => {
        if (operation === 'insert') {
          const row = add(payload.form_id, payload.submission_data);
          return { data: single ? row : [row], error: null };
        }
        if (operation === 'update') {
          filtered.forEach(r => Object.assign(r, payload));
          return { data: filtered, error: null };
        }
        return { data: single ? filtered[0] : filtered, error: null };
      };
      const query: any = {
        select: () => query,
        eq: (key: string, value: any) => { filtered = filtered.filter((r: any) => r[key] === value); return query; },
        in: (key: string, values: any[]) => { filtered = filtered.filter((r: any) => values.includes(r[key])); return query; },
        order: () => query,
        range: (from: number, to: number) => { filtered = filtered.slice(from, to + 1); return query; },
        insert: (value: any) => { operation = 'insert'; payload = value; return query; },
        update: (value: any) => { operation = 'update'; payload = value; return query; },
        single: async () => execute(true),
        maybeSingle: async () => execute(true),
        then: (resolve: any, reject: any) => Promise.resolve(execute()).then(resolve, reject),
      };
      return query;
    },
  };
  (globalThis as any).__combinationDb = db;

  const config: any = {
    actionType: 'create_combination_records',
    combinationMode: mode,
    sourceCrossRefFieldId: 'assets',
    sourceLinkedFormId: 'assets',
    secondSourceCrossRefFieldId: 'controls',
    secondSourceLinkedFormId: 'controls',
    targetFormId: 'checks',
    updateTriggerCrossRefFieldId: 'checks',
    targetLinkFields: [{ targetFieldId: 'asset', linkTo: 'first_source' }],
  };
  if (mode === 'dual') config.targetLinkFields.push({ targetFieldId: 'control', linkTo: 'second_source' });
  if (prevention !== undefined) config.preventDuplicates = prevention;

  const run = async () => {
    const result = await Executor.executeCreateCombinationRecordsAction({
      config,
      submissionId: parent.id,
      submitterId: 'user',
      triggerData: { formId: 'audits', submissionData: parent.submission_data },
    });
    assert.equal(result.success, true, result.error);
    return result.output;
  };

  const expected = mode === 'dual' ? 4 : 2;
  const first = await run();
  assert.equal(first.createdCount, expected);
  const second = await run();

  if (prevention === false) {
    assert.equal(second.createdCount, expected);
  } else {
    assert.equal(second.createdCount, 0, `${mode} ${lookup} ${prevention}`);
    assert.equal(second.skippedDuplicates, expected);
    assert.equal(parent.submission_data.checks.length, expected);

    parent.submission_data.assets.push({ submission_ref_id: 'A3', form_id: 'assets' });
    const third = await run();
    assert.equal(third.createdCount, mode === 'dual' ? 2 : 1);
    assert.equal(third.skippedDuplicates, expected);
  }
}

async function main() {
  const original = { log: console.log, warn: console.warn };
  let count = 0;
  try {
    for (const file of [
      'backend/src/workflows/engine/port/recordActionExecutors.ts',
      'src/services/workflow/recordActionExecutors.ts',
    ]) {
      const Executor = await loadExecutor(file);
      console.log = () => {};
      console.warn = () => {};
      for (const mode of ['single', 'dual'] as const) {
        for (const lookup of ['rpc', 'legacy', 'error'] as const) {
          await scenario(Executor, mode, lookup, true);
          count++;
        }
        await scenario(Executor, mode, 'rpc');
        await scenario(Executor, mode, 'rpc', false);
        count += 2;
      }
      console.log = original.log;
      console.warn = original.warn;
    }
  } finally {
    console.log = original.log;
    console.warn = original.warn;
  }
  console.log(`Passed ${count} combination record duplicate-prevention scenarios.`);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
