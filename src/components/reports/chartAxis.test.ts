/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/components/reports/chartAxis.test.ts
 */
import assert from 'node:assert/strict';
import { cartesianMargin, categoryAxisHeight, xAxisTitle } from './chartAxis';

assert.equal(cartesianMargin(true).bottom, 4);
assert.equal(cartesianMargin(false).bottom, 28);
assert.ok(categoryAxisHeight(['Total']) < categoryAxisHeight(['Regulatory Standard Library']));
assert.ok(categoryAxisHeight(['Total']) >= 40);
assert.equal(xAxisTitle('Category', true), undefined);
assert.equal(xAxisTitle('Category', false)?.value, 'Category');

console.log('chartAxis tests passed');
