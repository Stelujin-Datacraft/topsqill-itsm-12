
export type ConditionType = 'if' | 'switch';
export type ConditionSystemType = 'form_level' | 'field_level';

export type ComparisonOperator = 
  | '==' | '!=' 
  | '<' | '>' | '<=' | '>='
  | 'contains' | 'not_contains'
  | 'in' | 'not_in'
  | 'exists' | 'not_exists'
  | 'starts_with' | 'ends_with'
  // Date/Time specific operators
  | 'after' | 'before' | 'on_or_after' | 'on_or_before'
  | 'between'
  | 'is_today' | 'is_yesterday' | 'is_tomorrow'
  | 'is_current_week' | 'is_last_week' | 'is_next_week'
  | 'is_current_month' | 'is_last_month' | 'is_next_month'
  | 'is_current_year' | 'is_last_year'
  | 'last_n_days' | 'next_n_days'
  | 'not_between'
  | 'current_day' | 'yesterday' | 'tomorrow'
  | 'current_week' | 'last_week' | 'next_week'
  | 'current_month' | 'last_month' | 'next_month'
  | 'current_quarter' | 'last_quarter' | 'next_quarter'
  | 'current_year' | 'last_year' | 'next_year'
  | 'last_days' | 'last_weeks' | 'last_months' | 'last_years'
  | 'next_days' | 'next_weeks' | 'next_months' | 'next_years'
  | 'more_than_days_ago' | 'in_past' | 'in_future'
  | 'same_month' | 'same_year'
  | 'count_equals' | 'count_greater_than' | 'count_less_than'
  | 'contains_any' | 'contains_all' | 'contains_none'
  | 'is_true' | 'is_false'
  | 'is_current_user' | 'is_not_current_user' | 'is_record_submitter'
  | 'user_in_group' | 'user_not_in_group'
  | 'in_current_user_groups' | 'not_in_current_user_groups'
  | 'group_contains_user'
  | 'is_current_record' | 'is_not_current_record'
  | 'file_extension' | 'email_domain' | 'url_domain'
  | 'is_empty' | 'is_not_empty';

export type LogicalOperator = 'AND' | 'OR';

export interface FieldPath {
  type: 'form' | 'user' | 'system' | 'static';
  path: string;
}

// Form-level condition types
export type FormStatusType = 'draft' | 'published' | 'submitted' | 'approved' | 'rejected' | 'archived';
export type FormSubmissionStatusType = 'pending' | 'completed' | 'approved' | 'rejected' | 'in_review';
export type UserPropertyType = 'role' | 'email' | 'department' | 'organization_id' | 'user_id';

export interface FormLevelCondition {
  id: string;
  conditionType: 'form_status' | 'form_submission' | 'user_property';
  formId?: string;
  operator: ComparisonOperator;
  value: string | FormStatusType | FormSubmissionStatusType;
}

export interface ConditionComparisonField {
  fieldId: string;
  /** current: workflow's triggering record; target: record being evaluated */
  source: 'current' | 'target' | 'form';
  formId?: string;
  label?: string;
}

// Field-level condition types
export interface FieldLevelCondition {
  id: string;
  formId: string;
  fieldId: string;
  /** Display label — used by AI binding and canvas preview */
  fieldLabel?: string;
  fieldType: string;
  operator: ComparisonOperator;
  value: any;
  // Linked-records evaluation (cross-reference traversal)
  // When source === 'linkedRecords', the engine reads the cross-reference
  // field on the trigger/source record, fetches each linked submission,
  // evaluates (fieldId/operator/value) on each, and applies the quantifier.
  source?: 'current' | 'linkedRecords';
  crossRefFieldId?: string;
  crossRefFieldLabel?: string;
  linkedFormId?: string;
  linkedFormName?: string;
  quantifier?: 'ALL' | 'ANY' | 'NONE' | 'COUNT_GTE';
  // Saved conditions without these properties retain their original evaluation.
  typed?: boolean;
  valueType?: 'static' | 'field';
  valueTo?: any;
  compareField?: ConditionComparisonField;
  compareFieldTo?: ConditionComparisonField;
  timezone?: string;
  quantifierCount?: number;
}

export interface SimpleCondition {
  id: string;
  leftOperand: FieldPath;
  operator: ComparisonOperator;
  rightOperand: FieldPath | { type: 'static'; value: any };
  compareFieldTo?: ConditionComparisonField;
  fieldType?: string;
  typed?: boolean;
  valueTo?: any;
  timezone?: string;
}

export interface LogicalGroup {
  id: string;
  operator: LogicalOperator;
  conditions: (SimpleCondition | LogicalGroup)[];
}

// Single condition item for multiple conditions support
export interface ConditionItem {
  id: string;
  systemType: ConditionSystemType;
  formLevelCondition?: FormLevelCondition;
  fieldLevelCondition?: FieldLevelCondition;
  // Logical operator to combine with the NEXT condition (not applicable for last item)
  logicalOperatorWithNext?: LogicalOperator;
  /** Named path followed when this condition is true. */
  pathId?: string;
  /** Named path followed when this condition is true. Kept for workflows saved before pathId. */
  truePathId?: string;
  /** Named path followed when this condition is false. Kept for workflows saved before pathId. */
  falsePathId?: string;
}

export interface EnhancedCondition {
  id: string;
  systemType: ConditionSystemType;
  formLevelCondition?: FormLevelCondition;
  fieldLevelCondition?: FieldLevelCondition;
  logicalOperator?: LogicalOperator;
  // Multiple conditions support
  conditions?: ConditionItem[];
  // Manual expression mode
  useManualExpression?: boolean;
  manualExpression?: string; // e.g., "(1 AND 2) OR (3 AND 4)"
}

export interface IfConditionConfig {
  type: 'if';
  condition: SimpleCondition | LogicalGroup | EnhancedCondition;
  truePath?: string;
  falsePath?: string;
}

export interface SwitchCase {
  value: string;
  path: string;
}

export interface SwitchConditionConfig {
  type: 'switch';
  field: FieldPath;
  cases: SwitchCase[];
  defaultPath?: string;
}

export type ConditionConfig = IfConditionConfig | SwitchConditionConfig;

export interface ConditionNodeData {
  conditionType: ConditionType;
  config: ConditionConfig;
  label?: string;
}

export interface ConditionEvaluationContext {
  preparedConditions?: {
    results: Map<object, { result: boolean; waiting: boolean; waitingField?: string }>;
  };
  filterIdentity?: {
    userId?: string;
    groups?: string[];
    recordId?: string;
    recordRef?: string;
    recordSubmittedBy?: string;
    groupMembers?: Record<string, string[]>;
    userGroups?: Record<string, string[]>;
    now?: Date;
  };
  formData: Record<string, any>;
  userProperties: Record<string, any>;
  systemData: {
    approvalStatus?: string;
    currentUserId?: string;
    submissionId?: string;
    workflowExecutionId?: string;
    formStatus?: FormStatusType;
    submissionStatus?: FormSubmissionStatusType;
  };
}

export interface ConditionEvaluationResult {
  success: boolean;
  result: boolean | string;
  error?: string;
  evaluatedConditions?: Record<string, any>;
  // Waiting state for when field values are empty
  waitingForValue?: boolean;
  waitingFields?: string[];
}

// Form and field selection interfaces
export interface FormOption {
  id: string;
  name: string;
  fields: FormFieldOption[];
}

export interface FormFieldOption {
  id: string;
  label: string;
  type: string;
  options?: Array<{ id: string; value: string; label: string }>;
  required: boolean;
  custom_config?: Record<string, any>;
  validation?: Record<string, any>;
}
