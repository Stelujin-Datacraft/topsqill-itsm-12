/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/formOpenPath.test.ts
 */
import assert from 'node:assert/strict';
import { formOpenPath } from './formOpenPath';

assert.equal(formOpenPath('form-1', true), '/form-builder/form-1');
assert.equal(formOpenPath('form-1', false), '/form/form-1');

console.log('formOpenPath tests passed');
