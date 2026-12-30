/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/crossReferenceLayout.test.ts
 */
import assert from 'node:assert/strict';
import { fieldSpansFormColumns, isCompactCrossReference } from './crossReferenceLayout';

const fullWidthTypes = ['cross-reference', 'child-cross-reference', 'header'];

assert.equal(isCompactCrossReference({
  type: 'cross-reference',
  customConfig: { selectionLayout: 'single', singleDisplayField: 'field-1' },
}), true);

assert.equal(fieldSpansFormColumns({
  type: 'cross-reference',
  customConfig: { selectionLayout: 'single' },
}, fullWidthTypes), false);

assert.equal(fieldSpansFormColumns({
  type: 'cross-reference',
  customConfig: { selectionLayout: 'table' },
}, fullWidthTypes), true);

assert.equal(fieldSpansFormColumns({
  type: 'child-cross-reference',
  customConfig: { selectionLayout: 'single' },
}, fullWidthTypes), false);

assert.equal(fieldSpansFormColumns({
  type: 'cross-reference',
  isFullWidth: true,
  customConfig: { selectionLayout: 'single' },
}, fullWidthTypes), true);

assert.equal(fieldSpansFormColumns({ type: 'header' }, fullWidthTypes), true);

console.log('crossReferenceLayout tests passed');
