export interface ConditionPathName {
  targetNodeId: string;
  name: string;
}

export interface ConditionPathChoice {
  pathId?: string;
  truePathId?: string;
  falsePathId?: string;
}

export interface ConditionPathConnection {
  source_node_id?: string;
  source?: string;
  target_node_id?: string;
  target?: string;
  source_handle?: string | null;
  sourceHandle?: string | null;
  condition_type?: string | null;
}

function connectionTarget(connection: ConditionPathConnection): string {
  return String(connection.target_node_id || connection.target || '');
}

function connectionHandle(connection: ConditionPathConnection): string {
  return String(connection.source_handle || connection.sourceHandle || connection.condition_type || '');
}

export function conditionPathItems(config: any): Array<ConditionPathChoice & Record<string, unknown>> {
  const enhanced = config?.enhancedCondition;
  if (Array.isArray(enhanced?.conditions) && enhanced.conditions.length > 0) return enhanced.conditions;
  if (enhanced) return [enhanced];
  return [];
}

export function usesNamedConditionPaths(config: any): boolean {
  return conditionPathItems(config).some((item) => Boolean(item?.pathId || item?.truePathId || item?.falsePathId));
}

export function conditionPathLabel(config: any, targetNodeId: string, fallback = ''): string {
  const named = (config?.conditionPaths as ConditionPathName[] | undefined)?.find((path) => path.targetNodeId === targetNodeId);
  const name = named?.name?.trim();
  return name || fallback;
}

export function resolveConditionPathTarget(
  pathId: string | undefined,
  fallbackHandle: 'true' | 'false',
  connections: ConditionPathConnection[],
): string | undefined {
  if (pathId) {
    const selected = connections.find((connection) => connectionTarget(connection) === pathId);
    if (selected) return connectionTarget(selected);
  }
  const fallback = connections.find((connection) => connectionHandle(connection) === fallbackHandle);
  return fallback ? connectionTarget(fallback) : undefined;
}

export function selectNamedConditionPaths(
  config: any,
  results: boolean[],
  connections: ConditionPathConnection[],
): { nextNodeIds: string[]; followed: Array<{ condition: number; result: boolean; path: string; targetNodeId?: string }> } {
  const items = conditionPathItems(config);
  const nextNodeIds: string[] = [];
  const followed: Array<{ condition: number; result: boolean; path: string; targetNodeId?: string }> = [];
  items.forEach((item, index) => {
    const result = Boolean(results[index]);
    if (item.pathId) {
      const targetNodeId = result
        ? connections.find((connection) => connectionTarget(connection) === item.pathId)
          ? item.pathId
          : undefined
        : undefined;
      const path = conditionPathLabel(config, targetNodeId || item.pathId, item.pathId);
      followed.push({ condition: index + 1, result, path, targetNodeId });
      if (targetNodeId && !nextNodeIds.includes(targetNodeId)) nextNodeIds.push(targetNodeId);
      return;
    }
    const pathId = result ? item.truePathId : item.falsePathId;
    const targetNodeId = resolveConditionPathTarget(pathId, result ? 'true' : 'false', connections);
    const path = conditionPathLabel(config, targetNodeId || '', pathId || '');
    followed.push({ condition: index + 1, result, path, targetNodeId });
    if (targetNodeId && !nextNodeIds.includes(targetNodeId)) nextNodeIds.push(targetNodeId);
  });
  const defaultPathId = String(config?.defaultPathId || '').trim();
  if (nextNodeIds.length === 0 && defaultPathId) {
    const hasConnection = connections.some((connection) => connectionTarget(connection) === defaultPathId);
    if (hasConnection) {
      nextNodeIds.push(defaultPathId);
      followed.push({
        condition: 0,
        result: false,
        path: conditionPathLabel(config, defaultPathId, defaultPathId),
        targetNodeId: defaultPathId,
      });
    }
  }
  return { nextNodeIds, followed };
}
