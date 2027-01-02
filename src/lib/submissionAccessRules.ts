/* eslint-disable @typescript-eslint/no-explicit-any -- Submission values vary by field type. */
import { evaluateFormCondition, formConditionError, isTypedCondition } from '@/lib/form-conditions';
import type { FilterIdentity } from '@/lib/typed-filters';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';
import { RuleProcessor } from '@/utils/ruleProcessor';
import type { SubmissionAccessFilterCondition, SubmissionAccessFilterRule as SavedAccessFilterRule } from '@/types/form';

export type SubmissionAccessLevel = 'view' | 'edit' | 'admin';

export type SubmissionAccessFilterRule = SavedAccessFilterRule;

const ACCESS_RANK: Record<SubmissionAccessLevel, number> = {
  view: 1,
  edit: 2,
  admin: 3,
};

export function normalizeAccessLevel(value: unknown): SubmissionAccessLevel {
  if (value === 'admin' || value === 'edit' || value === 'view') return value;
  return 'view';
}

export function configuredAccessRules(customConfig: any): SubmissionAccessFilterRule[] {
  const rules = customConfig?.accessRules;
  if (!Array.isArray(rules)) return [];
  return rules.filter((rule): rule is SubmissionAccessFilterRule =>
    Boolean(rule && Array.isArray(rule.conditions) && rule.conditions.length > 0),
  );
}

function fieldTypeOf(fields: any[] | undefined, fieldId: string, fallback?: string): string | undefined {
  const field = fields?.find(item => item.id === fieldId);
  return field?.type || field?.field_type || fallback;
}

function evaluateAccessCondition(
  condition: SubmissionAccessFilterCondition,
  submissionData: Record<string, any>,
  fields: any[] | undefined,
  identity?: FilterIdentity,
): boolean {
  if (!condition?.fieldId || !condition.operator) return false;
  const currentValue = submissionData?.[condition.fieldId];
  if (isTypedCondition(condition)) {
    return evaluateFormCondition(
      condition,
      currentValue,
      submissionData || {},
      identity || {},
      fieldTypeOf(fields, condition.fieldId, condition.fieldType),
    );
  }
  const compareValue = condition.compareToField
    ? submissionData?.[condition.compareToField]
    : condition.value;
  return RuleProcessor.evaluateCondition(
    condition.operator as any,
    currentValue ?? '',
    compareValue,
  );
}

export function evaluateAccessRule(
  rule: SubmissionAccessFilterRule,
  submissionData: Record<string, any>,
  fields?: any[],
  identity?: FilterIdentity,
): boolean {
  const conditions = rule.conditions || [];
  if (conditions.length === 0) return false;

  const context: Record<string, boolean> = {};
  conditions.forEach((condition, index) => {
    context[String(index + 1)] = evaluateAccessCondition(condition, submissionData || {}, fields, identity);
  });

  const expression = String(rule.logicExpression || '').trim()
    || ExpressionEvaluator.generateDefaultExpression(conditions.length);
  try {
    return ExpressionEvaluator.evaluate(expression, context);
  } catch {
    return Object.values(context).every(Boolean);
  }
}

/**
 * Access for users or groups selected on the record.
 * With no filter rules, the field's existing access level is used.
 * With filter rules, matching rules grant their access level. The highest match wins.
 * No matching rule grants no access.
 */
export function accessLevelFromFilters(
  customConfig: any,
  submissionData: Record<string, any>,
  fields?: any[],
  identity?: FilterIdentity,
): SubmissionAccessLevel | null {
  const rules = configuredAccessRules(customConfig);
  if (rules.length === 0) return normalizeAccessLevel(customConfig?.accessLevel);

  let best: SubmissionAccessLevel | null = null;
  for (const rule of rules) {
    if (!evaluateAccessRule(rule, submissionData, fields, identity)) continue;
    const level = normalizeAccessLevel(rule.accessLevel);
    if (!best || ACCESS_RANK[level] > ACCESS_RANK[best]) best = level;
  }
  return best;
}

export function submissionAccessRulesError(rules: unknown, fields?: any[]): string | null {
  if (rules == null) return null;
  if (!Array.isArray(rules)) return 'Access filters are invalid';
  for (const [index, rule] of rules.entries()) {
    const label = `filter ${index + 1}`;
    if (!rule || !Array.isArray(rule.conditions) || rule.conditions.length === 0) {
      return `Add a condition to ${label}`;
    }
    for (const [conditionIndex, condition] of rule.conditions.entries()) {
      if (!condition?.fieldId) return `Select a field for condition ${conditionIndex + 1} in ${label}`;
      if (!condition?.operator) return `Select an operator for condition ${conditionIndex + 1} in ${label}`;
    }
    const conditionError = formConditionError(rule.conditions, fields);
    if (conditionError) return `${conditionError} in ${label}`;
    const expression = String(rule.logicExpression || '').trim();
    if (!expression) return `Enter a logic expression for ${label}`;
    const validation = ExpressionEvaluator.validate(expression);
    if (!validation.valid) return validation.error || `Invalid logic expression in ${label}`;
    if (rule.accessLevel !== 'view' && rule.accessLevel !== 'edit' && rule.accessLevel !== 'admin') {
      return `Select an access level for ${label}`;
    }
  }
  return null;
}
