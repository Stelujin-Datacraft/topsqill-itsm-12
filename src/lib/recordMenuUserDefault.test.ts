/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/recordMenuUserDefault.test.ts
 */
import assert from 'node:assert/strict';
import {
  readRecordMenuUserDefault,
  recordMenuUserDefaultKey,
  writeRecordMenuUserDefault,
} from '@/lib/recordMenuUserDefault';

const store = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
};
Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock, configurable: true });

assert.equal(recordMenuUserDefaultKey('u-1', 'f-1'), 'record-menu-user-default:u-1:f-1');
assert.equal(readRecordMenuUserDefault('u-1', 'f-1'), null);

writeRecordMenuUserDefault('u-1', 'f-1', 'report-9');
assert.equal(readRecordMenuUserDefault('u-1', 'f-1'), 'report-9');
assert.equal(readRecordMenuUserDefault('u-2', 'f-1'), null);

writeRecordMenuUserDefault('u-1', 'f-1', null);
assert.equal(readRecordMenuUserDefault('u-1', 'f-1'), null);

console.log('recordMenuUserDefault tests passed');
