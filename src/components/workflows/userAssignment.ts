import type { UserAssignmentConfig as AssignmentConfig } from '@/types/workflowConfig';

export interface AssignmentActionConfig {
  actionType?: string;
  targetFormId?: string;
  sourceLinkedFormId?: string;
  secondSourceLinkedFormId?: string;
  combinationMode?: string;
  userAssignment?: AssignmentConfig;
  preventDuplicates?: boolean;
}

export function getUserAssignment(config: AssignmentActionConfig | null | undefined): AssignmentConfig | undefined {
  return config?.userAssignment;
}

export function validateUserAssignment(config: AssignmentActionConfig | null | undefined): string | null {
  if (!['create_record', 'create_linked_record', 'create_combination_records'].includes(config?.actionType)) return null;
  const assignment = getUserAssignment(config);
  if (!assignment?.enabled) return null;
  if (!assignment.sourceFieldId) return 'Select the Submission Access Control field to get users or groups from.';
  if (!assignment.targetFieldId) return 'Select the Submission Access Control field in the new record to save the assignment.';
  if (assignment.targetFieldId === '__submitted_by__') {
    return 'Select the Submission Access Control field in the new record to save the assignment.';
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
