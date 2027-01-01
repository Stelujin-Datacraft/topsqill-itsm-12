export const START_NEEDS_CONDITION_MESSAGE =
  'Add a condition node after the start node. Conditions, path names, and the manual button are set on the condition node.';

export const MANUAL_BUTTON_NAME_MESSAGE =
  'Give the manual button a name. That name is shown on the record.';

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
