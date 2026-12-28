/**
 * Core ITAM inventory must not let non-admins create/edit/delete assets.
 *
 *   npx tsx test/itam/itam.core-assets-rbac.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}`);
    throw e;
  }
}

const hook = readFileSync(resolve(process.cwd(), '../src/hooks/useITAssets.ts'), 'utf8');
const list = readFileSync(resolve(process.cwd(), '../src/components/itam/AssetList.tsx'), 'utf8');
const history = readFileSync(
  resolve(process.cwd(), '../src/components/workflows/WorkflowInstances.tsx'),
  'utf8',
);

console.log('core ITAM RBAC + workflow trigger display');

test('useITAssets mutations require organization admin', () => {
  assert.match(hook, /canManageAssets = userProfile\?\.role === 'admin'/);
  assert.match(hook, /Only organization administrators can change IT assets/);
  assert.match(hook, /if \(!canManageAssets\) \{\s*denyUnlessAdmin\(\);\s*return;/);
});

test('AssetList hides Add/Edit/Delete for non-admins', () => {
  assert.match(list, /canManageAssets && \(\s*<Button onClick=\{openAddDialog\}/);
  assert.match(list, /canManageAssets && \(\s*<Button variant="ghost" size="icon" onClick=\{\(\) => openEditDialog/);
  assert.match(list, /canManageAssets && \(\s*<Button variant="ghost" size="icon" onClick=\{\(\) => deleteAsset/);
  assert.match(list, /if \(!canManageAssets\) return;/);
});

test('execution history resolves trigger form names instead of raw UUIDs', () => {
  assert.match(history, /from\('forms'\)\.select\('id, name'\)/);
  assert.match(history, /Form: \$\{formName\}/);
  assert.doesNotMatch(history, /triggerType \|\| 'Unknown'/);
});

console.log('\nAll core ITAM RBAC + workflow trigger display tests passed.');
