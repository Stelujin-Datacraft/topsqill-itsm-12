/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/workflowStartRules.test.ts
 */
import assert from 'node:assert/strict';
import {
  conditionStartsWithButton,
  startNodeNeedsCondition,
  workflowButtonName,
  workflowMissingManualButtonName,
} from './workflowStartRules';

const nodes = [
  { id: 'start', type: 'start' },
  { id: 'check', type: 'condition', data: { config: { manualButtonEnabled: true, manualButtonName: 'Approve' } } },
  { id: 'notify', type: 'action' },
];

assert.equal(startNodeNeedsCondition(nodes, [{ source: 'start', target: 'notify' }]), true);
assert.equal(startNodeNeedsCondition(nodes, []), true);
assert.equal(startNodeNeedsCondition(nodes, [{ source: 'start', target: 'check' }]), false);
assert.equal(conditionStartsWithButton({ manualButtonEnabled: true, manualButtonName: ' Approve ' }), true);
assert.equal(conditionStartsWithButton({ manualButtonEnabled: true, manualButtonName: '  ' }), false);
assert.equal(workflowButtonName(nodes), 'Approve');
assert.equal(workflowMissingManualButtonName([
  { id: 'check', type: 'condition', data: { config: { manualButtonEnabled: true, manualButtonName: '' } } },
]), true);

console.log('Workflow start rule checks passed');
