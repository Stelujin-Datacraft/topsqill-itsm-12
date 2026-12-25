import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
  onOpenChange?: (open: boolean) => void;
}

export function OptimizedFilterControls({
  activeFilters,
  setActiveFilters,
  formFields,
  displayColumns,
  filterLogic = '',
  onFilterLogicChange,
  onOpenChange
}: OptimizedFilterControlsProps) {
  const [filterOpen, setFilterOpen] = useState(false);

  const availableFields = formFields.filter(field => displayColumns.includes(field.id));
  const appliedFilters = activeFilters.filter(filter => filter.field && filter.value);

  const addFilter = () => {
    const newFilter: FilterCondition = {
      id: `${Date.now()}-${activeFilters.length}`,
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

  const toggleFilters = () => {
    const next = !filterOpen;
    if (next && activeFilters.length === 0) {
      setActiveFilters([{
        id: `${Date.now()}`,
        field: '',
        operator: '==',
        value: '',
        logic: 'AND'
      }]);
    }
    setFilterOpen(next);
    onOpenChange?.(next);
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

  const fieldLabel = (fieldId: string) => formFields.find(field => field.id === fieldId)?.label || 'Field';
  const operatorLabel = (fieldId: string, operator: string) => {
    const field = formFields.find(item => item.id === fieldId);
    return getOperators(field?.field_type || 'text').find(item => item.value === operator)?.label || operator;
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={toggleFilters}>
          <Filter className="h-4 w-4 mr-2 text-primary" />
          Filters {appliedFilters.length > 0 && `(${appliedFilters.length})`}
        </Button>
        {!filterOpen && appliedFilters.map((filter, index) => (
          <span key={filter.id} className="rounded-md border border-primary/20 bg-primary/5 px-2 py-1 text-xs text-foreground">
            {index > 0 ? `${filter.logic || 'AND'} ` : ''}{fieldLabel(filter.field)} {operatorLabel(filter.field, filter.operator)} {filter.value}
          </span>
        ))}
      </div>
      {filterOpen && (
        <div className="w-full basis-full min-w-[min(40rem,calc(100vw-4rem))] rounded-lg border border-primary/20 bg-primary/[0.04] p-3">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h4 className="font-medium text-primary">Filters</h4>
              <p className="text-xs text-muted-foreground">Choose a field, operator, and value. Matching records update as you type.</p>
            </div>
            <Button type="button" size="sm" onClick={addFilter}>
              <Plus className="h-4 w-4 mr-1" />
              Add
            </Button>
          </div>

          <div className="max-h-[min(22rem,45vh)] space-y-2 overflow-y-auto pr-1">
            {activeFilters.map((filter, index) => {
              const field = availableFields.find(f => f.id === filter.field);
              return (
                <div key={filter.id} className="flex flex-nowrap items-center gap-2 rounded-lg border border-primary/15 bg-primary/5 p-2">
                  <div className="flex w-24 shrink-0 items-center gap-1">
                    <span className="text-xs font-medium text-primary">{index + 1}</span>
                    {index > 0 && !filterLogic.trim() && (
                      <Select
                        value={filter.logic || 'AND'}
                        onValueChange={(value) => updateFilter(filter.id, { logic: value })}
                      >
                        <SelectTrigger className="h-8 w-[4.25rem] px-2 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[110]">
                          <SelectItem value="AND">AND</SelectItem>
                          <SelectItem value="OR">OR</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  <div className="min-w-[12rem] flex-1">
                  <Select
                    value={filter.field || undefined}
                    onValueChange={(value) => updateFilter(filter.id, { field: value })}
                  >
                    <SelectTrigger className="h-9 w-full min-w-[12rem]">
                      <SelectValue placeholder="Field" />
                    </SelectTrigger>
                    <SelectContent className="z-[110] max-h-72">
                      {availableFields.map((fieldOption) => (
                        <SelectItem key={fieldOption.id} value={fieldOption.id}>
                          {fieldOption.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  </div>

                  <Select
                    value={filter.operator}
                    onValueChange={(value) => updateFilter(filter.id, { operator: value })}
                  >
                    <SelectTrigger className="h-9 w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="z-[110]">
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
                    className="h-9 min-w-[8rem] flex-1"
                  />

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => removeFilter(filter.id)}
                    className="h-9 w-9 shrink-0 p-0"
                    aria-label={`Remove condition ${index + 1}`}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}
          </div>

          {activeFilters.length > 1 && onFilterLogicChange && (
            <div className="mt-3 space-y-2 rounded-lg border border-violet-200 bg-violet-50 p-3">
              <label className="text-xs font-medium text-violet-800">Logic expression</label>
              <Input
                value={filterLogic}
                onChange={(e) => onFilterLogicChange(e.target.value.toUpperCase())}
                placeholder={activeFilters.length === 2 ? '1 AND 2' : '(1 AND 2) OR 3'}
                className="h-9 font-mono text-sm"
              />
              <p className={`text-xs ${logicStatus.valid ? 'text-muted-foreground' : 'text-red-600'}`}>
                {logicStatus.valid
                  ? 'Leave blank to use AND/OR between conditions. Example: (1 OR 2) AND 3'
                  : logicStatus.error}
              </p>
            </div>
          )}
        </div>
      )}
    </>
  );
}
