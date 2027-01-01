import React, { useState, useCallback, useMemo, useEffect, KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Settings, Users, FileText, Database, CheckCircle, Plus, Trash2, AlertCircle, Star, Calendar, Clock, Globe, X, Code, ListTree } from 'lucide-react';
import { 
  ConditionSystemType,
  FormLevelCondition,
  FieldLevelCondition,
  EnhancedCondition,
  ComparisonOperator,
  LogicalOperator,
  ConditionItem,
  ConditionComparisonField
} from '@/types/conditions';
import { useConditionFormData, useFormFields } from '@/hooks/useConditionFormData';
import { useCrossReferenceFields } from '@/hooks/useCrossReferenceFields';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import axios from 'axios';
import { useOrganizationUsers } from '@/hooks/useOrganizationUsers';
import { useGroups } from '@/hooks/useGroups';
import { LogicalExpressionInput } from './LogicalExpressionInput';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';
import {
  coerceOperatorForFieldType,
  getOperatorsForFieldType,
  getOperatorsForSavedCondition,
  isNoValueConditionOperator,
  toTypedFilterOperator,
  normalizeConditionOperator,
  normalizeRelativeDateCondition,
} from '@/utils/conditionOperators';
import { bindConditionToFormFields } from '@/lib/bindConditionToFormFields';
import { ConditionComparisonInput, comparisonFieldLabel, ComparisonFieldGroup } from './ConditionComparisonInput';
import { filterCategory, filterIsRange, filterIsRelativeAmount, filterSupportsSource, localFilterTimezone } from '@/lib/typed-filters';
import { isNewConditionOperator } from '@/services/workflow/typed-conditions';

// Phone country codes
const PHONE_COUNTRY_CODES = [
  { code: '+1', country: 'US', name: 'United States' },
  { code: '+1', country: 'CA', name: 'Canada' },
  { code: '+44', country: 'GB', name: 'United Kingdom' },
  { code: '+33', country: 'FR', name: 'France' },
  { code: '+49', country: 'DE', name: 'Germany' },
  { code: '+81', country: 'JP', name: 'Japan' },
  { code: '+61', country: 'AU', name: 'Australia' },
  { code: '+55', country: 'BR', name: 'Brazil' },
  { code: '+91', country: 'IN', name: 'India' },
  { code: '+86', country: 'CN', name: 'China' },
];

// Currency list
const CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'GBP', name: 'British Pound', symbol: '£' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
];

// Country type for country field
interface Country {
  name: string;
  code: string;
  flag: string;
}

// Hook to fetch countries
const useCountries = () => {
  const [countries, setCountries] = useState<Country[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchCountries = async () => {
      try {
        const response = await axios.get('https://restcountries.com/v3.1/all?fields=name,flags,cca2');
        const data = response.data.map((country: any) => ({
          name: country.name?.common || '',
          code: country.cca2 || '',
          flag: country.flags?.svg || country.flags?.png || ''
        }));
        setCountries(data.sort((a: Country, b: Country) => a.name.localeCompare(b.name)));
      } catch (err) {
        console.error('Error fetching countries:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchCountries();
  }, []);

  return { countries, loading };
};

interface EnhancedConditionBuilderProps {
  value?: EnhancedCondition;
  onChange: (condition: EnhancedCondition) => void;
  triggerFormId?: string;
  triggerFormName?: string;
  paths?: Array<{ id: string; name: string }>;
}

export function EnhancedConditionBuilder({ value, onChange, triggerFormId, triggerFormName, paths = [] }: EnhancedConditionBuilderProps) {
  const [conditions, setConditions] = useState<ConditionItem[]>(() => {
    if (value?.conditions && value.conditions.length > 0) {
      return value.conditions;
    }
    if (value?.formLevelCondition || value?.fieldLevelCondition) {
      return [{
        id: `condition-${Date.now()}`,
        systemType: value.systemType || 'form_level',
        formLevelCondition: value.formLevelCondition,
        fieldLevelCondition: value.fieldLevelCondition,
        logicalOperatorWithNext: 'AND'
      }];
    }
    return [{
      id: `condition-${Date.now()}`,
      systemType: 'field_level',
      fieldCondition: {
        id: `field-${Date.now()}`,
        fieldId: '',
        operator: '==',
        value: ''
      },
      logicalOperatorWithNext: 'AND'
    }];
  });
  
  const [useManualExpression, setUseManualExpression] = useState(value?.useManualExpression || false);
  const [manualExpression, setManualExpression] = useState(value?.manualExpression || '');
  
  const { forms, isLoading } = useConditionFormData();

  const validForms = useMemo(() => {
    return forms.filter(form => form.id && form.id.trim() !== '');
  }, [forms]);

  // Generate condition labels for the expression input
  const conditionLabels = useMemo(() => {
    return conditions.map((c, i) => {
      if (c.systemType === 'form_level') {
        const type = c.formLevelCondition?.conditionType || 'form_status';
        const val = c.formLevelCondition?.value || '';
        return `${type}: ${val}`;
      } else {
        const fieldId = c.fieldLevelCondition?.fieldId || '';
        return `field: ${fieldId.substring(0, 8)}...`;
      }
    });
  }, [conditions]);

  const updateParent = useCallback((newConditions: ConditionItem[], newUseManual?: boolean, newExpression?: string) => {
    const updatedCondition: EnhancedCondition = {
      id: value?.id || `enhanced-condition-${Date.now()}`,
      systemType: newConditions[0]?.systemType || 'form_level',
      conditions: newConditions,
      formLevelCondition: newConditions[0]?.formLevelCondition,
      fieldLevelCondition: newConditions[0]?.fieldLevelCondition,
      useManualExpression: newUseManual !== undefined ? newUseManual : useManualExpression,
      manualExpression: newExpression !== undefined ? newExpression : manualExpression
    };
    onChange(updatedCondition);
  }, [value?.id, onChange, useManualExpression, manualExpression]);

  const handleToggleManualMode = useCallback((checked: boolean) => {
    setUseManualExpression(checked);
    if (checked && !manualExpression) {
      // Generate default expression from current conditions
      const defaultExpr = ExpressionEvaluator.generateDefaultExpression(conditions.length, 'AND');
      setManualExpression(defaultExpr);
      updateParent(conditions, checked, defaultExpr);
    } else {
      updateParent(conditions, checked, manualExpression);
    }
  }, [conditions, manualExpression, updateParent]);

  const handleExpressionChange = useCallback((expression: string) => {
    setManualExpression(expression);
    updateParent(conditions, useManualExpression, expression);
  }, [conditions, useManualExpression, updateParent]);

  const handleAddCondition = useCallback(() => {
    const newCondition: ConditionItem = {
      id: `condition-${Date.now()}`,
      systemType: 'field_level',
      fieldLevelCondition: {
        id: `field-level-${Date.now()}`,
        formId: '',
        fieldId: '',
        fieldType: 'text',
        operator: '==',
        value: ''
      },
      logicalOperatorWithNext: 'AND'
    };
    const newConditions = [...conditions, newCondition];
    setConditions(newConditions);
    
    // Auto-update expression if in manual mode
    if (useManualExpression) {
      const newExpr = manualExpression 
        ? `${manualExpression} AND ${newConditions.length}` 
        : ExpressionEvaluator.generateDefaultExpression(newConditions.length, 'AND');
      setManualExpression(newExpr);
      updateParent(newConditions, useManualExpression, newExpr);
    } else {
      updateParent(newConditions);
    }
  }, [conditions, updateParent, useManualExpression, manualExpression]);

  const handleRemoveCondition = useCallback((conditionId: string) => {
    if (conditions.length <= 1) return;
    const removedIndex = conditions.findIndex(c => c.id === conditionId);
    const newConditions = conditions.filter(c => c.id !== conditionId);
    setConditions(newConditions);
    
    // Update expression if in manual mode - remove the deleted condition number
    if (useManualExpression && removedIndex !== -1) {
      // Renumber conditions in expression
      let newExpr = manualExpression;
      const removedNum = removedIndex + 1;
      
      // Remove references to the deleted condition
      newExpr = newExpr.replace(new RegExp(`\\b${removedNum}\\b`, 'g'), '');
      
      // Renumber higher conditions
      for (let i = conditions.length; i > removedNum; i--) {
        newExpr = newExpr.replace(new RegExp(`\\b${i}\\b`, 'g'), String(i - 1));
      }
      
      // Clean up any double operators or orphaned parentheses
      newExpr = newExpr
        .replace(/\s+/g, ' ')
        .replace(/AND\s+AND/gi, 'AND')
        .replace(/OR\s+OR/gi, 'OR')
        .replace(/AND\s+OR/gi, 'OR')
        .replace(/OR\s+AND/gi, 'AND')
        .replace(/\(\s*\)/g, '')
        .replace(/\(\s+/g, '(')
        .replace(/\s+\)/g, ')')
        .trim();
      
      // If expression becomes invalid or empty, regenerate
      const validation = ExpressionEvaluator.validate(newExpr);
      if (!newExpr || !validation.valid) {
        newExpr = ExpressionEvaluator.generateDefaultExpression(newConditions.length, 'AND');
      }
      
      setManualExpression(newExpr);
      updateParent(newConditions, useManualExpression, newExpr);
    } else {
      updateParent(newConditions);
    }
  }, [conditions, updateParent, useManualExpression, manualExpression]);

  const handleConditionChange = useCallback((conditionId: string, updatedItem: Partial<ConditionItem>) => {
    const newConditions = conditions.map(c => 
      c.id === conditionId ? { ...c, ...updatedItem } : c
    );
    setConditions(newConditions);
    updateParent(newConditions);
  }, [conditions, updateParent]);

  const handleLogicalOperatorChange = useCallback((conditionId: string, operator: LogicalOperator) => {
    const newConditions = conditions.map(c => 
      c.id === conditionId ? { ...c, logicalOperatorWithNext: operator } : c
    );
    setConditions(newConditions);
    updateParent(newConditions);
  }, [conditions, updateParent]);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-3 text-muted-foreground">
        <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
        Loading forms...
      </div>
    );
  }

  if (validForms.length === 0) {
    return (
      <div className="flex items-center gap-2 p-3 text-amber-600 bg-amber-50 rounded-md">
        <AlertCircle className="h-4 w-4" />
        <span className="text-sm">No forms available. Please create and publish forms first.</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Mode Toggle */}
      <div className="flex items-center justify-between p-2 bg-muted/30 rounded-md border border-border/50">
        <div className="flex items-center gap-2">
          {useManualExpression ? (
            <Code className="h-4 w-4 text-module-api" />
          ) : (
            <ListTree className="h-4 w-4 text-muted-foreground" />
          )}
          <span className="text-xs font-medium">
            {useManualExpression ? 'Manual Expression Mode' : 'Visual Builder Mode'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="expression-mode" className="text-xs text-muted-foreground">
            Use manual expression
          </Label>
          <Switch
            id="expression-mode"
            checked={useManualExpression}
            onCheckedChange={handleToggleManualMode}
            className="scale-75"
          />
        </div>
      </div>

      {/* Conditions List */}
      {conditions.map((condition, index) => (
        <div key={condition.id}>
          <SingleConditionBuilder
            condition={condition}
            forms={validForms}
            index={index}
            canRemove={conditions.length > 1}
            triggerFormId={triggerFormId}
            triggerFormName={triggerFormName}
            onChange={(updated) => handleConditionChange(condition.id, updated)}
            onRemove={() => handleRemoveCondition(condition.id)}
          />

          {paths.length > 0 && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">When true, follow</Label>
                <Select
                  value={condition.truePathId || '__default_true'}
                  onValueChange={(value) => handleConditionChange(condition.id, { truePathId: value === '__default_true' ? undefined : value })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Select path" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default_true">True path</SelectItem>
                    {paths.map((path) => (
                      <SelectItem key={`true-${condition.id}-${path.id}`} value={path.id}>{path.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">When false, follow</Label>
                <Select
                  value={condition.falsePathId || '__default_false'}
                  onValueChange={(value) => handleConditionChange(condition.id, { falsePathId: value === '__default_false' ? undefined : value })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Select path" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default_false">False path</SelectItem>
                    {paths.map((path) => (
                      <SelectItem key={`false-${condition.id}-${path.id}`} value={path.id}>{path.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          
          {/* Per-condition logical operator selector - only show if not last condition AND not in manual mode */}
          {index < conditions.length - 1 && !useManualExpression && (
            <div className="flex items-center justify-center py-1">
              <Select 
                value={condition.logicalOperatorWithNext || 'AND'} 
                onValueChange={(v) => handleLogicalOperatorChange(condition.id, v as LogicalOperator)}
              >
                <SelectTrigger className="w-24 h-7 text-xs font-medium bg-primary/10 border-primary/30">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AND">AND</SelectItem>
                  <SelectItem value="OR">OR</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      ))}

      {/* Manual Expression Input */}
      {useManualExpression && conditions.length > 1 && (
        <LogicalExpressionInput
          value={manualExpression}
          onChange={handleExpressionChange}
          conditionCount={conditions.length}
          conditionLabels={conditionLabels}
        />
      )}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleAddCondition}
        className="w-full border-dashed h-8 text-xs"
      >
        <Plus className="h-3 w-3 mr-1 text-module-forms" />
        Add Condition
      </Button>
    </div>
  );
}

interface SingleConditionBuilderProps {
  condition: ConditionItem;
  forms: any[];
  index: number;
  canRemove: boolean;
  triggerFormId?: string;
  triggerFormName?: string;
  onChange: (updated: Partial<ConditionItem>) => void;
  onRemove: () => void;
}

function SingleConditionBuilder({ condition, forms, index, canRemove, triggerFormId, triggerFormName, onChange, onRemove }: SingleConditionBuilderProps) {
  const handleSystemTypeChange = (type: ConditionSystemType) => {
    if (type === 'form_level') {
      onChange({
        systemType: type,
        formLevelCondition: {
          id: `form-level-${Date.now()}`,
          conditionType: 'form_status',
          operator: '==',
          value: 'submitted'
        },
        fieldLevelCondition: undefined
      });
    } else {
      onChange({
        systemType: type,
        fieldLevelCondition: {
          id: `field-level-${Date.now()}`,
          formId: '',
          fieldId: '',
          fieldType: 'text',
          operator: '==',
          value: ''
        },
        formLevelCondition: undefined
      });
    }
  };

  return (
    <Card className="border-border">
      <CardHeader className="py-2 px-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="h-5 w-5 flex items-center justify-center p-0 text-xs">
              {index + 1}
            </Badge>
            {/* Form Level hidden - Field Level is the only option */}
            <div className="flex items-center gap-1 px-2 py-1 bg-muted rounded text-xs">
              <Database className="h-3 w-3 text-module-query" />
              Field-Level
            </div>
          </div>
          {canRemove && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onRemove}
              className="h-6 w-6 p-0"
            >
              <Trash2 className="h-3 w-3 text-module-compliance" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-0 pb-3 px-3">
        {condition.systemType === 'form_level' ? (
          <FormLevelConditionBuilder
            condition={condition.formLevelCondition}
            forms={forms}
            onChange={(formLevelCondition) => onChange({ formLevelCondition })}
          />
        ) : (
          <FieldLevelConditionBuilder
            condition={condition.fieldLevelCondition}
            forms={forms}
            triggerFormId={triggerFormId}
            triggerFormName={triggerFormName}
            onChange={(fieldLevelCondition) => onChange({ fieldLevelCondition })}
          />
        )}
      </CardContent>
    </Card>
  );
}

interface FormLevelConditionBuilderProps {
  condition?: FormLevelCondition;
  forms: any[];
  onChange: (condition: FormLevelCondition) => void;
}

const FormLevelConditionBuilder = React.memo(({ condition, forms, onChange }: FormLevelConditionBuilderProps) => {
  const [selectedForm, setSelectedForm] = useState(condition?.formId || '');
  const [conditionType, setConditionType] = useState<'form_status' | 'form_submission' | 'user_property'>(
    condition?.conditionType || 'form_status'
  );
  const [operator, setOperator] = useState<ComparisonOperator>(condition?.operator || '==');
  const [value, setValue] = useState(condition?.value as string || '');

  // Use ref to store latest onChange to avoid infinite loops
  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  React.useEffect(() => {
    const timeoutId = setTimeout(() => {
      const updatedCondition: FormLevelCondition = {
        id: condition?.id || `form-level-${Date.now()}`,
        conditionType,
        operator,
        value,
        formId: selectedForm
      };
      onChangeRef.current(updatedCondition);
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [selectedForm, conditionType, operator, value, condition?.id]);

  const getConditionTypeOptions = useMemo(() => [
    { value: 'form_status', label: 'Form Status', icon: Settings },
    { value: 'form_submission', label: 'Submission Status', icon: FileText },
    { value: 'user_property', label: 'User Property', icon: Users }
  ], []);

  const getValueOptions = useMemo(() => {
    switch (conditionType) {
      case 'form_status':
        return [
          { value: 'draft', label: 'Draft' },
          { value: 'published', label: 'Published' },
          { value: 'active', label: 'Active' },
          { value: 'submitted', label: 'Submitted' },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected', label: 'Rejected' },
          { value: 'archived', label: 'Archived' }
        ];
      case 'form_submission':
        return [
          { value: 'pending', label: 'Pending' },
          { value: 'completed', label: 'Completed' },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected', label: 'Rejected' },
          { value: 'in_review', label: 'In Review' },
          { value: 'needs_revision', label: 'Needs Revision' }
        ];
      case 'user_property':
        return [
          { value: 'admin', label: 'Admin' },
          { value: 'user', label: 'User' },
          { value: 'owner', label: 'Owner' },
          { value: 'submitter', label: 'Submitter' },
          { value: 'viewer', label: 'Viewer' }
        ];
      default:
        return [];
    }
  }, [conditionType]);

  return (
    <div className="space-y-2">
      <div>
        <Label className="text-xs text-muted-foreground mb-1 block">Type</Label>
        <Select value={conditionType} onValueChange={(v) => setConditionType(v as any)}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {getConditionTypeOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                <div className="flex items-center gap-1">
                  <opt.icon className="h-3 w-3" />
                  {opt.label}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {(conditionType === 'form_status' || conditionType === 'form_submission') && (
        <div>
          <Label className="text-xs text-muted-foreground mb-1 block">Form</Label>
          <Select value={selectedForm} onValueChange={setSelectedForm}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="Select form" />
            </SelectTrigger>
            <SelectContent>
              {forms.map((form) => (
                <SelectItem key={form.id} value={form.id}>
                  {form.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div>
        <Label className="text-xs text-muted-foreground mb-1 block">Operator</Label>
        <Select value={operator} onValueChange={(v) => setOperator(v as ComparisonOperator)}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="==">Equals</SelectItem>
            <SelectItem value="!=">Not Equals</SelectItem>
            <SelectItem value="contains">Contains</SelectItem>
            <SelectItem value="not_contains">Not Contains</SelectItem>
            <SelectItem value="exists">Exists</SelectItem>
            <SelectItem value="not_exists">Not Exists</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div>
        <Label className="text-xs text-muted-foreground mb-1 block">Value</Label>
        <Select value={value} onValueChange={setValue}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="Select value" />
          </SelectTrigger>
          <SelectContent>
            {getValueOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {selectedForm && value && (
        <div className="text-xs bg-muted/50 p-2 rounded flex items-center gap-1">
          <CheckCircle className="h-3 w-3 text-green-600" />
          <span>
            <strong>{forms.find(f => f.id === selectedForm)?.name || 'Form'}</strong>
            {' '}{operator === '==' ? 'is' : operator === '!=' ? 'is not' : operator}{' '}
            <strong>{getValueOptions.find(o => o.value === value)?.label || value}</strong>
          </span>
        </div>
      )}
    </div>
  );
});

// Check if operator requires no value input (relative date operators)
const isNoValueOperator = (operator: ComparisonOperator): boolean => {
  return isNoValueConditionOperator(operator);
};

// Check if operator requires a number input (N days)
const isNDaysOperator = (operator: ComparisonOperator): boolean => {
  return ['last_n_days', 'next_n_days'].includes(operator);
};

// Check if operator requires two values (between)
const isBetweenOperator = (operator: ComparisonOperator): boolean => {
  return operator === 'between';
};

// Specialized Value Input Component for different field types
interface FieldValueInputProps {
  fieldType: string;
  value: string;
  onChange: (value: string) => void;
  valueOptions: Array<{ value: string; label: string }> | null;
  selectedFieldData?: any;
  operator?: ComparisonOperator;
}

const FieldValueInput = React.memo(({ fieldType, value, onChange, valueOptions, selectedFieldData, operator }: FieldValueInputProps) => {
  const normalizedType = (fieldType || '').toLowerCase().replace(/[_\s]/g, '-');
  const { countries, loading: countriesLoading } = useCountries();
  const { users: orgUsers, loading: usersLoading } = useOrganizationUsers();
  const { groups: orgGroups, loading: groupsLoading } = useGroups();
  
  // State for tag input (must be at top level)
  const [tagInput, setTagInput] = useState('');
  
  // Parse phone value at top level
  const [phoneCountryCode, phoneNumber] = useMemo(() => {
    if (!value) return ['+1', ''];
    if (value.includes(' ')) {
      const parts = value.split(' ');
      return [parts[0], parts.slice(1).join(' ')];
    }
    return ['+1', value];
  }, [value]);
  
  // Parse tags at top level
  const tags = useMemo(() => {
    if (!value) return [];
    try {
      return Array.isArray(value) ? value : JSON.parse(value);
    } catch {
      return value ? value.split(',').map((t: string) => t.trim()).filter(Boolean) : [];
    }
  }, [value]);
  
  // Parse multi-select values at top level
  const selectedMultiValues = useMemo(() => {
    if (!value) return [];
    try {
      return Array.isArray(value) ? value : JSON.parse(value);
    } catch {
      return value ? [value] : [];
    }
  }, [value]);
  
  // Parse currency value at top level
  const [currencyCode, currencyAmount] = useMemo(() => {
    if (!value) return ['USD', ''];
    try {
      const parsed = JSON.parse(value);
      return [parsed.currency || 'USD', String(parsed.amount || '')];
    } catch {
      return ['USD', value];
    }
  }, [value]);
  
  // Determine slider config
  const sliderConfig = useMemo(() => {
    if (normalizedType === 'slider' || normalizedType === 'range') {
      const config = selectedFieldData as any;
      return {
        min: Number(config?.validation?.min ?? config?.custom_config?.min ?? 0),
        max: Number(config?.validation?.max ?? config?.custom_config?.max ?? 100),
        step: Number(config?.validation?.step ?? config?.custom_config?.step ?? 1)
      };
    }
    return null;
  }, [normalizedType, selectedFieldData]);

  // Determine rating config
  const ratingConfig = useMemo(() => {
    if (normalizedType === 'rating' || normalizedType === 'star-rating' || normalizedType === 'starrating') {
      const config = selectedFieldData as any;
      return {
        max: Number(config?.custom_config?.maxRating ?? config?.validation?.max ?? 5)
      };
    }
    return null;
  }, [normalizedType, selectedFieldData]);

  const hasValueOptions = Array.isArray(valueOptions) && valueOptions.length > 0;

  // Get submission access config from field - uses allowedUsers and allowedGroups arrays of IDs
  const submissionAccessOptions = useMemo(() => {
    if (normalizedType === 'submission-access' || normalizedType === 'submissionaccess') {
      const config = selectedFieldData?.custom_config || {};
      const users: Array<{ value: string; label: string }> = [];
      const groups: Array<{ value: string; label: string }> = [];
      
      // Extract configured users from allowedUsers (array of user IDs)
      const allowedUserIds = config.allowedUsers || [];
      if (Array.isArray(allowedUserIds) && allowedUserIds.length > 0 && orgUsers) {
        allowedUserIds.forEach((userId: string) => {
          const user = orgUsers.find(u => u.id === userId);
          if (user) {
            const label = `${user.first_name || ''} ${user.last_name || ''} (${user.email})`.trim();
            // Store UUID instead of email for comparison with submission data
            users.push({ value: `user:${userId}`, label });
          }
        });
      }
      
      // Extract configured groups from allowedGroups (array of group IDs)
      const allowedGroupIds = config.allowedGroups || [];
      if (Array.isArray(allowedGroupIds) && allowedGroupIds.length > 0 && orgGroups) {
        allowedGroupIds.forEach((groupId: string) => {
          const group = orgGroups.find(g => g.id === groupId);
          if (group) {
            // Store UUID instead of name for comparison with submission data
            groups.push({ value: `group:${groupId}`, label: `Group: ${group.name}` });
          }
        });
      }
      
      // If no specific users/groups configured, show all org users and groups
      if (users.length === 0 && groups.length === 0) {
        orgUsers?.forEach(user => {
          const label = `${user.first_name || ''} ${user.last_name || ''} (${user.email})`.trim();
          // Store UUID instead of email for comparison with submission data
          users.push({ value: `user:${user.id}`, label });
        });
        orgGroups?.forEach(group => {
          // Store UUID instead of name for comparison with submission data
          groups.push({ value: `group:${group.id}`, label: `Group: ${group.name}` });
        });
      }
      
      return { users, groups, hasConfig: users.length > 0 || groups.length > 0 };
    }
    return { users: [], groups: [], hasConfig: false };
  }, [normalizedType, selectedFieldData, orgUsers, orgGroups]);

  // Parse between values for date/time/number fields
  const [betweenStart, betweenEnd] = useMemo(() => {
    if (!value) return ['', ''];
    const parts = value.split(',').map(v => v.trim());
    return [parts[0] || '', parts[1] || ''];
  }, [value]);

  // Render specialized input based on field type
  const renderInput = () => {
    // Handle no-value operators (relative date operators, exists, not_exists)
    if (operator && isNoValueOperator(operator)) {
      return (
        <div className="h-8 text-xs flex items-center text-muted-foreground italic bg-muted/30 rounded px-2">
          No value required
        </div>
      );
    }
    
    // Handle N days operators
    if (operator && isNDaysOperator(operator)) {
      return (
        <Input
          type="number"
          min={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Number of days"
          className="h-8 text-xs"
        />
      );
    }
    
    // Handle between operator for date fields
    if (operator === 'between' && normalizedType === 'date') {
      return (
        <div className="flex gap-1 items-center">
          <Input
            type="date"
            value={betweenStart}
            onChange={(e) => onChange(`${e.target.value},${betweenEnd}`)}
            className="h-8 text-xs flex-1"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="date"
            value={betweenEnd}
            onChange={(e) => onChange(`${betweenStart},${e.target.value}`)}
            className="h-8 text-xs flex-1"
          />
        </div>
      );
    }
    
    // Handle between operator for datetime fields
    if (operator === 'between' && (normalizedType === 'datetime' || normalizedType === 'date-time' || normalizedType === 'datetime-local')) {
      return (
        <div className="flex gap-1 items-center">
          <Input
            type="datetime-local"
            value={betweenStart}
            onChange={(e) => onChange(`${e.target.value},${betweenEnd}`)}
            className="h-8 text-xs flex-1"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="datetime-local"
            value={betweenEnd}
            onChange={(e) => onChange(`${betweenStart},${e.target.value}`)}
            className="h-8 text-xs flex-1"
          />
        </div>
      );
    }
    
    // Handle between operator for time fields
    if (operator === 'between' && normalizedType === 'time') {
      return (
        <div className="flex gap-1 items-center">
          <Input
            type="time"
            value={betweenStart}
            onChange={(e) => onChange(`${e.target.value},${betweenEnd}`)}
            className="h-8 text-xs flex-1"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="time"
            value={betweenEnd}
            onChange={(e) => onChange(`${betweenStart},${e.target.value}`)}
            className="h-8 text-xs flex-1"
          />
        </div>
      );
    }
    
    // Handle between operator for number fields
    if (operator === 'between' && ['number', 'currency', 'slider', 'range', 'rating', 'star-rating', 'starrating'].includes(normalizedType)) {
      return (
        <div className="flex gap-1 items-center">
          <Input
            type="number"
            value={betweenStart}
            onChange={(e) => onChange(`${e.target.value},${betweenEnd}`)}
            placeholder="Min"
            className="h-8 text-xs flex-1"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="number"
            value={betweenEnd}
            onChange={(e) => onChange(`${betweenStart},${e.target.value}`)}
            placeholder="Max"
            className="h-8 text-xs flex-1"
          />
        </div>
      );
    }
    
    // Date field - date picker
    if (normalizedType === 'date') {
      return (
        <Input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 text-xs"
        />
      );
    }

    // Time field - time picker
    if (normalizedType === 'time') {
      return (
        <Input
          type="time"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 text-xs"
        />
      );
    }

    // DateTime field - datetime picker
    if (normalizedType === 'datetime' || normalizedType === 'date-time' || normalizedType === 'datetime-local') {
      return (
        <Input
          type="datetime-local"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 text-xs"
        />
      );
    }

    // Phone number field with country code selector
    if (normalizedType === 'phone' || normalizedType === 'phonenumber' || normalizedType === 'phone-number' || normalizedType === 'tel') {
      return (
        <div className="flex gap-1">
          <Select 
            value={phoneCountryCode} 
            onValueChange={(code) => onChange(phoneNumber ? `${code} ${phoneNumber}` : code)}
          >
            <SelectTrigger className="h-8 text-xs w-[80px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PHONE_COUNTRY_CODES.map((c, idx) => (
                <SelectItem key={`${c.code}-${c.country}-${idx}`} value={c.code}>
                  {c.code} {c.country}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="tel"
            value={phoneNumber}
            onChange={(e) => onChange(`${phoneCountryCode} ${e.target.value}`)}
            placeholder="Phone number"
            className="h-8 text-xs flex-1"
          />
        </div>
      );
    }

    // Toggle/Switch field - toggle switch
    if (normalizedType === 'toggle' || normalizedType === 'switch' || normalizedType === 'toggle-switch') {
      const isOn = value === 'true' || value === 'on' || value === 'yes' || value === '1';
      return (
        <div className="flex items-center gap-3 h-8 px-2 border rounded-md bg-muted/30">
          <Switch
            checked={isOn}
            onCheckedChange={(checked) => onChange(checked ? 'true' : 'false')}
          />
          <span className="text-xs font-medium">{isOn ? 'On' : 'Off'}</span>
        </div>
      );
    }

    // Slider/Range field - slider
    if (sliderConfig && (normalizedType === 'slider' || normalizedType === 'range')) {
      const numValue = Number(value) || sliderConfig.min;
      return (
        <div className="flex items-center gap-2 h-8">
          <Slider
            value={[numValue]}
            onValueChange={([v]) => onChange(String(v))}
            min={sliderConfig.min}
            max={sliderConfig.max}
            step={sliderConfig.step}
            className="flex-1"
          />
          <span className="text-xs text-muted-foreground w-8 text-right">{numValue}</span>
        </div>
      );
    }

    // Rating field - star rating
    if (ratingConfig && (normalizedType === 'rating' || normalizedType === 'star-rating' || normalizedType === 'starrating')) {
      const numValue = Number(value) || 0;
      return (
        <div className="flex items-center gap-1 h-8">
          {Array.from({ length: ratingConfig.max }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onChange(String(i + 1))}
              className="focus:outline-none"
            >
              <Star
                className={cn( "h-4 w-4 transition-colors",
                  i < numValue ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground"
                )}
              />
            </button>
          ))}
          <span className="text-xs ml-1 text-muted-foreground">{numValue}/{ratingConfig.max}</span>
        </div>
      );
    }

    // Checkbox field - checkboxes (when has options, allow single selection for condition)
    if (normalizedType === 'checkbox') {
      if (hasValueOptions) {
        return (
          <Select value={value} onValueChange={onChange}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="Select option" />
            </SelectTrigger>
            <SelectContent>
              {valueOptions!.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      }
      // Checkbox without options - true/false toggle
      return (
        <div className="flex items-center gap-3 h-8 px-2 border rounded-md bg-muted/30">
          <Checkbox
            checked={value === 'true' || value === 'checked'}
            onCheckedChange={(checked) => onChange(checked ? 'true' : 'false')}
          />
          <span className="text-xs">{value === 'true' || value === 'checked' ? 'Checked' : 'Unchecked'}</span>
        </div>
      );
    }

    // Country field - country dropdown
    if (normalizedType === 'country') {
      return (
        <Select value={value} onValueChange={onChange} disabled={countriesLoading}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder={countriesLoading ? "Loading..." : "Select country"} />
          </SelectTrigger>
          <SelectContent className="max-h-60">
            {countries.map((country) => (
              <SelectItem key={country.code} value={country.code}>
                <div className="flex items-center gap-2">
                  {country.flag && <img src={country.flag} alt="" className="h-3 w-4 object-cover" />}
                  {country.name}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }

    // Submission access field - show configured users/groups from organization with multi-select
    if (normalizedType === 'submission-access' || normalizedType === 'submissionaccess') {
      // Show loading state
      if (usersLoading || groupsLoading) {
        return (
          <div className="h-8 flex items-center text-xs text-muted-foreground">
            Loading users and groups...
          </div>
        );
      }

      const allOptions = [...submissionAccessOptions.users, ...submissionAccessOptions.groups];
      
      // Parse current selected values
      const selectedAccessValues: string[] = (() => {
        if (!value) return [];
        try {
          const parsed = typeof value === 'string' ? JSON.parse(value) : value;
          return Array.isArray(parsed) ? parsed : [value];
        } catch {
          return value ? [value] : [];
        }
      })();
      
      const toggleAccessOption = (optValue: string) => {
        const newValues = selectedAccessValues.includes(optValue)
          ? selectedAccessValues.filter((v: string) => v !== optValue)
          : [...selectedAccessValues, optValue];
        onChange(JSON.stringify(newValues));
      };
      
      if (allOptions.length > 0) {
        return (
          <div className="space-y-2 max-h-40 overflow-y-auto border rounded-md p-2 bg-background">
            {submissionAccessOptions.users.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-medium text-muted-foreground">Users</div>
                {submissionAccessOptions.users.map((opt) => (
                  <div key={opt.value} className="flex items-center gap-2">
                    <Checkbox
                      id={`access-user-${opt.value}`}
                      checked={selectedAccessValues.includes(opt.value)}
                      onCheckedChange={() => toggleAccessOption(opt.value)}
                    />
                    <label htmlFor={`access-user-${opt.value}`} className="text-xs cursor-pointer">
                      {opt.label}
                    </label>
                  </div>
                ))}
              </div>
            )}
            {submissionAccessOptions.groups.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-medium text-muted-foreground border-t pt-2 mt-2">Groups</div>
                {submissionAccessOptions.groups.map((opt) => (
                  <div key={opt.value} className="flex items-center gap-2">
                    <Checkbox
                      id={`access-group-${opt.value}`}
                      checked={selectedAccessValues.includes(opt.value)}
                      onCheckedChange={() => toggleAccessOption(opt.value)}
                    />
                    <label htmlFor={`access-group-${opt.value}`} className="text-xs cursor-pointer">
                      {opt.label}
                    </label>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      }
      
      // Fallback if no users/groups available
      return (
        <Input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Enter email or group"
          className="h-8 text-xs"
        />
      );
    }

    // Tags field - multiple tag input like form preview
    if (normalizedType === 'tags' || normalizedType === 'tag') {
      const addTag = () => {
        const trimmed = tagInput.trim();
        if (trimmed && !tags.includes(trimmed)) {
          const newTags = [...tags, trimmed];
          onChange(JSON.stringify(newTags));
          setTagInput('');
        }
      };
      
      const removeTag = (index: number) => {
        const newTags = tags.filter((_: string, i: number) => i !== index);
        onChange(JSON.stringify(newTags));
      };
      
      const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault();
          addTag();
        } else if (e.key === 'Backspace' && tagInput === '' && tags.length > 0) {
          removeTag(tags.length - 1);
        }
      };
      
      return (
        <div className="space-y-1">
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tags.map((tag: string, index: number) => (
                <Badge key={index} variant="secondary" className="px-1.5 py-0.5 text-xs">
                  {tag}
                  <button type="button" onClick={() => removeTag(index)} className="ml-1 hover:text-destructive">
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          <Input
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={addTag}
            placeholder="Type and press Enter"
            className="h-8 text-xs"
          />
        </div>
      );
    }

    // Yes/No field
    if (normalizedType === 'yes-no' || normalizedType === 'yesno') {
      return (
        <div className="flex gap-2 h-8">
          <Button
            type="button"
            variant={value === 'yes' ? 'default' : 'outline'}
            size="sm"
            className="h-8 text-xs flex-1"
            onClick={() => onChange('yes')}
          >
            Yes
          </Button>
          <Button
            type="button"
            variant={value === 'no' ? 'default' : 'outline'}
            size="sm"
            className="h-8 text-xs flex-1"
            onClick={() => onChange('no')}
          >
            No
          </Button>
        </div>
      );
    }

    // Multi-select field - allow multiple selections
    if ((normalizedType === 'multi-select' || normalizedType === 'multiselect') && hasValueOptions) {
      const toggleOption = (optValue: string) => {
        const newValues = selectedMultiValues.includes(optValue)
          ? selectedMultiValues.filter((v: string) => v !== optValue)
          : [...selectedMultiValues, optValue];
        onChange(JSON.stringify(newValues));
      };
      
      return (
        <div className="space-y-1 max-h-32 overflow-y-auto border rounded-md p-2 bg-background">
          {valueOptions!.map((opt) => (
            <div key={opt.value} className="flex items-center gap-2">
              <Checkbox
                id={`multi-${opt.value}`}
                checked={selectedMultiValues.includes(opt.value)}
                onCheckedChange={() => toggleOption(opt.value)}
              />
              <label htmlFor={`multi-${opt.value}`} className="text-xs cursor-pointer">
                {opt.label}
              </label>
            </div>
          ))}
        </div>
      );
    }

    // Currency field with currency selector
    if (normalizedType === 'currency') {
      return (
        <div className="flex gap-1">
          <Select 
            value={currencyCode} 
            onValueChange={(code) => onChange(JSON.stringify({ currency: code, amount: parseFloat(currencyAmount) || 0 }))}
          >
            <SelectTrigger className="h-8 text-xs w-[90px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c.code} value={c.code}>
                  {c.symbol} {c.code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="number"
            value={currencyAmount}
            onChange={(e) => onChange(JSON.stringify({ currency: currencyCode, amount: parseFloat(e.target.value) || 0 }))}
            placeholder="Amount"
            className="h-8 text-xs flex-1"
          />
        </div>
      );
    }

    // Fields with options (select, radio, dropdown)
    if (hasValueOptions) {
      const matchedOption = valueOptions!.find((opt) =>
        String(opt.value) === String(value)
        || String(opt.label).toLowerCase() === String(value || '').toLowerCase(),
      );
      const selectValue = matchedOption?.value || value;
      return (
        <Select
          value={selectValue}
          onValueChange={onChange}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="Select value" />
          </SelectTrigger>
          <SelectContent>
            {valueOptions!.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }

    // Default text input
    return (
      <Input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Enter value"
        className="h-8 text-xs"
      />
    );
  };

  return (
    <div>
      <Label className="text-xs text-muted-foreground mb-1 block">Value</Label>
      {renderInput()}
    </div>
  );
});
FieldValueInput.displayName = 'FieldValueInput';

interface FieldLevelConditionBuilderProps {
  condition?: FieldLevelCondition;
  forms: any[];
  triggerFormId?: string;
  triggerFormName?: string;
  onChange: (condition: FieldLevelCondition) => void;
}

const FieldLevelConditionBuilder = React.memo(({ condition, forms, triggerFormId, triggerFormName, onChange }: FieldLevelConditionBuilderProps) => {
  // Source: 'current' (existing behavior) or 'linkedRecords' (cross-ref traversal)
  const [source, setSource] = useState<'current' | 'linkedRecords'>(condition?.source || 'current');

  // Prefer trigger form when AI left a non-matching / empty formId
  const conditionFormExists = !!(condition?.formId && forms.some((f: any) => f.id === condition.formId));
  const initialForm = (conditionFormExists ? condition?.formId : undefined) || triggerFormId || condition?.formId || '';
  const [selectedForm, setSelectedForm] = useState(initialForm);
  const [overrideForm, setOverrideForm] = useState<boolean>(
    !!(conditionFormExists && triggerFormId && condition?.formId !== triggerFormId)
  );

  // Keep selectedForm synced with trigger form when not overriding
  React.useEffect(() => {
    if (!overrideForm && triggerFormId && selectedForm !== triggerFormId) {
      setSelectedForm(triggerFormId);
    }
  }, [triggerFormId, overrideForm]);

  const conditionFieldLabel = (condition as any)?.fieldLabel as string | undefined;
  // Keep AI-requested label/id so bind still works even if an early onChange drops fieldLabel
  const aiDraftRef = React.useRef({
    fieldId: condition?.fieldId || '',
    fieldLabel: conditionFieldLabel || '',
    fieldType: condition?.fieldType || '',
    operator: condition?.operator || '',
    value: condition?.value,
  });
  if (condition?.fieldId || conditionFieldLabel) {
    aiDraftRef.current = {
      fieldId: condition?.fieldId || aiDraftRef.current.fieldId,
      fieldLabel: conditionFieldLabel || aiDraftRef.current.fieldLabel,
      fieldType: condition?.fieldType || aiDraftRef.current.fieldType,
      operator: condition?.operator || aiDraftRef.current.operator,
      value: condition?.value !== undefined ? condition.value : aiDraftRef.current.value,
    };
  }

  // Only seed Select with a real UUID — label-like AI ids show blank until bind
  const seedLooksLikeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(condition?.fieldId || ''),
  );
  const [selectedField, setSelectedField] = useState(seedLooksLikeId ? (condition?.fieldId || '') : '');
  const initialBound = bindConditionToFormFields(
    {
      formId: condition?.formId,
      fieldId: condition?.fieldId,
      fieldLabel: conditionFieldLabel,
      fieldType: condition?.fieldType,
      operator: condition?.operator,
      value: condition?.value,
    },
    [],
    initialForm,
  );
  const [operator, setOperator] = useState<ComparisonOperator>(
    coerceOperatorForFieldType(condition?.fieldType, initialBound.operator),
  );
  const initialReference = condition?.value && typeof condition.value === 'object'
    && !Array.isArray(condition.value) && condition.value.__formFieldRef
    ? condition.value as { __formFieldRef: string; fieldLabel?: string }
    : undefined;
  const [value, setValue] = useState(
    condition?.valueTo !== undefined && condition?.valueTo !== null && filterIsRange(condition.operator)
      ? `${condition.value ?? ''},${condition.valueTo}`
      : condition?.typed || condition?.valueType === 'field'
      ? (Array.isArray(condition.value) || (condition.value && typeof condition.value === 'object')
        ? JSON.stringify(condition.value) : String(condition.value ?? ''))
      : String(initialBound.value ?? ''),
  );
  const [typed, setTyped] = useState(Boolean(
    condition?.typed || condition?.valueType === 'field' || initialReference
    || (condition?.operator && isNewConditionOperator(condition.operator)),
  ));
  const [valueType, setValueType] = useState<'static' | 'field'>(
    condition?.valueType === 'field' || initialReference ? 'field' : 'static',
  );
  const [compareField, setCompareField] = useState<ConditionComparisonField | undefined>(
    condition?.compareField || (initialReference ? {
      fieldId: initialReference.__formFieldRef,
      source: 'current',
      label: initialReference.fieldLabel,
    } : undefined),
  );
  const [compareFieldTo, setCompareFieldTo] = useState<ConditionComparisonField | undefined>(condition?.compareFieldTo);
  const [timezone, setTimezone] = useState<string | undefined>(condition?.timezone);
  const savedOperatorRef = React.useRef<ComparisonOperator | undefined>(condition?.operator);
  const savedFieldRef = React.useRef<string | undefined>(condition?.fieldId);
  const fieldBindDoneRef = React.useRef(false);

  // Linked-records state
  const [crossRefFieldId, setCrossRefFieldId] = useState(condition?.crossRefFieldId || '');
  const [linkedFormId, setLinkedFormId] = useState(condition?.linkedFormId || '');
  const [linkedFormName, setLinkedFormName] = useState(condition?.linkedFormName || '');
  const [quantifier, setQuantifier] = useState<'ALL' | 'ANY' | 'NONE' | 'COUNT_GTE'>(condition?.quantifier || 'ANY');
  const [quantifierCount, setQuantifierCount] = useState<number>(condition?.quantifierCount ?? 1);

  // Cross-ref fields live on the SOURCE form (selectedForm = trigger form usually).
  const { fields: crossRefFields, loading: crossRefLoading } = useCrossReferenceFields(
    source === 'linkedRecords' ? selectedForm : undefined
  );
  // Fields available for the predicate: linked form when in linkedRecords mode, else current form.
  const targetFieldsFormId = source === 'linkedRecords' ? linkedFormId : selectedForm;
  const { fields, loading } = useFormFields(targetFieldsFormId, true);
  const currentComparisonFormId = triggerFormId || selectedForm;
  const { fields: currentComparisonFields } = useFormFields(currentComparisonFormId, true);
  const linkedSourceFormId = source === 'linkedRecords' && selectedForm !== currentComparisonFormId ? selectedForm : undefined;
  const { fields: linkedSourceFields } = useFormFields(linkedSourceFormId, true);

  // Use ref to store latest onChange to avoid infinite loops
  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Bind AI fieldId/label + option value to live form_fields once metadata loads
  React.useEffect(() => {
    if (loading || fields.length === 0) return;
    if (fieldBindDoneRef.current && fields.some((f) => f.id === selectedField)) return;

    const draft = aiDraftRef.current;
    const bound = bindConditionToFormFields(
      {
        formId: selectedForm || condition?.formId,
        // Prefer original AI condition values so we can resolve label → UUID
        fieldId: draft.fieldId || condition?.fieldId || selectedField,
        fieldLabel: draft.fieldLabel || conditionFieldLabel || condition?.fieldId,
        fieldType: draft.fieldType || condition?.fieldType,
        operator: (draft.operator as ComparisonOperator) || condition?.operator || operator,
        value: draft.value ?? condition?.value ?? value,
      },
      fields.map((f: any) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        options: f.options,
      })),
      selectedForm || triggerFormId,
    );

    if (!bound.matched && selectedField && fields.some((f) => f.id === selectedField)) {
      fieldBindDoneRef.current = true;
      return;
    }

    if (bound.matched) {
      fieldBindDoneRef.current = true;
      if (bound.fieldId !== selectedField) setSelectedField(bound.fieldId);
      if (bound.operator !== operator) setOperator(bound.operator);
      if (!typed && String(bound.value) !== String(value)) setValue(bound.value);
      if (bound.formId && bound.formId !== selectedForm && !overrideForm) {
        setSelectedForm(bound.formId);
      }
    }
  }, [loading, fields, selectedForm, triggerFormId, condition?.fieldId, condition?.operator, condition?.value, conditionFieldLabel]);

  React.useEffect(() => {
    // Avoid wiping AI draft values before fields finish loading / before bind
    if (loading) return;
    if (fields.length > 0 && selectedField && !fields.some((f) => f.id === selectedField)) {
      return;
    }
    // Still waiting for AI bind when we have a draft label but no selected field yet
    if (
      fields.length > 0
      && !selectedField
      && (aiDraftRef.current.fieldLabel || aiDraftRef.current.fieldId)
      && !fieldBindDoneRef.current
    ) {
      return;
    }
    const timeoutId = setTimeout(() => {
      const selectedFieldData = fields.find(f => f.id === selectedField);
      const preservedLabel = selectedFieldData?.label
        || conditionFieldLabel
        || aiDraftRef.current.fieldLabel
        || undefined;
      const updatedCondition: FieldLevelCondition = {
        id: condition?.id || `field-level-${Date.now()}`,
        formId: selectedForm,
        fieldId: selectedField,
        fieldType: selectedFieldData?.type || condition?.fieldType || aiDraftRef.current.fieldType || 'text',
        operator: coerceOperatorForFieldType(
          selectedFieldData?.type || condition?.fieldType,
          normalizeConditionOperator(operator),
        ),
        value: valueType === 'field' ? '' : value,
        ...(typed ? { typed: true } : {}),
        ...(valueType === 'field' ? {
          valueType: 'field' as const,
          compareField,
          ...(filterIsRange(operator) ? { compareFieldTo } : {}),
        } : {}),
        ...(timezone ? { timezone } : {}),
        source,
        crossRefFieldId: source === 'linkedRecords' ? crossRefFieldId : undefined,
        crossRefFieldLabel: source === 'linkedRecords'
          ? (crossRefFields.find(c => c.id === crossRefFieldId)?.label)
          : undefined,
        linkedFormId: source === 'linkedRecords' ? linkedFormId : undefined,
        linkedFormName: source === 'linkedRecords' ? linkedFormName : undefined,
        quantifier: source === 'linkedRecords' ? quantifier : undefined,
        quantifierCount: source === 'linkedRecords' && quantifier === 'COUNT_GTE' ? quantifierCount : undefined,
        ...(preservedLabel ? { fieldLabel: preservedLabel } as any : {}),
      };
      onChangeRef.current(updatedCondition);
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [typed, valueType, compareField, compareFieldTo, timezone, selectedForm, selectedField, operator, value, fields, loading, condition?.id, source, crossRefFieldId, linkedFormId, linkedFormName, quantifier, quantifierCount, crossRefFields, conditionFieldLabel]);

  const selectedFieldData = useMemo(() => {
    return fields.find(f => f.id === selectedField);
  }, [fields, selectedField]);

  // Get operators based on selected field type
  const availableOperators = useMemo(() => {
    const type = selectedFieldData?.type || condition?.fieldType || 'text';
    const preserve = !savedFieldRef.current || savedFieldRef.current === selectedField
      || savedFieldRef.current === selectedFieldData?.label;
    return preserve
      ? getOperatorsForSavedCondition(type, savedOperatorRef.current)
      : getOperatorsForFieldType(type);
  }, [selectedFieldData?.type, selectedFieldData?.label, selectedField, condition?.fieldType]);
  
  // Reset operator if it's not valid for the new field type
  React.useEffect(() => {
    if (selectedFieldData) {
      const validOperators = availableOperators;
      if (typed || valueType === 'field') {
        if (!validOperators.some(op => op.value === operator) && validOperators.length > 0) {
          setOperator(validOperators[0].value);
        }
        return;
      }
      // Fix AI leftovers like Equals + "today" / ">" on dates once the real field type is known
      const dateNorm = normalizeRelativeDateCondition(selectedFieldData.type, operator, value);
      if (dateNorm.operator !== operator || String(dateNorm.value ?? '') !== String(value ?? '')) {
        setOperator(dateNorm.operator);
        setValue(String(dateNorm.value ?? ''));
        return;
      }
      const coerced = coerceOperatorForFieldType(selectedFieldData.type, operator);
      if (coerced !== operator && validOperators.some(op => op.value === coerced)) {
        setOperator(coerced);
        return;
      }
      const isOperatorValid = validOperators.some(op => op.value === operator);
      if (!isOperatorValid && validOperators.length > 0) {
        setOperator(validOperators[0].value);
      }
    }
  }, [selectedFieldData?.type]);

  // Generate value options based on field type
  const valueOptions = useMemo((): Array<{ value: string; label: string }> | null => {
    if (!selectedFieldData) {
      return null;
    }
    
    const fieldType = (selectedFieldData.type || '').toLowerCase();
    const fieldOptions = selectedFieldData.options || [];
    
    // Field types with predefined options from the field config
    const optionFieldTypes = ['select', 'multi-select', 'multiselect', 'radio', 'dropdown', 'checkbox', 'toggle', 'toggle-switch'];
    if (optionFieldTypes.includes(fieldType) && fieldOptions.length > 0) {
      return fieldOptions.map((opt: any) => ({
        value: String(opt.value || opt.id || opt.label || opt),
        label: String(opt.label || opt.value || opt.id || opt)
      }));
    }
    
    // Toggle/Switch field - boolean options
    if (fieldType === 'toggle' || fieldType === 'switch' || fieldType === 'toggle-switch') {
      return [
        { value: 'true', label: 'On / Yes / True' },
        { value: 'false', label: 'Off / No / False' }
      ];
    }
    
    // Slider field - generate range options
    if (fieldType === 'slider' || fieldType === 'range') {
      const fieldConfig = selectedFieldData as any;
      const min = Number(fieldConfig.validation?.min ?? fieldConfig.custom_config?.min ?? 0);
      const max = Number(fieldConfig.validation?.max ?? fieldConfig.custom_config?.max ?? 100);
      const step = Number(fieldConfig.validation?.step ?? fieldConfig.custom_config?.step ?? 10);
      const options: Array<{ value: string; label: string }> = [];
      for (let i = min; i <= max; i += step) {
        options.push({ value: String(i), label: String(i) });
      }
      return options;
    }
    
    // Rating field - generate 1-5 or custom range
    if (fieldType === 'rating' || fieldType === 'star-rating' || fieldType === 'starrating') {
      const fieldConfig = selectedFieldData as any;
      const maxRating = Number(fieldConfig.custom_config?.maxRating ?? fieldConfig.validation?.max ?? 5);
      const options: Array<{ value: string; label: string }> = [];
      for (let i = 1; i <= maxRating; i++) {
        options.push({ value: String(i), label: `${i} Star${i > 1 ? 's' : ''}` });
      }
      return options;
    }
    
    // Ranking field - generate position options
    if (fieldType === 'ranking') {
      const itemCount = fieldOptions.length || 5;
      const options: Array<{ value: string; label: string }> = [];
      for (let i = 1; i <= itemCount; i++) {
        options.push({ value: String(i), label: `Position ${i}` });
      }
      return options;
    }
    
    // Yes/No field
    if (fieldType === 'yes-no' || fieldType === 'yesno') {
      return [
        { value: 'yes', label: 'Yes' },
        { value: 'no', label: 'No' }
      ];
    }
    
    return null;
  }, [selectedFieldData]);

  const markTyped = (type = selectedFieldData?.type || condition?.fieldType || 'text') => {
    setTyped(true);
    const category = filterCategory(type);
    if (category === 'date' || category === 'datetime') {
      setTimezone(previous => previous || localFilterTimezone());
    }
  };

  const comparisonGroups = useMemo((): ComparisonFieldGroup[] => {
    const name = (id?: string) => forms.find(f => f.id === id)?.name || '';
    const currentName = triggerFormName || name(currentComparisonFormId);
    const groups: ComparisonFieldGroup[] = [{
      key: 'current',
      label: `Current record${currentName ? ` (${currentName})` : ''}`,
      source: 'current',
      fields: currentComparisonFields,
    }];
    if (source === 'linkedRecords' || (targetFieldsFormId && targetFieldsFormId !== currentComparisonFormId)) {
      const targetName = source === 'linkedRecords' ? linkedFormName || name(linkedFormId) : name(targetFieldsFormId);
      groups.push({
        key: 'target',
        label: `${source === 'linkedRecords' ? 'Linked record' : 'Evaluated record'}${targetName ? ` (${targetName})` : ''}`,
        source: 'target',
        fields,
      });
    }
    if (linkedSourceFormId) {
      groups.push({
        key: `form:${linkedSourceFormId}`,
        label: `Source record (${name(linkedSourceFormId) || 'source form'})`,
        source: 'form',
        formId: linkedSourceFormId,
        fields: linkedSourceFields,
      });
    }
    return groups;
  }, [forms, triggerFormName, currentComparisonFormId, currentComparisonFields, source,
    targetFieldsFormId, linkedFormName, linkedFormId, fields, linkedSourceFormId, linkedSourceFields]);

  const resetComparison = () => {
    setCompareField(undefined);
    setCompareFieldTo(undefined);
  };

  return (
    <div className="space-y-2">
      {/* Evaluation source toggle */}
      <div className="flex items-center gap-1 p-1 bg-muted/40 rounded border border-border/50">
        <button
          type="button"
          onClick={() => { if (source !== 'current') resetComparison(); setSource('current'); }}
          className={cn(
            'flex-1 h-6 text-[10px] font-medium rounded transition-colors',
            source === 'current' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          Current Record
        </button>
        <button
          type="button"
          onClick={() => { if (source !== 'linkedRecords') resetComparison(); setSource('linkedRecords'); }}
          className={cn(
            'flex-1 h-6 text-[10px] font-medium rounded transition-colors',
            source === 'linkedRecords' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          Linked Records (Cross-Ref)
        </button>
      </div>

      {source === 'linkedRecords' && (
        <>
          <div>
            <Label className="text-xs text-muted-foreground mb-1 block">Cross-Reference Field (on source form)</Label>
            <Select
              value={crossRefFieldId}
              onValueChange={(v) => {
                setCrossRefFieldId(v);
                const f = crossRefFields.find(cf => cf.id === v);
                setLinkedFormId(f?.targetFormId || '');
                setLinkedFormName(f?.targetFormName || '');
                setSelectedField('');
                setValue('');
                resetComparison();
              }}
              disabled={!selectedForm || crossRefLoading}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder={crossRefLoading ? 'Loading…' : (crossRefFields.length === 0 ? 'No cross-reference fields' : 'Select cross-ref field')} />
              </SelectTrigger>
              <SelectContent>
                {crossRefFields.map(cf => (
                  <SelectItem key={cf.id} value={cf.id}>
                    {cf.label}{cf.targetFormName ? ` → ${cf.targetFormName}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-xs text-muted-foreground mb-1 block">Quantifier</Label>
            <div className="flex gap-1">
              <Select value={quantifier} onValueChange={(v) => setQuantifier(v as any)}>
                <SelectTrigger className="h-8 text-xs flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ANY">ANY linked record matches</SelectItem>
                  <SelectItem value="ALL">ALL linked records match</SelectItem>
                  <SelectItem value="NONE">NONE match</SelectItem>
                  <SelectItem value="COUNT_GTE">COUNT of matches ≥ N</SelectItem>
                </SelectContent>
              </Select>
              {quantifier === 'COUNT_GTE' && (
                <Input
                  type="number"
                  min={1}
                  value={quantifierCount}
                  onChange={(e) => setQuantifierCount(Math.max(1, Number(e.target.value) || 1))}
                  className="h-8 w-20 text-xs"
                />
              )}
            </div>
          </div>
        </>
      )}

      <div>
        <div className="flex items-center justify-between mb-1">
          <Label className="text-xs text-muted-foreground">
            {source === 'linkedRecords' ? 'Source Form (holds cross-ref)' : 'Form'}
          </Label>
          {triggerFormId && (
            <button
              type="button"
              onClick={() => {
                const next = !overrideForm;
                setOverrideForm(next);
                if (!next) {
                  // Reverting to trigger form
                  setSelectedForm(triggerFormId);
                  setSelectedField('');
                  setValue('');
                  resetComparison();
                }
              }}
              className="text-[10px] text-primary hover:underline"
            >
              {overrideForm ? 'Use trigger form' : 'Override'}
            </button>
          )}
        </div>
        {triggerFormId && !overrideForm ? (
          <div className="h-8 px-2 flex items-center justify-between rounded border border-dashed border-primary/30 bg-primary/5 text-xs">
            <div className="flex items-center gap-1 truncate">
              <Database className="h-3 w-3 text-module-query shrink-0" />
              <span className="font-medium truncate">
                {triggerFormName || forms.find(f => f.id === triggerFormId)?.name || 'Trigger form'}
              </span>
            </div>
            <Badge variant="secondary" className="h-4 text-[9px] px-1.5">inherited</Badge>
          </div>
        ) : !triggerFormId && !selectedForm ? (
          <div className="h-8 px-2 flex items-center gap-1 rounded border border-dashed border-amber-300 bg-amber-50 text-[11px] text-amber-700">
            <AlertCircle className="h-3 w-3" />
            Configure the Start node trigger form first.
          </div>
        ) : (
          <Select value={selectedForm} onValueChange={(v) => { setSelectedForm(v); setSelectedField(''); setValue(''); resetComparison(); }}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="Select form" />
            </SelectTrigger>
            <SelectContent>
              {forms.map((form) => (
                <SelectItem key={form.id} value={form.id}>
                  {form.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <div>
        <Label className="text-xs text-muted-foreground mb-1 block">
          {source === 'linkedRecords' ? `Field (on ${linkedFormName || 'linked form'})` : 'Field'}
        </Label>
        <Select
          value={fields.some((f) => f.id === selectedField) ? selectedField : undefined}
          onValueChange={(v) => {
            fieldBindDoneRef.current = true;
            savedOperatorRef.current = undefined;
            savedFieldRef.current = v;
            setSelectedField(v);
            setValue('');
            resetComparison();
            const nextType = fields.find(f => f.id === v)?.type || 'text';
            markTyped(nextType);
            const nextOperators = getOperatorsForFieldType(nextType);
            const nextOperator = nextOperators.some(op => op.value === operator)
              ? operator : nextOperators[0]?.value || '==';
            setOperator(nextOperator);
            if (!filterSupportsSource(toTypedFilterOperator(nextOperator))) setValueType('static');
          }}
          disabled={(source === 'linkedRecords' ? !linkedFormId : !selectedForm) || loading}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder={loading ? "Loading..." : "Select field"} />
          </SelectTrigger>
          <SelectContent>
            {fields.map((field) => (
              <SelectItem key={field.id} value={field.id}>
                {field.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div>
        <Label className="text-xs text-muted-foreground mb-1 block">Operator</Label>
        <Select
          value={availableOperators.some((op) => op.value === operator) ? operator : undefined}
          onValueChange={(v) => {
            const next = v as ComparisonOperator;
            setOperator(next);
            markTyped();
            if (isNoValueOperator(next)) {
              setValue('');
              setValueType('static');
              resetComparison();
            } else {
              const previous = toTypedFilterOperator(operator);
              const following = toTypedFilterOperator(next);
              const category = filterCategory(selectedFieldData?.type);
              if (
                filterIsRange(previous) !== filterIsRange(following)
                || filterIsRelativeAmount(previous) !== filterIsRelativeAmount(following)
                || previous.startsWith('count_') !== following.startsWith('count_')
                || ['user_in_group', 'user_not_in_group', 'group_contains_user'].includes(previous)
                || ['user_in_group', 'user_not_in_group', 'group_contains_user'].includes(following)
                || (['user', 'group', 'access', 'reference', 'multi'].includes(category) && !typed)
              ) {
                setValue('');
                if (['user_in_group', 'user_not_in_group', 'group_contains_user'].includes(previous)
                  || ['user_in_group', 'user_not_in_group', 'group_contains_user'].includes(following)) {
                  resetComparison();
                }
              }
              if (!filterSupportsSource(following)) {
                setValueType('static');
                resetComparison();
              }
            }
          }}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-60">
            {availableOperators.map((op) => (
              <SelectItem key={op.value} value={op.value}>
                {op.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <ConditionComparisonInput
        field={selectedFieldData}
        fieldType={selectedFieldData?.type || condition?.fieldType || ''}
        operator={operator}
        value={value}
        valueType={valueType}
        compareField={compareField}
        compareFieldTo={compareFieldTo}
        groups={comparisonGroups}
        onValueChange={(v) => { setValue(v); markTyped(); }}
        onValueTypeChange={(type) => {
          setValueType(type);
          markTyped();
          setValue('');
          resetComparison();
        }}
        onCompareFieldChange={setCompareField}
        onCompareFieldToChange={setCompareFieldTo}
        legacyInput={!typed && !['user', 'group', 'access', 'reference'].includes(filterCategory(selectedFieldData?.type))
          ? (
            <FieldValueInput
              fieldType={selectedFieldData?.type || ''}
              value={value}
              onChange={(v) => { setValue(v); markTyped(); }}
              valueOptions={valueOptions}
              selectedFieldData={selectedFieldData}
              operator={operator}
            />
          ) : undefined}
      />

      {selectedForm && selectedField && (
        <div className="text-xs bg-muted/50 p-2 rounded flex items-center gap-1">
          <CheckCircle className="h-3 w-3 text-green-600" />
          <span>
            <strong>{selectedFieldData?.label || 'Field'}</strong>
            {' '}{availableOperators.find(op => op.value === operator)?.label || operator}{' '}
            {!isNoValueOperator(operator) && (
              valueType === 'field'
                ? <strong>
                    {comparisonFieldLabel(compareField, comparisonGroups)}
                    {filterIsRange(operator) ? ` and ${comparisonFieldLabel(compareFieldTo, comparisonGroups)}` : ''}
                  </strong>
                : <strong>"{value}"</strong>
            )}
          </span>
        </div>
      )}
    </div>
  );
});

FormLevelConditionBuilder.displayName = 'FormLevelConditionBuilder';
FieldLevelConditionBuilder.displayName = 'FieldLevelConditionBuilder';
