import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Filter, Plus, X } from 'lucide-react';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';

interface FilterCondition {
  id: string;
  field: string;
  operator: string;
  value: string;
  logic?: string;
}

interface FormField {
  id: string;
  label: string;
  field_type: string;
}

interface OptimizedFilterControlsProps {
  activeFilters: FilterCondition[];
  setActiveFilters: (filters: FilterCondition[]) => void;
  formFields: FormField[];
  displayColumns: string[];
  filterLogic?: string;
  onFilterLogicChange?: (logic: string) => void;
}

export function OptimizedFilterControls({
  activeFilters,
  setActiveFilters,
  formFields,
  displayColumns,
  filterLogic = '',
  onFilterLogicChange
}: OptimizedFilterControlsProps) {
  const [filterOpen, setFilterOpen] = useState(false);

  const availableFields = formFields.filter(field => displayColumns.includes(field.id));

  const addFilter = () => {
    const newFilter: FilterCondition = {
      id: Date.now().toString(),
      field: '',
      operator: '==',
      value: '',
      logic: 'AND'
    };
    setActiveFilters([...activeFilters, newFilter]);
  };

  const updateFilter = (id: string, updates: Partial<FilterCondition>) => {
    setActiveFilters(activeFilters.map(f => f.id === id ? { ...f, ...updates } : f));
  };

  const removeFilter = (id: string) => {
    setActiveFilters(activeFilters.filter(f => f.id !== id));
  };

  const getOperators = (fieldType: string) => {
    const baseOperators = [
      { value: '==', label: 'Equals' },
      { value: '!=', label: 'Not Equal' }
    ];

    if (fieldType === 'text' || fieldType === 'textarea' || fieldType === 'email') {
      return [
        ...baseOperators,
        { value: 'contains', label: 'Contains' },
        { value: 'startsWith', label: 'Starts With' },
        { value: 'endsWith', label: 'Ends With' }
      ];
    }

    if (fieldType === 'number' || fieldType === 'currency') {
      return [
        ...baseOperators,
        { value: '>', label: 'Greater Than' },
        { value: '<', label: 'Less Than' }
      ];
    }

    return [
      ...baseOperators,
      { value: 'contains', label: 'Contains' }
    ];
  };

  const logicStatus = useMemo(() => {
    const expression = filterLogic.trim();
    if (!expression) return { valid: true, error: '' };
    const result = ExpressionEvaluator.validate(expression);
    if (!result.valid) return result;
    const invalid = ExpressionEvaluator.extractConditionIds(expression).filter((id) => {
      const num = parseInt(id, 10);
      return Number.isNaN(num) || num < 1 || num > activeFilters.length;
    });
    if (invalid.length > 0) {
      return { valid: false, error: `Use condition numbers 1-${activeFilters.length}` };
    }
    return { valid: true, error: '' };
  }, [filterLogic, activeFilters.length]);

  return (
    <Popover open={filterOpen} onOpenChange={setFilterOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="border-teal-200 bg-white">
          <Filter className="h-4 w-4 mr-2 text-teal-700" />
          Filters {activeFilters.length > 0 && `(${activeFilters.length})`}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="z-[90] w-[28rem] max-h-[22rem] overflow-y-auto" align="end" side="top" sideOffset={8} avoidCollisions={false}>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-medium">Filters</h4>
              <p className="text-xs text-muted-foreground">Combine conditions with a logic expression.</p>
            </div>
            <Button size="sm" onClick={addFilter}>
              <Plus className="h-4 w-4 mr-1" />
              Add
            </Button>
          </div>

          {activeFilters.length === 0 ? (
            <p className="text-sm text-gray-500">No filters applied</p>
          ) : (
            <div className="space-y-3">
              {activeFilters.map((filter, index) => {
                const field = availableFields.find(f => f.id === filter.field);
                return (
                  <div key={filter.id} className="space-y-2 rounded-lg border border-teal-100 bg-teal-50/40 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-teal-800">Condition {index + 1}</span>
                      {index > 0 && !filterLogic.trim() && (
                        <Select
                          value={filter.logic || 'AND'}
                          onValueChange={(value) => updateFilter(filter.id, { logic: value })}
                        >
                          <SelectTrigger className="h-8 w-20">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="AND">AND</SelectItem>
                            <SelectItem value="OR">OR</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    </div>

                    <div className="flex items-center space-x-2">
                      <Select
                        value={filter.field}
                        onValueChange={(value) => updateFilter(filter.id, { field: value })}
                      >
                        <SelectTrigger className="flex-1">
                          <SelectValue placeholder="Field" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableFields.map((fieldOption) => (
                            <SelectItem key={fieldOption.id} value={fieldOption.id}>
                              {fieldOption.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Select
                        value={filter.operator}
                        onValueChange={(value) => updateFilter(filter.id, { operator: value })}
                      >
                        <SelectTrigger className="w-32">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {getOperators(field?.field_type || 'text').map((op) => (
                            <SelectItem key={op.value} value={op.value}>
                              {op.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Input
                        placeholder="Value"
                        value={filter.value}
                        onChange={(e) => updateFilter(filter.id, { value: e.target.value })}
                        className="flex-1"
                      />

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => removeFilter(filter.id)}
                        className="h-10 w-10 p-0"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeFilters.length > 1 && onFilterLogicChange && (
            <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50 p-3">
              <label className="text-xs font-medium text-violet-800">Logic expression</label>
              <Input
                value={filterLogic}
                onChange={(e) => onFilterLogicChange(e.target.value.toUpperCase())}
                placeholder={activeFilters.length === 2 ? '1 AND 2' : '(1 AND 2) OR 3'}
                className="font-mono text-sm"
              />
              <p className={`text-xs ${logicStatus.valid ? 'text-muted-foreground' : 'text-red-600'}`}>
                {logicStatus.valid
                  ? 'Leave blank to use AND/OR between conditions. Example: (1 OR 2) AND 3'
                  : logicStatus.error}
              </p>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
