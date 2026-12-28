import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Filter, Plus, X, Trash2, Save, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SaveFilterDialog } from '@/components/reports/SaveFilterDialog';
import { useSavedFilters } from '@/hooks/useSavedFilters';
import { useToast } from '@/hooks/use-toast';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';
import { isRecordFilterComplete, isTypedRecordFilter, type RecordFilterOptions } from '@/lib/record-filters';
import {
  changeRecordFilterField, RecordFilterOperatorSelect, RecordFilterValueEditor, recordFilterFieldType,
} from '@/components/filters/RecordFilterEditor';

export interface FilterCondition extends RecordFilterOptions {
  id: string;
  field: string;
  operator: string;
  value: string;
  logic?: 'AND' | 'OR';
}

export interface FilterGroup {
  id: string;
  name: string;
  conditions: FilterCondition[];
  logic: 'AND' | 'OR';
  logicExpression?: string; // New field for custom logical expressions
}

interface ComplexFilterProps {
  filters: FilterGroup[];
  onFiltersChange: (filters: FilterGroup[]) => void;
  availableFields: Array<{ id: string; label: string; type: string; options?: unknown; custom_config?: unknown }>;
  className?: string;
  formId?: string;
  onApplyFilters?: () => void;
  onClearFilters?: () => void;
  compact?: boolean;
}

const OPERATORS = [
  { value: 'equals', label: 'Equals', types: ['text', 'number', 'select'] },
  { value: 'not_equals', label: 'Not Equals', types: ['text', 'number', 'select'] },
  { value: 'contains', label: 'Contains', types: ['text'] },
  { value: 'not_contains', label: 'Does Not Contain', types: ['text'] },
  { value: 'starts_with', label: 'Starts With', types: ['text'] },
  { value: 'ends_with', label: 'Ends With', types: ['text'] },
  { value: 'greater_than', label: 'Greater Than', types: ['number', 'date'] },
  { value: 'less_than', label: 'Less Than', types: ['number', 'date'] },
  { value: 'greater_equal', label: 'Greater or Equal', types: ['number', 'date'] },
  { value: 'less_equal', label: 'Less or Equal', types: ['number', 'date'] },
  { value: 'is_empty', label: 'Is Empty', types: ['text', 'number'] },
  { value: 'is_not_empty', label: 'Is Not Empty', types: ['text', 'number'] },
];

export function ComplexFilter({ filters, onFiltersChange, availableFields, className, formId, onApplyFilters, onClearFilters, compact }: ComplexFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [expressionErrors, setExpressionErrors] = useState<Record<string, string>>({});
  const { saveFilter } = useSavedFilters(formId || '');
  const { toast } = useToast();

  const addFilterGroup = () => {
    const newGroup: FilterGroup = {
      id: `group_${Date.now()}`,
      name: `Filter Group ${filters.length + 1}`,
      conditions: [{
        id: `condition_${Date.now()}`,
        field: '',
        operator: 'equals',
        value: '',
        logic: 'AND'
      }],
      logic: 'AND'
    };
    onFiltersChange([...filters, newGroup]);
  };

  const removeFilterGroup = (groupId: string) => {
    onFiltersChange(filters.filter(group => group.id !== groupId));
  };

  const updateFilterGroup = (groupId: string, updates: Partial<FilterGroup>) => {
    onFiltersChange(filters.map(group => 
      group.id === groupId ? { ...group, ...updates } : group
    ));

    // Validate expression if it was updated
    if (updates.logicExpression !== undefined) {
      validateExpression(groupId, updates.logicExpression);
    }
  };

  const validateExpression = (groupId: string, expression: string) => {
    if (!expression.trim()) {
      setExpressionErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[groupId];
        return newErrors;
      });
      return;
    }

    const validation = ExpressionEvaluator.validate(expression);
    
    setExpressionErrors(prev => ({
      ...prev,
      [groupId]: validation.valid ? '' : (validation.error || 'Invalid expression')
    }));
  };

  const addCondition = (groupId: string) => {
    const newCondition: FilterCondition = {
      id: `condition_${Date.now()}`,
      field: '',
      operator: 'equals',
      value: '',
      logic: 'AND'
    };
    
    updateFilterGroup(groupId, {
      conditions: [...(filters.find(g => g.id === groupId)?.conditions || []), newCondition]
    });
  };

  const removeCondition = (groupId: string, conditionId: string) => {
    const group = filters.find(g => g.id === groupId);
    if (!group) return;
    
    updateFilterGroup(groupId, {
      conditions: group.conditions.filter(c => c.id !== conditionId)
    });
  };

  const updateCondition = (groupId: string, conditionId: string, updates: Partial<FilterCondition>) => {
    const group = filters.find(g => g.id === groupId);
    if (!group) return;
    
    updateFilterGroup(groupId, {
      conditions: group.conditions.map(condition =>
        condition.id === conditionId ? { ...condition, ...updates } : condition
      )
    });
  };

  const getOperatorsForField = (fieldId: string) => {
    const field = availableFields.find(f => f.id === fieldId);
    const fieldType = field?.type || 'text';
    
    return OPERATORS.filter(op => op.types.includes(fieldType));
  };

  const getActiveFilterCount = () => {
    return filters.reduce((count, group) => {
      return count + group.conditions.filter(c => isTypedRecordFilter(c) ? isRecordFilterComplete(c) : c.field && c.value).length;
    }, 0);
  };

  
  const getTotalConditions = () => {
    return filters.reduce((total, group) => total + group.conditions.length, 0);
  };

  const canSaveFilter = filters.length > 0 && getTotalConditions() > 0;

  const handleSaveFilter = async (name: string) => {
    try {
      const result = await saveFilter(name, filters);
      if (result) {
        // Force reload of saved filters by updating the component
        window.dispatchEvent(new CustomEvent('savedFiltersUpdated'));
        toast({
          title: "Filter Saved",
          description: `Filter "${name}" has been saved successfully.`,
        });
      }
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to save filter. Please try again.",
        variant: "destructive",
      });
    }
  };

  const clearAllFilters = () => {
    onFiltersChange([]);
    if (onClearFilters) {
      onClearFilters();
    }
  };

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <Button variant={compact ? "ghost" : "outline"} size="sm" className={cn(compact ? "h-7 px-2 gap-1" : "gap-2")}>
            <Filter className={cn(compact ? "h-3.5 w-3.5" : "h-4 w-4")} />
            Filters
            {getActiveFilterCount() > 0 && (
              <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-xs">
                {getActiveFilterCount()}
              </Badge>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[800px] max-w-[calc(100vw-2rem)] p-0" align="start" side="bottom">
          <Card className="border-0 shadow-none">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Advanced Filters</CardTitle>
                <div className="flex items-center gap-2">
                  {filters.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={clearAllFilters}
                      className=""
                    >
                      Clear All
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsOpen(false)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 max-h-[500px] overflow-y-auto">
              {filters.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Filter className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p>No filters applied</p>
                  <p className="text-sm">Add a filter group to get started</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {filters.map((group, groupIndex) => (
                    <div key={group.id} className="border rounded-lg p-4 bg-muted/30">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Label className="font-medium">{group.name}</Label>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeFilterGroup(group.id)}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4 text-module-compliance" />
                        </Button>
                      </div>

                      <div className="space-y-3">
                        {group.conditions.map((condition, conditionIndex) => (
                          <div key={condition.id} className="flex flex-wrap items-start gap-2">
                            <Select
                              value={condition.field}
                              onValueChange={(value) =>
                                updateCondition(group.id, condition.id, changeRecordFilterField(value, availableFields))
                              }
                            >
                              <SelectTrigger className="w-[180px]">
                                <SelectValue placeholder="Select field" />
                              </SelectTrigger>
                              <SelectContent>
                                {availableFields.map((field) => (
                                  <SelectItem key={field.id} value={field.id}>
                                    {field.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            <RecordFilterOperatorSelect
                              filter={condition}
                              fieldType={recordFilterFieldType(availableFields.find(f => f.id === condition.field), condition.field)}
                              onChange={updates => updateCondition(group.id, condition.id, updates)}
                              className="w-[190px]"
                              disabled={!condition.field}
                            />

                            <RecordFilterValueEditor
                              filter={condition}
                              fields={availableFields}
                              onChange={updates => updateCondition(group.id, condition.id, updates)}
                              legacyInput={
                                <Input
                                  value={condition.value}
                                  onChange={(e) =>
                                    updateCondition(group.id, condition.id, { value: e.target.value })
                                  }
                                  placeholder="Value"
                                  className="flex-1"
                                />
                              }
                            />

                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => removeCondition(group.id, condition.id)}
                              className="text-destructive hover:text-destructive"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => addCondition(group.id)}
                          className="gap-2"
                        >
                          <Plus className="h-4 w-4 text-module-forms" />
                          Add Condition
                        </Button>
                      </div>

                      {/* Logical Expression Input */}
                      {group.conditions.length > 1 && (
                        <div className="mt-4 space-y-2">
                          <div className="flex items-center gap-2">
                            <Label className="text-sm font-medium">Logical Expression</Label>
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-4 w-4 text-muted-foreground cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent className="max-w-xs">
                                  <p className="text-xs">
                                    Use condition numbers with AND, OR, NOT operators and parentheses.
                                    <br />
                                    Examples: "1 AND 2", "1 OR (2 AND 3)", "NOT 1 AND 2"
                                    <br />
                                    Condition numbers: {group.conditions.map((_, i) => i + 1).join(', ')}
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </div>
                          <Input
                            value={group.logicExpression || ''}
                            onChange={(e) => updateFilterGroup(group.id, { logicExpression: e.target.value })}
                            placeholder={`e.g., 1 AND (2 OR 3) - Conditions: ${group.conditions.length}`}
                            className={cn( "font-mono text-sm",
                              expressionErrors[group.id] && "border-destructive"
                            )}
                          />
                          {expressionErrors[group.id] && (
                            <p className="text-xs text-destructive">{expressionErrors[group.id]}</p>
                          )}
                          {!expressionErrors[group.id] && group.logicExpression && (
                            <p className="text-xs text-muted-foreground">
                              ✓ Expression is valid
                            </p>
                          )}
                        </div>
                      )}

                      {groupIndex < filters.length - 1 && (
                        <div className="flex items-center justify-center mt-4 mb-2">
                          <Badge variant="secondary" className="px-3 py-1">
                            OR
                          </Badge>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={addFilterGroup}
                  className="gap-2"
                  disabled={filters.length > 0}
                >
                  <Plus className="h-4 w-4 text-module-forms" />
                  Add Filter Group
                </Button>
                
                <div className="flex gap-2">
                  {formId && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setShowSaveDialog(true)}
                            disabled={!canSaveFilter}
                            className={canSaveFilter ? "" : "opacity-50"}
                          >
                            <Save className="h-4 w-4 mr-2 text-module-workflows" />
                            Save Filter
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {!canSaveFilter ? "Add at least one filter condition to enable saving" : "Save current filter configuration"}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                  <Button
                    size="sm"
                    onClick={() => {
                      if (onApplyFilters) {
                        onApplyFilters();
                      }
                      setIsOpen(false);
                    }}
                  >
                    Apply Filters
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </PopoverContent>
      </Popover>
      
      
      {formId && (
        <SaveFilterDialog
          isOpen={showSaveDialog}
          onOpenChange={setShowSaveDialog}
          onSave={handleSaveFilter}
          filters={filters}
        />
      )}
    </div>
  );
}