import assert from 'node:assert/strict';
import type { WorkflowConnection, WorkflowNode } from '@/types/workflow';
import { isWorkflowLoopBackEdge } from './workflowEdgeDirection';

const nodes: WorkflowNode[] = [
  { id: 'start', type: 'start', label: 'Start', position: { x: 0, y: 0 }, data: {} },
  { id: 'check', type: 'condition', label: 'Check', position: { x: 0, y: 0 }, data: {} },
  { id: 'done', type: 'end', label: 'Done', position: { x: 0, y: 0 }, data: {} },
  { id: 'retry', type: 'action', label: 'Retry', position: { x: 0, y: 0 }, data: {} },
];

const edges: WorkflowConnection[] = [
  { id: 'a', source: 'start', target: 'check' },
  { id: 'b', source: 'check', target: 'done' },
  { id: 'c', source: 'check', target: 'retry' },
  { id: 'd', source: 'retry', target: 'check' },
];

assert.equal(isWorkflowLoopBackEdge('start', 'check', edges, 'a', nodes), false);
assert.equal(isWorkflowLoopBackEdge('check', 'done', edges, 'b', nodes), false);
assert.equal(isWorkflowLoopBackEdge('check', 'retry', edges, 'c', nodes), false);
assert.equal(isWorkflowLoopBackEdge('retry', 'check', edges, 'd', nodes), true);

console.log('workflowEdgeDirection.test.ts passed');