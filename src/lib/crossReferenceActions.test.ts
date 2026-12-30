import assert from 'node:assert/strict';
import { crossReferenceActionVisible } from './crossReferenceActions';

assert.equal(crossReferenceActionVisible(undefined, [], '', {}), true);
assert.equal(crossReferenceActionVisible(false, [], '', {}), false);
assert.equal(crossReferenceActionVisible(true, [{ field: 'status', operator: '==', value: 'Draft' }], '', { status: 'Draft' }), true);
assert.equal(crossReferenceActionVisible(true, [{ field: 'status', operator: '==', value: 'Draft' }], '', { status: 'Assigned' }), false);

console.log('Cross-reference action checks passed');
