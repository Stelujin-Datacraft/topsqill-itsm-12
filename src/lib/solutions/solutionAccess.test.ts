/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/solutions/solutionAccess.test.ts
 */
import assert from 'node:assert/strict';
import {
  canManageInstalledSolution,
  formHiddenByGrant,
  isInstalledSolution,
  levelForSolution,
  visibleSolutions,
  type SolutionGrantAccess,
} from '@/lib/solutions/solutionAccess';
import type { Solution } from '@/lib/solutions/solutionBoard';

const local: Solution = {
  id: 's-local',
  name: 'Local',
  organization_id: 'org',
  project_id: 'project',
  description: null,
  color: 'teal',
};
const installed: Solution = {
  ...local,
  id: 's-grc',
  name: 'GRC',
  catalog_solution_id: 'catalog-grc',
};

const grants: SolutionGrantAccess[] = [
  {
    catalogSolutionId: 'catalog-grc',
    name: 'GRC',
    installedSolutionId: 's-grc',
    projectId: 'project',
    level: 'full',
    source: 'manual',
    endsAt: null,
    graceDays: 14,
  },
];

assert.equal(isInstalledSolution(local), false);
assert.equal(isInstalledSolution(installed), true);
assert.equal(levelForSolution(local, grants, true), 'full');
assert.equal(levelForSolution(installed, grants, true), 'full');
assert.equal(levelForSolution(installed, [], true), 'none');
assert.equal(levelForSolution(installed, [], false), 'full', 'old backends never hide solutions');

assert.deepEqual(
  visibleSolutions([local, installed], [], true).map((s) => s.id),
  ['s-local'],
);
assert.deepEqual(
  visibleSolutions([local, installed], grants, true).map((s) => s.id),
  ['s-local', 's-grc'],
);

assert.equal(canManageInstalledSolution(installed, [{ ...grants[0], level: 'read_only' }], true), false);
assert.equal(canManageInstalledSolution(installed, grants, true), true);
assert.equal(formHiddenByGrant('f1', ['f1', 'f2']), true);
assert.equal(formHiddenByGrant('f3', ['f1']), false);

console.log('solution access tests passed');
