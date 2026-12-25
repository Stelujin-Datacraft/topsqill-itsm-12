/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/copyName.test.ts
 */
import assert from 'node:assert/strict';
import { copyName } from './copyName';

assert.equal(copyName('Asset Management', ['Asset Management']), 'Copy of Asset Management');
assert.equal(copyName('Test', ['Copy of Test', 'Copy of Test (2)']), 'Copy of Test (3)');

console.log('copyName tests passed');
