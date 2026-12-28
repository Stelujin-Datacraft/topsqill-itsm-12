import React from 'react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { X, Plus } from 'lucide-react';
import { useCurrentFormFields } from '@/hooks/useCurrentFormFields';
import { FormConditionOperator, FormConditionValue } from '@/components/rules/FormConditionEditor';
import { isTypedCondition, typedConditionPatch } from '@/lib/form-conditions';

interface ConditionalSectionFieldConfigProps {
  config: any;
  onUpdate: (updates: any) => void;
  errors?: Record<string, string>;
}

export function ConditionalSectionFieldConfig({ config, onUpdate, errors }: ConditionalSectionFieldConfigProps) {
  const customConfig = config.customConfig || {};
  const conditions = customConfig.conditions || [];
  const { formFieldOptions, currentForm } = useCurrentFormFields();

  const handleConfigChange = (key: string, value: any) => {
    onUpdate({
      customConfig: {
        ...customConfig,
        [key]: value
      }
    });
  };

  const addCondition = () => {
    const newCondition = {
      id: Date.now().toString(),
      field: '',
      operator: '==',
      value: ''
    };
    handleConfigChange('conditions', [...conditions, newCondition]);
  };

  const updateCondition = (index: number, key: string, value: any) => {
    const updatedConditions = [...conditions];
    updatedConditions[index] = { ...updatedConditions[index], [key]: value };
    handleConfigChange('conditions', updatedConditions);
  };

  const removeCondition = (index: number) => {
    const updatedConditions = conditions.filter((_: any, i: number) => i !== index);
    handleConfigChange('conditions', updatedConditions);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <h3 className="text-lg font-medium">Conditional Section Configuration</h3>
        
        <div className="space-y-2">
          <Label htmlFor="triggerRule">Trigger Logic</Label>
          <Select
            value={customConfig.logic || 'AND'}
            onValueChange={(value) => handleConfigChange('logic', value)}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select logic" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="AND">All conditions must be true (AND)</SelectItem>
              <SelectItem value="OR">Any condition must be true (OR)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Label className="text-base font-medium">Conditions</Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addCondition}
            >
              <Plus className="h-4 w-4 mr-1 text-module-forms" />
              Add Condition
            </Button>
          </div>

          {conditions.map((condition: any, index: number) => {
            const fields = (currentForm?.fields || []).filter(f => f.id !== config.id);
            const selectedField = fields.find(f => f.id === condition.field);
            const patchCondition = (patch: Record<string, any>) => {
              const updatedConditions = [...conditions];
              updatedConditions[index] = { ...updatedConditions[index], ...patch };
              handleConfigChange('conditions', updatedConditions);
            };
            return (
            <div key={condition.id} className="flex flex-wrap items-start gap-2 p-3 border rounded-lg bg-gray-50 dark:bg-gray-900">
              <Select
                value={condition.field}
                onValueChange={(value) => patchCondition({
                  field: value,
                  ...typedConditionPatch(fields.find(f => f.id === value)?.type),
                })}
              >
                <SelectTrigger className="flex-1 min-w-[140px]">
                  <SelectValue placeholder="Select field" />
                </SelectTrigger>
                <SelectContent>
                  {formFieldOptions.map((field) => (
                    <SelectItem key={field.value} value={field.value}>
                      {field.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormConditionOperator
                condition={condition}
                field={selectedField}
                onChange={patchCondition}
                legacyOperators={[
                  { value: '==', label: 'Equals' },
                  { value: '!=', label: 'Not equals' },
                  { value: '>', label: 'Greater than' },
                  { value: '<', label: 'Less than' },
                  { value: '>=', label: 'Greater or equal' },
                  { value: '<=', label: 'Less or equal' },
                  { value: 'contains', label: 'Contains' },
                  { value: 'isEmpty', label: 'Is empty' },
                  { value: 'isNotEmpty', label: 'Is not empty' },
                ]}
              />
              {isTypedCondition(condition) ? (
                <FormConditionValue
                  key={`${condition.field}:${condition.operator}`}
                  condition={condition}
                  field={selectedField}
                  sourceFields={fields}
                  onChange={patchCondition}
                  className="flex-1 min-w-[160px]"
                />
              ) : (
                <Input
                  placeholder="Value"
                  value={condition.value}
                  onChange={(e) => updateCondition(index, 'value', e.target.value)}
                  className="flex-1"
                />
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => removeCondition(index)}
                className="text-red-600 hover:text-red-700"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            );
          })}

          {conditions.length === 0 && (
            <div className="text-center py-6 text-gray-500 bg-gray-50 rounded-lg border-2 border-dashed">
              <p>No conditions configured. Click "Add Condition" to get started.</p>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="trueValue">Value when conditions are TRUE</Label>
          <Input
            id="trueValue"
            value={customConfig.trueValue || ''}
            onChange={(e) => handleConfigChange('trueValue', e.target.value)}
            placeholder="Value to display when conditions match"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="falseValue">Value when conditions are FALSE</Label>
          <Input
            id="falseValue"
            value={customConfig.falseValue || ''}
            onChange={(e) => handleConfigChange('falseValue', e.target.value)}
            placeholder="Value to display when conditions don't match"
          />
        </div>
      </div>
    </div>
  );
}