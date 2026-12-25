/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/savedOrder.test.ts
 */
import assert from 'node:assert/strict';
import { mergeMovedSubset, moveItem, sortBySavedOrder } from '@/lib/savedOrder';

const byName = (left: { name: string }, right: { name: string }) => left.name.localeCompare(right.name);

assert.deepEqual(
  sortBySavedOrder(
    [{ name: 'Beta' }, { name: 'Alpha' }],
    byName,
  ).map((item) => item.name),
  ['Alpha', 'Beta'],
  'items without a saved order keep the fallback order',
);

assert.deepEqual(
  sortBySavedOrder(
    [
      { name: 'Beta', sort_order: 1 },
      { name: 'Alpha', sort_order: 0 },
      { name: 'Gamma' },
    ],
    byName,
  ).map((item) => item.name),
  ['Alpha', 'Beta', 'Gamma'],
  'saved order comes first and unsaved items follow',
);

assert.deepEqual(moveItem(['a', 'b', 'c'], 1, -1), ['b', 'a', 'c']);
assert.deepEqual(moveItem(['a', 'b', 'c'], 0, -1), ['a', 'b', 'c']);
assert.deepEqual(mergeMovedSubset(['a', 'b', 'c', 'd'], ['c', 'b']), ['a', 'c', 'b', 'd']);

console.log('savedOrder tests passed');
