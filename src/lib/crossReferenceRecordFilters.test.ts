/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/crossReferenceRecordFilters.test.ts
 */
import assert from 'node:assert/strict';
import { recordMatchesConfiguredFilters } from './crossReferenceRecordFilters';

const critical = { criticality: 'Critical', entity_name: 'Core banking' };
const medium = { criticality: 'Medium', entity_name: 'Server 2' };

assert.equal(recordMatchesConfiguredFilters(critical, []), true);
assert.equal(recordMatchesConfiguredFilters(critical, [{ field: 'criticality', operator: '==', value: 'Critical' }]), true);
assert.equal(recordMatchesConfiguredFilters(medium, [{ field: 'criticality', operator: '==', value: 'Critical' }]), false);
assert.equal(recordMatchesConfiguredFilters(medium, [
  { field: 'criticality', operator: '==', value: 'Critical' },
  { field: 'entity_name', operator: 'contains', value: 'Server' },
], '1 OR 2'), true);
assert.equal(recordMatchesConfiguredFilters(medium, [{ field: 'criticality', operator: '==', value: '' }]), true);

console.log('Cross-reference filter checks passed');
