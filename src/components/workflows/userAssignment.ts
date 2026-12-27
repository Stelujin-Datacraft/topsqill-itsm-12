import type { UserAssignmentConfig as AssignmentConfig } from '@/types/workflowConfig';

export interface AssignmentActionConfig {
  actionType?: string;
  targetFormId?: string;
  sourceLinkedFormId?: string;
  secondSourceLinkedFormId?: string;
  combinationMode?: string;
  userAssignment?: AssignmentConfig;
  perUserExpansion?: {
    enabled: boolean;
    source: 'first_source' | 'second_source';
    assignTo: 'submitted_by' | 'field' | 'both';
    userFieldId?: string;
    sourceAccessFieldId?: string;
  };
  preventDuplicates?: boolean;
}

export function getUserAssignment(config: AssignmentActionConfig | null | undefined): AssignmentConfig | undefined {
  if (config?.userAssignment) return config.userAssignment;
  const legacy = config?.perUserExpansion;
  if (config?.actionType === 'create_combination_records' && legacy?.enabled) {
    return {
      enabled: true,
      source: legacy.source || 'first_source',
      sourceFieldId: legacy.sourceAccessFieldId || '',
      mode: 'per_user',
      targetFieldId: legacy.assignTo === 'submitted_by' ? '__submitted_by__' : (legacy.userFieldId || ''),
      alsoSubmittedBy: !legacy.assignTo || legacy.assignTo === 'both',
      preventDuplicates: config.preventDuplicates !== false,
    };
  }
  return undefined;
}

export function validateUserAssignment(config: AssignmentActionConfig | null | undefined): string | null {
  if (!['create_record', 'create_linked_record', 'create_combination_records'].includes(config?.actionType)) return null;
  const assignment = getUserAssignment(config);
  if (!assignment?.enabled) return null;
  if (!assignment.sourceFieldId) return 'Select the field to get users or groups from.';
  if (!assignment.targetFieldId) return 'Select where to save the assignment in the new record.';
  if (assignment.mode === 'shared' && assignment.targetFieldId === '__submitted_by__') {
    return 'Select a field in the new record to save the shared assignment.';
  }
  if (assignment.targetFormId && assignment.targetFormId !== config.targetFormId) {
    return 'The form for new records changed. Select where to save the assignment again.';
  }
  return null;
}

export function userAssignmentSummary(config: AssignmentActionConfig): string {
  const assignment = getUserAssignment(config);
  return assignment?.mode === 'shared'
    ? '1 shared record for all selected users and groups'
    : '1 record for each selected user or group member';
}
