/**
 * Nest workflow engine port must call the bound workflowDb() helper, not an
 * unbound engineDb()/supabase leftover from the frontend copy.
 *
 *   npx tsx test/workflows/engine-db-binding.test.ts
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PORT = resolve(process.cwd(), 'src/workflows/engine/port');
const FRONTEND_DB = /from ['"]@\/services\/workflow\/db['"]/;
const FRONTEND_API = /from ['"]@\/services\/api/;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}`);
    throw e;
  }
}

const files = readdirSync(PORT).filter((f) => f.endsWith('.ts'));
const dbSource = readFileSync(resolve(PORT, 'workflow-db.ts'), 'utf8');
const graphSource = readFileSync(resolve(PORT, 'workflowGraph.ts'), 'utf8');
const orchestratorSource = readFileSync(resolve(PORT, 'workflowOrchestrator.ts'), 'utf8');
const helpersSource = readFileSync(resolve(PORT, 'delegationHelpers.ts'), 'utf8');
const historySource = readFileSync(resolve(PORT, 'recordHistoryLogger.ts'), 'utf8');

console.log('workflow engine DB binding');

test('workflow-db exports workflowDb as the engine client', () => {
  assert.match(dbSource, /export function engineDb\(/);
  assert.match(dbSource, /export const workflowDb = engineDb/);
});

test('execute path files import workflowDb from ./workflow-db', () => {
  assert.match(graphSource, /from '\.\/workflow-db'/);
  assert.match(orchestratorSource, /from '\.\/workflow-db'/);
  assert.match(helpersSource, /from '\.\/workflow-db'/);
  assert.match(historySource, /from '\.\/workflow-db'/);
});

test('port files on the execute path do not call unbound engineDb()', () => {
  for (const file of files) {
    if (file === 'workflow-db.ts') continue;
    const src = readFileSync(resolve(PORT, file), 'utf8');
    assert.doesNotMatch(src, /\bengineDb\s*\(/, `${file} still calls engineDb()`);
  }
});

test('graph/orchestrator/helpers/history do not use unbound supabase', () => {
  for (const [name, src] of [
    ['workflowGraph.ts', graphSource],
    ['workflowOrchestrator.ts', orchestratorSource],
    ['delegationHelpers.ts', helpersSource],
    ['recordHistoryLogger.ts', historySource],
  ] as const) {
    assert.doesNotMatch(src, /\bsupabase\s*\./, `${name} still calls supabase`);
    assert.doesNotMatch(src, FRONTEND_DB, `${name} imports frontend workflow db`);
  }
});

test('execute-path helpers do not import frontend @/services/api', () => {
  for (const file of ['workflowGraph.ts', 'workflowOrchestrator.ts', 'delegationHelpers.ts', 'recordHistoryLogger.ts', 'nodeExecutors.ts', 'actionExecutors.ts']) {
    const src = readFileSync(resolve(PORT, file), 'utf8');
    assert.doesNotMatch(src, FRONTEND_API, `${file} imports frontend api client`);
  }
});

console.log('\nAll workflow engine DB binding tests passed.');
