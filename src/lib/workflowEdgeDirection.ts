import type { WorkflowConnection, WorkflowNode } from '@/types/workflow';

function reachabilityWithoutEdge(
  fromId: string,
  toId: string,
  connections: WorkflowConnection[],
  edgeId?: string,
): boolean {
  if (fromId === toId) return true;
  const adjacency = new Map<string, string[]>();
  for (const connection of connections) {
    if (edgeId && connection.id === edgeId) continue;
    const list = adjacency.get(connection.source) || [];
    list.push(connection.target);
    adjacency.set(connection.source, list);
  }
  const queue = [fromId];
  const seen = new Set<string>([fromId]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === toId) return true;
    for (const next of adjacency.get(current) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return false;
}

function workflowStartNodeIds(nodes: WorkflowNode[], connections: WorkflowConnection[]): string[] {
  const starts = nodes.filter((node) => node.type === 'start').map((node) => node.id);
  if (starts.length) return starts;
  const targets = new Set(connections.map((connection) => connection.target));
  return nodes.map((node) => node.id).filter((id) => !targets.has(id));
}

function shortestLayers(
  startIds: string[],
  connections: WorkflowConnection[],
): Map<string, number> {
  const layers = new Map<string, number>();
  const queue: Array<{ id: string; depth: number }> = startIds.map((id) => ({ id, depth: 0 }));
  for (const id of startIds) layers.set(id, 0);
  while (queue.length > 0) {
    const { id, depth } = queue.shift()!;
    for (const connection of connections) {
      if (connection.source !== id) continue;
      if (!layers.has(connection.target)) {
        layers.set(connection.target, depth + 1);
        queue.push({ id: connection.target, depth: depth + 1 });
      }
    }
  }
  return layers;
}

/** Forward = progresses to a later step; loop-back = returns to an earlier step or completes a cycle at the same depth. */
export function isWorkflowLoopBackEdge(
  sourceId: string,
  targetId: string,
  connections: WorkflowConnection[],
  edgeId?: string,
  nodes: WorkflowNode[] = [],
): boolean {
  if (!sourceId || !targetId) return false;
  if (sourceId === targetId) return true;

  const layers = shortestLayers(workflowStartNodeIds(nodes, connections), connections);
  const sourceLayer = layers.get(sourceId);
  const targetLayer = layers.get(targetId);
  if (sourceLayer !== undefined && targetLayer !== undefined) {
    if (targetLayer < sourceLayer) return true;
    if (targetLayer > sourceLayer) return false;
  }

  return reachabilityWithoutEdge(targetId, sourceId, connections, edgeId);
}

export const WORKFLOW_EDGE_FORWARD_COLOR = '#16a34a';
export const WORKFLOW_EDGE_LOOP_COLOR = '#dc2626';

export function workflowEdgeStroke(loopBack: boolean): string {
  return loopBack ? WORKFLOW_EDGE_LOOP_COLOR : WORKFLOW_EDGE_FORWARD_COLOR;
}