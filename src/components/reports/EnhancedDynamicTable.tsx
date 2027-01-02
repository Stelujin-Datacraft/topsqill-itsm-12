import { useFreshCalculations } from '@/hooks/useFreshCalculations';
import { RecalculateButton } from './RecalculateButton';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Search, ArrowUpDown, ArrowUp, ArrowDown, Eye, Database, X, Filter, Plus, ChevronDown, ChevronUp } from 'lucide-react';
import { backend as supabase } from '@/services/api';
import { useReports } from '@/hooks/useReports';
import { useTableData } from '@/hooks/useTableData';
import { FormDataCell } from './FormDataCell';
import { OpenLink } from '@/components/shared/OpenLink';
import { evaluateFilterCondition, rowPassesSearch, extractComparableValue, valueContainsSearchWithConfig, extractNumericValue } from '@/utils/filterUtils';
import { sortTableRows } from './utils/tableSort';
import { evaluateRecordFilter, isTypedRecordFilter, type RecordFilterOptions } from '@/lib/record-filters';
import { useRecordFilterIdentity } from '@/lib/record-filter-identity';
import {
  changeRecordFilterField, RecordFilterOperatorSelect, recordFilterFieldType,
  recordFilterOperatorLabel, recordFilterSummary, RecordFilterValueEditor,
} from '@/components/filters/RecordFilterEditor';

interface EnhancedTableConfig {
  title: string;
  formId: string;
  selectedColumns: string[];
  showMetadata?: boolean;
  enableFiltering?: boolean;
  enableSorting?: boolean;
  enableSearch?: boolean;
  joinConfig?: any;
  refreshInterval?: number;
  drilldownConfig?: {
    enabled: boolean;
    fields?: string[];
    drilldownLevels?: string[];
  };
}

interface EnhancedDynamicTableProps {
  config: EnhancedTableConfig;
  onEdit?: () => void;
  hideTitle?: boolean;
  onDrilldown?: (level: string, value: string) => void;
  drilldownState?: { path: string[], values: string[] };
}

interface DrilldownFilter {
  fieldId: string;
  value: string;
  label: string;
}

interface ActiveFilter extends RecordFilterOptions {
  field: string;
  operator: string;
  value: string;
  logicalOperator: 'AND' | 'OR'; // Logical operator with next filter
}

export function EnhancedDynamicTable({ config, onEdit, hideTitle }: EnhancedDynamicTableProps) {
  const [formFields, setFormFields] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortConfig, setSortConfig] = useState<{ field: string; direction: 'asc' | 'desc' } | null>(null);
  const [drilldownFilters, setDrilldownFilters] = useState<DrilldownFilter[]>([]);
  const [currentDrilldownLevel, setCurrentDrilldownLevel] = useState(0); // Track current level
  const [activeFilters, setActiveFilters] = useState<ActiveFilter[]>([]);
  const [appliedFilters, setAppliedFilters] = useState<ActiveFilter[]>([]); // Client-side filters
  const [showFilterPanel, setShowFilterPanel] = useState(false);

  const { forms } = useReports();

  // Convert drilldown filters for useTableData hook
  const drilldownFiltersForQuery = useMemo(() => {
    return drilldownFilters.map(filter => ({
      field: filter.fieldId,
      operator: 'equals', // Use 'equals' to match evaluateFilterCondition
      value: filter.value
    }));
  }, [drilldownFilters]);

  // Convert joinConfig to the format expected by useTableData
  const joinConfigForQuery = useMemo(() => {
    if (!config.joinConfig?.enabled || !config.joinConfig?.secondaryFormId) return undefined;
    
    console.log('Join config:', config.joinConfig);
    
    return {
      enabled: true,
      joins: [{
        id: 'join-1',
        secondaryFormId: config.joinConfig.secondaryFormId,
        joinType: config.joinConfig.joinType || 'inner',
        primaryFieldId: config.joinConfig.primaryFieldId,
        secondaryFieldId: config.joinConfig.secondaryFieldId,
        alias: config.joinConfig.alias
      }]
    };
  }, [config.joinConfig]);

  // Only use configured filters for server-side query (not user active filters)
  const filterGroups = useMemo(() => {
    const configuredFilters = (config as any).filters as { field: string; operator: string; value: any }[] | undefined;
    const filterLogicExpression = (config as any).filterLogicExpression as string | undefined;
    const useManualFilterLogic = (config as any).useManualFilterLogic as boolean | undefined;
    
    if (!configuredFilters || configuredFilters.length === 0) {
      return [] as { conditions: { field: string; operator: string; value: any }[]; logic?: 'AND' | 'OR'; logicExpression?: string }[];
    }
    
    // Data table builder saves grouped filters.
    const grouped = configuredFilters as unknown as Array<{
      conditions?: Array<{ field: string; operator: string; value: any }>;
      logic?: 'AND' | 'OR';
      logicExpression?: string;
    }>;
    if (grouped.some(group => Array.isArray(group?.conditions) && group.conditions.some(isTypedRecordFilter))) {
      return grouped
        .filter(group => Array.isArray(group?.conditions))
        .map(group => ({
          conditions: group.conditions!.filter(c => c.field && c.field.trim() !== ''),
          logic: group.logic,
          logicExpression: group.logicExpression,
        }));
    }

    // Filter out any filters with empty field
    const validFilters = configuredFilters.filter(f => f.field && f.field.trim() !== '');
    
    if (validFilters.length === 0) {
      return [] as { conditions: { field: string; operator: string; value: any }[]; logic?: 'AND' | 'OR'; logicExpression?: string }[];
    }
    
    // Determine logic to use
    let logic: 'AND' | 'OR' | undefined = undefined;
    let logicExpression: string | undefined = undefined;
    
    if (useManualFilterLogic && filterLogicExpression) {
      // Use the manual logic expression
      logicExpression = filterLogicExpression;
    } else if (filterLogicExpression) {
      // Parse simple expressions like "1 OR 2" or "1 AND 2"
      if (filterLogicExpression.toUpperCase().includes(' OR ')) {
        logic = 'OR';
      } else {
        logic = 'AND';
      }
    }
    
    return [
      {
        conditions: validFilters.map(f => ({
          ...f,
          field: f.field,
          operator: f.operator,
          value: f.value
        })),
        logic,
        logicExpression
      }
    ];
  }, [config]);

  const { data, applyChanges, loading, refetch } = useTableData(
    config.formId,
    filterGroups,
    50,
    drilldownFiltersForQuery,
    joinConfigForQuery
  );

  useEffect(() => {
    const seconds = Number(config.refreshInterval) || 0;
    if (seconds <= 0) return;
    const timer = window.setInterval(() => { void refetch(); }, seconds * 1000);
    return () => window.clearInterval(timer);
  }, [config.refreshInterval, refetch]);

  const fresh = useFreshCalculations(config.formId, data, applyChanges);

  // Client-side filter evaluation
  const filterIdentityVersion = useRecordFilterIdentity();
  const evaluateFilter = useCallback((row: any, filter: ActiveFilter): boolean => {
    if (isTypedRecordFilter(filter)) {
      const typedField = formFields.find(f => f.id === filter.field);
      return evaluateRecordFilter(row, filter, {
        fieldType: typedField ? recordFilterFieldType(typedField) : undefined,
      });
    }
    const value = getFieldValue(row, filter.field);
    const filterValue = filter.value;
    
    // Get field type for proper handling
    const field = formFields.find(f => f.id === filter.field);
    const fieldType = (field as any)?.field_type || field?.type || '';

    return evaluateFilterCondition(value, filter.operator, filterValue, fieldType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formFields, filterIdentityVersion]);

  // Evaluate all filters with logical operators
  const evaluateFilters = useCallback((row: any, filters: ActiveFilter[]): boolean => {
    if (filters.length === 0) return true;
    
    let result = evaluateFilter(row, filters[0]);
    
    for (let i = 1; i < filters.length; i++) {
      const prevFilter = filters[i - 1];
      const currentResult = evaluateFilter(row, filters[i]);
      
      if (prevFilter.logicalOperator === 'OR') {
        result = result || currentResult;
      } else {
        result = result && currentResult;
      }
    }
    
    return result;
  }, [evaluateFilter]);

  const loadFormFields = useCallback(async () => {
    if (!config.formId) return;

    try {
      // Load primary form fields
      const { data: fields, error } = await supabase
        .from('form_fields')
        .select('*')
        .eq('form_id', config.formId)
        .neq('field_type', 'signature-pad')
        .order('field_order', { ascending: true });

      if (error) throw error;
      
      let allFields = fields || [];

      // Load fields from joined form when join is enabled
      if (config.joinConfig?.enabled && config.joinConfig.secondaryFormId) {
        const { data: secondaryFields, error: secondaryError } = await supabase
          .from('form_fields')
          .select('*')
          .eq('form_id', config.joinConfig.secondaryFormId)
          .neq('field_type', 'signature-pad')
          .order('field_order', { ascending: true });

        if (!secondaryError && secondaryFields) {
          const form = forms.find(f => f.id === config.joinConfig.secondaryFormId);
          const formLabel = config.joinConfig.alias || form?.name || 'Joined';

          const prefixedSecondaryFields = secondaryFields.map(field => ({
            ...field,
            id: `${config.joinConfig.secondaryFormId}.${field.id}`,
            label: `[${formLabel}] ${field.label}`,
            sourceFormId: config.joinConfig.secondaryFormId
          }));
          allFields = [...allFields, ...prefixedSecondaryFields];
        }
      }

      setFormFields(allFields);
    } catch (error) {
      // Error loading form fields
    }
  }, [config.formId, config.joinConfig, forms]);

  const getFieldValue = (row: any, fieldId: string) => {
    if (!fieldId) return 'N/A';
    
    // Direct lookup first
    if (row.submission_data?.[fieldId] !== undefined) {
      return row.submission_data[fieldId];
    }
    
    // For joined fields, try different prefix formats
    // Check if fieldId contains a form ID prefix (format: formId.fieldId)
    if (fieldId.includes('.')) {
      const [formIdPart, actualFieldId] = fieldId.split('.');
      // Try with formId prefix (used in useTableData)
      const prefixedKey = `${formIdPart}.${actualFieldId}`;
      if (row.submission_data?.[prefixedKey] !== undefined) {
        return row.submission_data[prefixedKey];
      }
    }
    
    return 'N/A';
  };

  // Add a new active filter
  const addActiveFilter = () => {
    if (formFields.length > 0) {
      setActiveFilters(prev => [...prev, {
        field: formFields[0].id,
        operator: 'equals',
        value: '',
        ...changeRecordFilterField(formFields[0].id, formFields),
        logicalOperator: 'AND' as const
      }]);
    }
  };

  // Update an active filter (without triggering data fetch)
  const updateActiveFilter = (index: number, updates: Partial<ActiveFilter>) => {
    setActiveFilters(prev => prev.map((filter, i) => 
      i === index ? { ...filter, ...updates } : filter
    ));
  };

  // Remove an active filter
  const removeActiveFilter = (index: number) => {
    setActiveFilters(prev => prev.filter((_, i) => i !== index));
  };

  // Clear all active filters
  const clearActiveFilters = () => {
    setActiveFilters([]);
    setAppliedFilters([]);
  };

  // Apply filters - triggers data fetch
  const applyFilters = () => {
    setAppliedFilters([...activeFilters]);
  };

  /** Toggle column sort — clicking the same column flips direction */
  const handleSortToggle = (fieldId: string) => {
    if (!config.enableSorting) return;
    setSortConfig((prev) => {
      if (prev?.field === fieldId) {
        return { field: fieldId, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { field: fieldId, direction: 'asc' };
    });
  };

  // Handle drilldown click on a cell - hierarchical drilldown
  const handleCellDrilldown = (fieldId: string, value: string, label: string) => {
    const drilldownLevels = getDrilldownLevels();
    const currentLevelFieldId = drilldownLevels[currentDrilldownLevel];
    
    // Only allow drilling down from the current level's field
    if (fieldId !== currentLevelFieldId) return;
    
    // Add filter for current level
    setDrilldownFilters(prev => [...prev, { fieldId, value, label }]);
    
    // Move to next drilldown level
    if (currentDrilldownLevel < drilldownLevels.length - 1) {
      setCurrentDrilldownLevel(prev => prev + 1);
    } else {
      // At final level - show all records (no more drilldown levels)
      setCurrentDrilldownLevel(drilldownLevels.length);
    }
  };

  // Go back one drilldown level
  const goBackOneLevel = () => {
    if (currentDrilldownLevel > 0) {
      setCurrentDrilldownLevel(prev => prev - 1);
      setDrilldownFilters(prev => prev.slice(0, -1));
    }
  };

  // Remove a specific drilldown filter and reset to that level
  const removeFilter = (index: number) => {
    setDrilldownFilters(prev => prev.slice(0, index));
    setCurrentDrilldownLevel(index);
  };

  // Reset all drilldown filters
  const resetAllFilters = () => {
    setDrilldownFilters([]);
    setCurrentDrilldownLevel(0);
  };

  // Get drilldown levels array
  const getDrilldownLevels = (): string[] => {
    return config.drilldownConfig?.drilldownLevels || config.drilldownConfig?.fields || [];
  };

  // Check if drilldown is enabled and we're in drilldown mode
  const isInDrilldownMode = () => {
    const drilldownLevels = getDrilldownLevels();
    return config.drilldownConfig?.enabled && drilldownLevels.length > 0;
  };

  // Check if we've drilled down to the final level (showing raw records)
  const isAtFinalLevel = () => {
    const drilldownLevels = getDrilldownLevels();
    return currentDrilldownLevel >= drilldownLevels.length;
  };

  // Get the current drilldown field to display
  const getCurrentDrilldownField = () => {
    const drilldownLevels = getDrilldownLevels();
    if (currentDrilldownLevel < drilldownLevels.length) {
      return drilldownLevels[currentDrilldownLevel];
    }
    return null;
  };

  // Check if a specific field is the current drilldown field (can be clicked)
  const isDrilldownEnabled = (fieldId: string) => {
    if (!isInDrilldownMode()) return false;
    const currentField = getCurrentDrilldownField();
    return currentField === fieldId;
  };

  // Get display fields based on drilldown state and selected columns
  const displayFields = useMemo(() => {
    const validFields = formFields.filter(field => field && field.id);
    
    // Always show selected columns (or all if none selected)
    // Drilldown field will be highlighted, not isolated
    if (config.selectedColumns?.length > 0) {
      // Preserve the order from selectedColumns by mapping through it
      return config.selectedColumns
        .map((colId: string) => validFields.find(field => field.id === colId))
        .filter((field): field is typeof validFields[0] => field !== undefined);
    }
    return validFields;
  }, [formFields, config.selectedColumns]);

  // Apply client-side filters, search and sorting
  const filteredData = useMemo(() => {
    let filtered = [...data];

    // Apply client-side active filters
    if (appliedFilters.length > 0) {
      filtered = filtered.filter(row => evaluateFilters(row, appliedFilters));
    }

    // Apply search filter
    if (searchTerm && config.enableSearch) {
      // Build field type map and field config map for proper search handling
      const fieldTypeMap: Record<string, string> = {};
      const fieldConfigMap: Record<string, any> = {};
      formFields.forEach(field => {
        fieldTypeMap[field.id] = (field as any)?.field_type || field?.type || '';
        // Include options and custom_config for proper label resolution
        fieldConfigMap[field.id] = {
          options: field.options,
          custom_config: (field as any)?.custom_config || (field as any)?.customConfig
        };
      });
      
      filtered = filtered.filter(row => {
        return rowPassesSearch(row, searchTerm, fieldTypeMap, fieldConfigMap);
      });
    }

    // Apply sorting (safe comparator — never throw during render)
    if (sortConfig) {
      filtered = sortTableRows(filtered, {
        field: sortConfig.field,
        direction: sortConfig.direction,
        formFields,
        getFieldValue,
      });
    }

    return filtered;
  }, [data, searchTerm, displayFields, config.enableSearch, sortConfig, appliedFilters, evaluateFilters, formFields]);

  // Aggregate data for drilldown mode - group by current field with counts
  // Now shows all columns with sample data from first matching row
  const aggregatedData = useMemo(() => {
    if (!isInDrilldownMode() || isAtFinalLevel()) {
      return null; // No aggregation needed
    }

    const currentFieldId = getCurrentDrilldownField();
    if (!currentFieldId) return null;

    // Group data by the current drilldown field value
    // Store the first row as sample data for other columns
    const grouped: Record<string, { value: string; count: number; sampleRow: any; allRows: any[] }> = {};
    
    filteredData.forEach(row => {
      const fieldValue = getFieldValue(row, currentFieldId);
      const valueStr = fieldValue === null || fieldValue === undefined ? '(Empty)' : String(fieldValue);
      
      if (!grouped[valueStr]) {
        grouped[valueStr] = { value: valueStr, count: 0, sampleRow: row, allRows: [] };
      }
      grouped[valueStr].count++;
      grouped[valueStr].allRows.push(row);
    });

    return Object.values(grouped).sort((a, b) => b.count - a.count);
  }, [filteredData, currentDrilldownLevel, config.drilldownConfig]);

  useEffect(() => {
    loadFormFields();
  }, [loadFormFields]);

  if (loading) {
    return hideTitle ? (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Loading table data…</div>
    ) : (
      <Card>
        <CardContent className="p-6">
          <div className="text-center">Loading table data...</div>
        </CardContent>
      </Card>
    );
  }

  const outerClass = hideTitle ? 'flex h-full min-h-0 w-full flex-col overflow-hidden border-0 bg-transparent shadow-none' : 'w-full';
  const headerClass = hideTitle ? 'shrink-0 space-y-0 border-b px-0 py-1' : 'pb-3';

  return (
    <Card className={outerClass}>
      <CardHeader className={headerClass}>
        <div className={`flex items-center gap-2 ${hideTitle ? 'justify-end' : 'justify-between'}`}>
          {!hideTitle && (
            <CardTitle className="flex items-center gap-2">
              <Database className="icon-lg text-module-query" />
              {config.title || 'Data Table'}
              {config.joinConfig?.enabled && (
                <Badge variant="secondary" className="text-xs">Joined</Badge>
              )}
            </CardTitle>
          )}
          <div className="flex items-center gap-2">
            <RecalculateButton formId={config.formId} fresh={fresh} onDone={refetch} />
            {onEdit && (
              <Button variant="outline" size="sm" onClick={onEdit}>
                <Eye className="icon-md mr-2 text-module-overview" />
                Configure
              </Button>
            )}
          </div>
        </div>

        {/* Active Drilldown Filters - Breadcrumb style */}
        {drilldownFilters.length > 0 && (
          <div className="flex items-center gap-2 pt-2 flex-wrap">
            <Filter className="icon-md text-muted-forms" />
            <span className="text-sm text-muted-foreground">Drilldown:</span>
            {drilldownFilters.map((filter, index) => (
              <Badge 
                key={`${filter.fieldId}-${index}`} 
                variant="default"
                className="flex items-center gap-1 cursor-pointer hover:bg-primary/80"
                onClick={(e) => {
                  e.stopPropagation();
                  removeFilter(index);
                }}
              >
                <span>{filter.label}: {filter.value}</span>
                <X className="icon-xs ml-1" />
              </Badge>
            ))}
            <Button
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="h-6 text-xs"
            >
              Reset
            </Button>
          </div>
        )}

        {/* Search Bar */}
        {config.enableSearch && (
          <div className="flex items-center gap-2 pt-2">
            <Search className="icon-md text-muted-foreground" />
            <Input
              placeholder="Search..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="max-w-sm h-8"
            />
          </div>
        )}

        {/* Filter Controls */}
        {config.enableFiltering && (
          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowFilterPanel(!showFilterPanel)}
                className="h-8 gap-1"
              >
                <Filter className="icon-md text-module-forms" />
                Filters
                {activeFilters.length > 0 && (
                  <Badge variant="secondary" className="ml-1 h-5 px-1.5">
                    {activeFilters.length}
                  </Badge>
                )}
                {showFilterPanel ? <ChevronUp className="icon-xs" /> : <ChevronDown className="icon-xs" />}
              </Button>
              
              {activeFilters.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearActiveFilters}
                  className="h-8 text-xs"
                >
                  Clear Filters
                </Button>
              )}
            </div>

            {/* Active Filter Badges */}
            {activeFilters.length > 0 && !showFilterPanel && (
              <div className="flex flex-wrap gap-1">
                {activeFilters.map((filter, index) => {
                  const field = formFields.find(f => f.id === filter.field);
                  return (
                    <Badge key={index} variant="secondary" className="gap-1">
                      <span className="text-xs">
                        {isTypedRecordFilter(filter)
                          ? `${field?.label || filter.field} ${recordFilterOperatorLabel(filter, recordFilterFieldType(field, filter.field))} ${recordFilterSummary(filter, formFields)}`
                          : <>{field?.label || filter.field} {filter.operator} "{filter.value}"</>}
                      </span>
                      <button
                        onClick={() => removeActiveFilter(index)}
                        className="hover:bg-muted rounded-full"
                      >
                        <X className="icon-xs" />
                      </button>
                    </Badge>
                  );
                })}
              </div>
            )}

            {/* Filter Panel */}
            {showFilterPanel && (
              <div className="border rounded-lg p-3 bg-muted/30 space-y-2">
                {activeFilters.map((filter, index) => (
                  <div key={index} className="space-y-1">
                    <div className="flex flex-wrap items-start gap-2">
                      <Select
                        value={filter.field}
                        onValueChange={(value) => updateActiveFilter(index, changeRecordFilterField(value, formFields))}
                      >
                        <SelectTrigger className="w-[160px] h-8 bg-background">
                          <SelectValue placeholder="Select field" />
                        </SelectTrigger>
                        <SelectContent className="bg-background z-50">
                          {formFields.map(f => (
                            <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <RecordFilterOperatorSelect
                        filter={filter}
                        fieldType={recordFilterFieldType(formFields.find(f => f.id === filter.field), filter.field)}
                        onChange={updates => updateActiveFilter(index, updates)}
                        className="w-[190px] bg-background"
                      />

                      <RecordFilterValueEditor
                        filter={filter}
                        fields={formFields}
                        onChange={updates => updateActiveFilter(index, updates)}
                        legacyInput={
                          <Input
                            value={filter.value}
                            onChange={(e) => updateActiveFilter(index, { value: e.target.value })}
                            placeholder="Value..."
                            className="flex-1 h-8"
                          />
                        }
                      />

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeActiveFilter(index)}
                        className="size-8 p-0"
                      >
                        <X className="icon-md" />
                      </Button>
                    </div>
                    
                    {/* Logical operator between filters */}
                    {index < activeFilters.length - 1 && (
                      <div className="flex items-center gap-2 pl-2">
                        <Select
                          value={filter.logicalOperator}
                          onValueChange={(value: 'AND' | 'OR') => updateActiveFilter(index, { logicalOperator: value })}
                        >
                          <SelectTrigger className="w-[80px] h-7 text-xs bg-background">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="bg-background z-50">
                            <SelectItem value="AND">AND</SelectItem>
                            <SelectItem value="OR">OR</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                ))}

                <div className="flex items-center gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={addActiveFilter}
                    className="h-8 gap-1"
                  >
                    <Plus className="icon-md text-module-forms" />
                    Add Filter
                  </Button>
                  
                  {activeFilters.length > 0 && (
                    <Button
                      variant="default"
                      size="sm"
                      onClick={applyFilters}
                      className="h-8"
                    >
                      Apply Filters
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent className="pt-0">
        <ScrollArea className="h-96">
          <Table>
            <TableHeader>
              <TableRow>
                {!aggregatedData && <TableHead className="whitespace-nowrap">Unique ID</TableHead>}
                {displayFields.map(field => {
                  const canDrilldown = isDrilldownEnabled(field.id);
                  const isDrilldownField = canDrilldown && aggregatedData;
                  const isSorted = sortConfig?.field === field.id;
                  
                  return (
                    <TableHead 
                      key={field.id} 
                      className={`whitespace-nowrap ${isDrilldownField ? 'bg-primary/10 border-b-2 border-primary' : ''} ${config.enableSorting && !aggregatedData ? 'cursor-pointer select-none hover:bg-muted/60' : ''}`}
                      onClick={() => {
                        if (config.enableSorting && !aggregatedData) {
                          handleSortToggle(field.id);
                        }
                      }}
                      title={config.enableSorting && !aggregatedData ? 'Click to sort' : undefined}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className={canDrilldown ? 'text-primary font-semibold' : ''}>
                          {field.label}
                        </span>
                        
                        {/* Sorting indicator */}
                        {config.enableSorting && !aggregatedData && (
                          <span className="inline-flex text-muted-foreground">
                            {isSorted ? (
                              sortConfig?.direction === 'asc' ? (
                                <ArrowUp className="h-3.5 w-3.5 text-primary" />
                              ) : (
                                <ArrowDown className="h-3.5 w-3.5 text-primary" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                            )}
                          </span>
                        )}
                        
                        {canDrilldown && aggregatedData && (
                          <Badge variant="default" className="text-xs ml-1 bg-primary text-primary-foreground">
                            🔽 Click to drill
                          </Badge>
                        )}
                      </div>
                    </TableHead>
                  );
                })}
                {/* Count column for aggregated view */}
                {aggregatedData && (
                  <TableHead className="text-right">Count</TableHead>
                )}
                {/* Metadata columns only in non-aggregated view */}
                {!aggregatedData && config.showMetadata && (
                  <>
                    <TableHead
                      className={config.enableSorting ? 'cursor-pointer select-none hover:bg-muted/60' : ''}
                      onClick={() => config.enableSorting && handleSortToggle('submitted_at')}
                      title={config.enableSorting ? 'Click to sort' : undefined}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Submitted</span>
                        {config.enableSorting && (
                          <span className="inline-flex text-muted-foreground">
                            {sortConfig?.field === 'submitted_at' ? (
                              sortConfig.direction === 'asc' ? (
                                <ArrowUp className="h-3.5 w-3.5 text-primary" />
                              ) : (
                                <ArrowDown className="h-3.5 w-3.5 text-primary" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                            )}
                          </span>
                        )}
                      </div>
                    </TableHead>
                    <TableHead>Status</TableHead>
                  </>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {/* Aggregated drilldown view */}
              {aggregatedData ? (
                aggregatedData.length === 0 ? (
                  <TableRow>
                    <TableCell 
                      colSpan={displayFields.length + 1} 
                      className="text-center py-8 text-muted-foreground"
                    >
                      No data available
                    </TableCell>
                  </TableRow>
                ) : (
                  aggregatedData.map((item, index) => {
                    const currentFieldId = getCurrentDrilldownField();
                    
                    return (
                      <TableRow 
                        key={`agg-${index}-${item.value}`}
                        className="cursor-pointer hover:bg-muted/50 transition-colors"
                        onClick={() => {
                          const currentField = formFields.find(f => f.id === currentFieldId);
                          if (currentFieldId && currentField) {
                            handleCellDrilldown(currentFieldId, item.value, currentField.label);
                          }
                        }}
                      >
                        {displayFields.map(field => {
                          const isDrilldownField = field.id === currentFieldId;
                          const fieldValue = isDrilldownField 
                            ? item.value 
                            : getFieldValue(item.sampleRow, field.id);
                          
                          return (
                            <TableCell 
                              key={field.id}
                              className={isDrilldownField ? 'bg-primary/5' : 'text-muted-foreground'}
                            >
                              {isDrilldownField ? (
                                <button
                                  className="text-left hover:underline text-primary transition-colors font-semibold flex items-center gap-2"
                                  title={`Click to drill down into "${item.value}"`}
                                >
                                  <span className="text-primary">▶</span>
                                  {item.value}
                                </button>
                              ) : (
                                <span className="text-sm italic" title="Sample value from first record">
                                  <FormDataCell 
                                    value={fieldValue} 
                                    fieldType={field.field_type} 
                                    field={field}
                                  />
                                </span>
                              )}
                            </TableCell>
                          );
                        })}
                        <TableCell className="text-right">
                          <Badge variant="secondary" className="font-semibold">{item.count}</Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )
              ) : (
                /* Normal table view (at final level or no drilldown) */
                filteredData.length === 0 ? (
                  <TableRow>
                    <TableCell 
                      colSpan={displayFields.length + 1 + (config.showMetadata ? 2 : 0)}
                      className="text-center py-8 text-muted-foreground"
                    >
                      {data.length === 0 ? 'No data available' : 'No matching records'}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredData.map(row => (
                    <TableRow 
                      key={row.id}
                      className="hover:bg-muted/50 transition-colors"
                    >
                      <TableCell>
                        <OpenLink to={`/submission/${row.id}`} className="font-mono text-sm">
                          {row.submission_ref_id || row.id.slice(0, 8)}
                        </OpenLink>
                      </TableCell>
                      {displayFields.map(field => {
                        const fieldValue = getFieldValue(row, field.id);
                        
                        return (
                          <TableCell key={field.id}>
                            <FormDataCell 
                              value={fieldValue} 
                              fieldType={field.field_type} 
                              field={field}
                            />
                          </TableCell>
                        );
                      })}
                      {config.showMetadata && (
                        <>
                          <TableCell className="text-sm">
                            {new Date(row.submitted_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell>
                            <Badge variant={row.approval_status === 'approved' ? 'default' : 'secondary'}>
                              {row.approval_status || 'pending'}
                            </Badge>
                          </TableCell>
                        </>
                      )}
                    </TableRow>
                  ))
                )
              )}
            </TableBody>
          </Table>
        </ScrollArea>

        <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
          <div className="flex items-center gap-3">
            {/* Back button when in drilldown */}
            {isInDrilldownMode() && currentDrilldownLevel > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={goBackOneLevel}
                className="h-7 text-xs gap-1"
              >
                ← Back
              </Button>
            )}
            <span>
              {aggregatedData 
                ? `${aggregatedData.length} groups • Level ${currentDrilldownLevel + 1} of ${getDrilldownLevels().length} • Click highlighted column to drill down`
                : isInDrilldownMode() && isAtFinalLevel()
                  ? `${filteredData.length} records (Final level - showing all data)`
                  : `Showing ${filteredData.length} of ${data.length} records`
              }
            </span>
          </div>
          {sortConfig && !aggregatedData && (
            <div className="flex items-center gap-2">
              <span>Sorted by: {sortConfig.field} ({sortConfig.direction})</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSortConfig(null)}
                className="h-6 text-xs"
              >
                Clear Sort
              </Button>
            </div>
          )}
        </div>
        
      </CardContent>
    </Card>
  );
}
