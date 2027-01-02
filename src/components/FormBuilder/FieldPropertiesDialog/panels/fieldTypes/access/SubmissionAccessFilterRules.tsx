import { useEffect, useState } from 'react';
import { backend as supabase } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Plus, Trash2 } from 'lucide-react';
import { FormConditionOperator, FormConditionValue } from '@/components/rules/FormConditionEditor';
import { conditionFieldType, isConditionField, typedConditionPatch } from '@/lib/form-conditions';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';
import type { SubmissionAccessFilterCondition, SubmissionAccessFilterRule } from '@/types/form';

interface AccessFormField {
  id: string;
  label: string;
  type?: string;
  field_type?: string;
  options?: unknown;
  customConfig?: unknown;
  custom_config?: unknown;
}

interface SubmissionAccessFilterRulesProps {
  formId?: string;
  rules: SubmissionAccessFilterRule[];
  onChange: (rules: SubmissionAccessFilterRule[]) => void;
}

function newCondition(): SubmissionAccessFilterCondition {
  return {
    id: `condition-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fieldId: '',
    operator: 'equals',
    value: '',
    typed: true,
    fieldType: 'text',
  };
}

function newRule(): SubmissionAccessFilterRule {
  return {
    id: `access-filter-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    conditions: [newCondition()],
    logicExpression: '1',
    accessLevel: 'view',
  };
}

export function SubmissionAccessFilterRules({ formId, rules, onChange }: SubmissionAccessFilterRulesProps) {
  const [fields, setFields] = useState<AccessFormField[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!formId) {
        setFields([]);
        return;
      }
      const { data } = await supabase
        .from('form_fields')
        .select('id, label, field_type, options, custom_config')
        .eq('form_id', formId)
        .order('field_order', { ascending: true });
      if (cancelled) return;
      setFields((data || []).map((field: AccessFormField) => ({
        ...field,
        type: field.field_type,
        customConfig: field.custom_config,
      })));
    };
    void load();
    return () => { cancelled = true; };
  }, [formId]);

  const conditionFields = fields.filter(field => isConditionField(field));

  const updateRule = (ruleId: string, patch: Partial<SubmissionAccessFilterRule>) => {
    onChange(rules.map(rule => rule.id === ruleId ? { ...rule, ...patch } : rule));
  };

  const updateCondition = (ruleId: string, conditionId: string, patch: Partial<SubmissionAccessFilterCondition>) => {
    onChange(rules.map(rule => {
      if (rule.id !== ruleId) return rule;
      return {
        ...rule,
        conditions: rule.conditions.map(condition => condition.id === conditionId ? { ...condition, ...patch } : condition),
      };
    }));
  };

  const addCondition = (ruleId: string) => {
    onChange(rules.map(rule => {
      if (rule.id !== ruleId) return rule;
      const conditions = [...rule.conditions, newCondition()];
      return {
        ...rule,
        conditions,
        logicExpression: ExpressionEvaluator.generateDefaultExpression(conditions.length),
      };
    }));
  };

  const removeCondition = (ruleId: string, conditionId: string) => {
    onChange(rules.map(rule => {
      if (rule.id !== ruleId || rule.conditions.length === 1) return rule;
      const conditions = rule.conditions.filter(condition => condition.id !== conditionId);
      return {
        ...rule,
        conditions,
        logicExpression: ExpressionEvaluator.generateDefaultExpression(conditions.length),
      };
    }));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label>Access Filters</Label>
          <p className="text-sm text-muted-foreground">
            When a filter matches the record, the users or groups selected in this field receive that filter&apos;s access.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rules, newRule()])}>
          <Plus className="h-4 w-4 mr-1" />
          Add Filter
        </Button>
      </div>

      {rules.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No filters added. The access level below is used for every matching record.
        </p>
      )}

      {rules.map((rule, ruleIndex) => {
        const expression = rule.logicExpression || '';
        const validation = expression.trim() ? ExpressionEvaluator.validate(expression) : { valid: false, error: 'Enter a logic expression' };
        return (
          <div key={rule.id} className="rounded-md border p-3 space-y-3">
            <div className="flex items-center justify-between">
              <Badge variant="secondary">Filter {ruleIndex + 1}</Badge>
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange(rules.filter(item => item.id !== rule.id))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>

            {rule.conditions.map((condition, conditionIndex) => {
              const field = conditionFields.find(item => item.id === condition.fieldId);
              return (
                <div key={condition.id} className="rounded-md bg-muted/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Condition {conditionIndex + 1}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={rule.conditions.length === 1}
                      onClick={() => removeCondition(rule.id, condition.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <div>
                      <Label>Field</Label>
                      <Select
                        value={condition.fieldId || ''}
                        onValueChange={(value) => {
                          const selected = conditionFields.find(item => item.id === value);
                          updateCondition(rule.id, condition.id, {
                            fieldId: value,
                            ...typedConditionPatch(selected ? conditionFieldType(selected) : 'text'),
                          } as Partial<SubmissionAccessFilterCondition>);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select field" />
                        </SelectTrigger>
                        <SelectContent>
                          {conditionFields.map(item => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Operator</Label>
                      <FormConditionOperator
                        condition={condition}
                        field={field}
                        onChange={(patch) => updateCondition(rule.id, condition.id, patch as Partial<SubmissionAccessFilterCondition>)}
                      />
                    </div>
                    <div>
                      <Label>Value</Label>
                      <FormConditionValue
                        condition={condition}
                        field={field}
                        sourceFields={conditionFields}
                        onChange={(patch) => updateCondition(rule.id, condition.id, patch as Partial<SubmissionAccessFilterCondition>)}
                      />
                    </div>
                  </div>
                </div>
              );
            })}

            <Button type="button" variant="outline" size="sm" onClick={() => addCondition(rule.id)}>
              <Plus className="h-4 w-4 mr-1" />
              Add Condition
            </Button>

            <div>
              <Label>Logic Expression</Label>
              <Textarea
                value={expression}
                onChange={(event) => updateRule(rule.id, { logicExpression: event.target.value })}
                placeholder="e.g., 1 AND (2 OR 3)"
                className="font-mono"
                rows={2}
              />
              {!validation.valid && (
                <p className="text-sm text-destructive mt-1">{validation.error}</p>
              )}
              <p className="text-xs text-muted-foreground mt-1">
                Use condition numbers with AND, OR, NOT, and parentheses. Available conditions: {rule.conditions.map((_, index) => index + 1).join(', ')}
              </p>
            </div>

            <div>
              <Label>Access Level</Label>
              <Select
                value={rule.accessLevel || 'view'}
                onValueChange={(value) => updateRule(rule.id, { accessLevel: value as SubmissionAccessFilterRule['accessLevel'] })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="view">View Only</SelectItem>
                  <SelectItem value="edit">View & Edit</SelectItem>
                  <SelectItem value="admin">Full Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        );
      })}
    </div>
  );
}
