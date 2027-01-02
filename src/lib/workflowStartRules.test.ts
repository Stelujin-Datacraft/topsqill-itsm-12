/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/workflowStartRules.test.ts
 */
import assert from 'node:assert/strict';
import {
  conditionStartsWithButton,
  END_OUTGOING_PATH_MESSAGE,
  SINGLE_OUTGOING_PATH_MESSAGE,
  outgoingPathBlockMessage,
  startNodeNeedsCondition,
  workflowButtonName,
  workflowMissingManualButtonName,
  workflowMissingPathName,
  workflowOutgoingPathMessage,
  withDefaultPathNames,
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
assert.equal(withDefaultPathNames(nodes, [{ source: 'check', target: 'notify' }])[1].data?.config.conditionPaths[0].name, 'Path');
assert.equal(workflowMissingPathName(nodes, [{ source: 'check', target: 'notify' }]), true);
assert.equal(workflowMissingPathName([
  { id: 'check', type: 'condition', data: { config: { conditionPaths: [{ targetNodeId: 'notify', name: 'Notify owner' }] } } },
], [{ source: 'check', target: 'notify' }]), false);
assert.equal(workflowMissingManualButtonName([
  { id: 'check', type: 'condition', data: { config: { manualButtonEnabled: true, manualButtonName: '' } } },
]), true);

const pathNodes = [
  { id: 'start', type: 'start' },
  { id: 'check', type: 'condition' },
  { id: 'notify', type: 'action' },
  { id: 'wait', type: 'wait' },
  { id: 'end', type: 'end' },
];
assert.equal(outgoingPathBlockMessage(pathNodes[0], [{ source: 'start', target: 'check' }]), SINGLE_OUTGOING_PATH_MESSAGE);
assert.equal(outgoingPathBlockMessage(pathNodes[2], [{ source: 'notify', target: 'end' }]), SINGLE_OUTGOING_PATH_MESSAGE);
assert.equal(outgoingPathBlockMessage(pathNodes[3], [{ source: 'wait', target: 'end' }]), SINGLE_OUTGOING_PATH_MESSAGE);
assert.equal(outgoingPathBlockMessage(pathNodes[1], [{ source: 'check', target: 'notify' }]), null);
assert.equal(outgoingPathBlockMessage(pathNodes[4], []), END_OUTGOING_PATH_MESSAGE);
assert.equal(outgoingPathBlockMessage(pathNodes[2], []), null);
assert.equal(workflowOutgoingPathMessage(pathNodes, [
  { source: 'start', target: 'check' },
  { source: 'check', target: 'notify' },
  { source: 'check', target: 'end' },
  { source: 'notify', target: 'wait' },
  { source: 'wait', target: 'end' },
]), null);
assert.equal(workflowOutgoingPathMessage(pathNodes, [
  { source: 'start', target: 'check' },
  { source: 'start', target: 'notify' },
]), SINGLE_OUTGOING_PATH_MESSAGE);
assert.equal(workflowOutgoingPathMessage(pathNodes, [
  { source: 'notify', target: 'wait' },
  { source: 'notify', target: 'end' },
]), SINGLE_OUTGOING_PATH_MESSAGE);
assert.equal(workflowOutgoingPathMessage(pathNodes, [
  { source: 'end', target: 'notify' },
]), END_OUTGOING_PATH_MESSAGE);

console.log('Workflow start rule checks passed');
