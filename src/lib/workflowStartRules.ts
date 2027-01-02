export const START_NEEDS_CONDITION_MESSAGE =
  'Add a condition node after the start node. Conditions, path names, and the manual button are set on the condition node.';

export const MANUAL_BUTTON_NAME_MESSAGE =
  'Give the manual button a name. That name is shown on the record.';

export const PATH_NAME_MESSAGE =
  'Give every path leaving a condition node a name. Each condition then selects that path name.';

export const SINGLE_OUTGOING_PATH_MESSAGE =
  'Only a condition node can have more than one outgoing path. Start, action, and wait nodes can have one outgoing path.';

export const END_OUTGOING_PATH_MESSAGE =
  'An end node cannot have an outgoing path.';

export interface WorkflowRuleNode {
  id: string;
  type?: string;
  label?: string;
  data?: { config?: any };
}

export interface WorkflowRuleConnection {
  source?: string;
  target?: string;
}

export function startNodeNeedsCondition(
  nodes: WorkflowRuleNode[],
  connections: WorkflowRuleConnection[],
): boolean {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes.some((node) => {
    if (node.type !== 'start') return false;
    const outgoing = connections.filter((connection) => connection.source === node.id);
    if (outgoing.length === 0) return true;
    return outgoing.some((connection) => byId.get(String(connection.target || ''))?.type !== 'condition');
  });
}

export function conditionManualButton(config: any): { enabled: boolean; name: string } {
  const name = String(config?.manualButtonName || '').trim();
  return {
    enabled: Boolean(config?.manualButtonEnabled),
    name,
  };
}

export function conditionStartsWithButton(config: any): boolean {
  const button = conditionManualButton(config);
  return button.enabled && button.name.length > 0;
}

export function withDefaultPathNames<T extends WorkflowRuleNode>(
  nodes: T[],
  connections: WorkflowRuleConnection[],
): T[] {
  return nodes.map((node) => {
    if (node.type !== 'condition') return node;
    const existing = Array.isArray(node.data?.config?.conditionPaths)
      ? node.data.config.conditionPaths.map((path: { targetNodeId: string; name: string }) => ({ ...path }))
      : [];
    let changed = false;
    for (const connection of connections.filter((item) => item.source === node.id)) {
      const targetId = String(connection.target || '');
      const current = existing.find((path: { targetNodeId: string; name: string }) => path.targetNodeId === targetId);
      if (current?.name?.trim()) continue;
      const target = nodes.find((item) => item.id === targetId);
      const name = target?.label || 'Path';
      if (current) current.name = name;
      else existing.push({ targetNodeId: targetId, name });
      changed = true;
    }
    if (!changed) return node;
    return {
      ...node,
      data: { ...node.data, config: { ...node.data?.config, conditionPaths: existing } },
    };
  });
}

export function workflowMissingPathName(
  nodes: WorkflowRuleNode[],
  connections: WorkflowRuleConnection[],
): boolean {
  return nodes.some((node) => {
    if (node.type !== 'condition') return false;
    const paths = Array.isArray(node.data?.config?.conditionPaths) ? node.data.config.conditionPaths : [];
    return connections
      .filter((connection) => connection.source === node.id)
      .some((connection) => {
        const named = paths.find((path: { targetNodeId?: string; name?: string }) => path.targetNodeId === connection.target);
        return !String(named?.name || '').trim();
      });
  });
}

export function outgoingPathCount(
  nodeId: string,
  connections: WorkflowRuleConnection[],
): number {
  return connections.filter((connection) => connection.source === nodeId).length;
}

export function outgoingPathBlockMessage(
  node: WorkflowRuleNode | undefined,
  connections: WorkflowRuleConnection[],
): string | null {
  if (!node) return null;
  if (node.type === 'end') return END_OUTGOING_PATH_MESSAGE;
  if (node.type === 'condition') return null;
  if (outgoingPathCount(node.id, connections) > 0) return SINGLE_OUTGOING_PATH_MESSAGE;
  return null;
}

export function workflowOutgoingPathMessage(
  nodes: WorkflowRuleNode[],
  connections: WorkflowRuleConnection[],
): string | null {
  if (nodes.some((node) => node.type === 'end' && outgoingPathCount(node.id, connections) > 0)) {
    return END_OUTGOING_PATH_MESSAGE;
  }
  if (nodes.some((node) => node.type !== 'condition' && node.type !== 'end' && outgoingPathCount(node.id, connections) > 1)) {
    return SINGLE_OUTGOING_PATH_MESSAGE;
  }
  return null;
}

export function workflowAlertTitle(message: string): string {
  if (message === MANUAL_BUTTON_NAME_MESSAGE) return 'Button name required';
  if (message === PATH_NAME_MESSAGE) return 'Path name required';
  if (message === SINGLE_OUTGOING_PATH_MESSAGE) return 'One outgoing path';
  if (message === END_OUTGOING_PATH_MESSAGE) return 'End node path';
  return 'Condition node required';
}

export function workflowMissingManualButtonName(nodes: WorkflowRuleNode[]): boolean {
  return nodes.some((node) => {
    if (node.type !== 'condition') return false;
    const button = conditionManualButton(node.data?.config);
    return button.enabled && button.name.length === 0;
  });
}

export function workflowButtonName(nodes: Array<{ type?: string; node_type?: string; config?: any; data?: { config?: any } }>): string {
  for (const node of nodes) {
    const type = node.type || node.node_type;
    if (type !== 'condition') continue;
    const config = node.data?.config || node.config;
    if (conditionStartsWithButton(config)) return conditionManualButton(config).name;
  }
  return '';
}
