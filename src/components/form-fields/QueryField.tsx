import { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import type { CalculationCoordinator } from '@/lib/calculations/coordinator';
import { canCalculate, displayValue } from '@/lib/calculations/runtime';
import { FormField } from '@/types/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Loader2, Play, Database, Eye, EyeOff, AlertCircle, BarChart3 } from 'lucide-react';
import { executeUserQuery, QueryResult } from '@/services/sqlParser';
import { useToast } from '@/hooks/use-toast';
import { replaceQueryVariables, extractQueryVariables } from '@/utils/queryVariables';
import { hasFieldValue, isCurrentRecordUpdate, sameFieldValue, updateFormTarget } from '@/utils/currentRecordQuery';
import { validateQuery, validateFieldFunctions } from '@/utils/queryValidator';
import { currentRecordRefs, usesCurrentRecord } from '@/lib/field-query-scope';
import { QueryResultChart } from '@/components/query/QueryResultChart';
import { QueryResultPagination } from '@/components/query/QueryResultPagination';
import { QueryResultFilters } from '@/components/query/QueryResultFilters';
import { QueryResultExport } from '@/components/query/QueryResultExport';
import { SaveQueryDialog } from '@/components/query/SaveQueryDialog';
import { useQueryResultFilters } from '@/hooks/useQueryResultFilters';
import { Alert, AlertDescription } from '@/components/ui/alert';
import CodeMirror from '@uiw/react-codemirror';
import { sql } from '@codemirror/lang-sql';
import { useQueryNameCatalog } from '@/hooks/useQueryNameCatalog';
import { queryNameEditor } from '@/lib/query-name-editor';

function QueryCode({ query }: { query: string }) {
  const catalog = useQueryNameCatalog(null, query);
  const extensions = useMemo(() => [sql(), queryNameEditor(catalog, { resolve: false })], [catalog]);
  return (
    <CodeMirror
      value={query}
      height="120px"
      extensions={extensions}
      editable={false}
      basicSetup={{
        lineNumbers: true,
        foldGutter: false,
        highlightActiveLineGutter: false,
      }}
    />
  );
}

interface QueryFieldProps {
  field: FormField;
  value?: any;
  onChange?: (value: any) => void;
  error?: string;
  disabled?: boolean;
  formData?: Record<string, any>;
  onFieldChange?: (fieldId: string, value: any) => void;
  onSubmitTrigger?: () => Promise<void>;
  /** Form and submission open in the renderer; used by UPDATE FORM ... WHERE submission_id = @submission_id. */
  currentFormId?: string;
  currentSubmissionId?: string;
  calculations?: CalculationCoordinator | null;
}

const noSubscribe = () => () => undefined;
const noState = () => undefined;

export function QueryField({ 
  field, 
  value, 
  onChange, 
  error, 
  disabled = false,
  formData = {},
  onFieldChange,
  onSubmitTrigger,
  currentFormId,
  currentSubmissionId,
  calculations,
}: QueryFieldProps) {
  const coordinator = calculations?.handles(field.id) ? calculations : null;
  const calcState = useSyncExternalStore(coordinator?.subscribe || noSubscribe, coordinator ? () => coordinator.state(field.id) : noState);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [lastExecuted, setLastExecuted] = useState<string>('');
  const [hasExecutedOnLoad, setHasExecutedOnLoad] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [validationWarnings, setValidationWarnings] = useState<string[]>([]);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [hasSavedResults, setHasSavedResults] = useState(false);
  const lastTargetValueRef = useRef<any>(undefined);
  const observedTargetRef = useRef(false);
  const formDataRef = useRef(formData);
  formDataRef.current = formData;
  const { toast } = useToast();

  const customConfig = field.customConfig || {};
  const {
    query = '',
    displayMode = 'data',
    executeOn = 'load',
    targetFieldId = '',
    refreshInterval = 0,
    showResults = true,
    maxResults = 100,
    chartType,
    enableValidation = true,
    formId = '',
    submissionId = ''
  } = customConfig;
  const writesCurrentRecord = isCurrentRecordUpdate(query);
  const isSelectQuery = /^\s*SELECT\s/i.test(query);
  const readsCurrentRecord = (isSelectQuery || writesCurrentRecord) && usesCurrentRecord(query);

  // Validate query on change
  useEffect(() => {
    if (enableValidation && query.trim() && !coordinator) {
      const syntaxValidation = validateQuery(query);
      const functionValidation = validateFieldFunctions(query);
      
      setValidationErrors([...syntaxValidation.errors, ...functionValidation.errors]);
      setValidationWarnings([...syntaxValidation.warnings, ...functionValidation.warnings]);
    } else {
      setValidationErrors([]);
      setValidationWarnings([]);
    }
  }, [query, enableValidation, coordinator]);

  const executeQuery = useCallback(async () => {
    if (!query.trim()) {
      return;
    }
    if (coordinator) {
      await coordinator.run(field.id);
      return;
    }

    // Check validation before execution
    if (enableValidation && validationErrors.length > 0) {
      toast({
        title: "Query Validation Failed",
        description: validationErrors[0],
        variant: "destructive",
      });
      return;
    }

    console.log('🔄 QueryField: Starting query execution');
    console.log('   Query:', query);
    console.log('   Execute On:', executeOn);
    console.log('   Target Field:', targetFieldId);

    setIsExecuting(true);
    const startTime = Date.now();
    
    try {
      // Replace query variables
      const usedVariables = extractQueryVariables(query);
      let processedQuery = query;
      
      if (usedVariables.length > 0) {
        console.log('🔄 Replacing query variables:', usedVariables);
        processedQuery = await replaceQueryVariables(query, {
          formId: writesCurrentRecord ? currentFormId || formId : isSelectQuery ? formId || currentFormId : formId,
          submissionId: writesCurrentRecord ? currentSubmissionId : isSelectQuery ? submissionId || currentSubmissionId : submissionId,
        });
        console.log('   Processed query:', processedQuery);
      }

      const currentRecord = writesCurrentRecord
        ? {
            formId: currentFormId || updateFormTarget(query)?.formId || '',
            submissionId: currentSubmissionId,
            values: formDataRef.current || {},
          }
        : isSelectQuery && currentFormId
          ? {
              formId: currentFormId,
              submissionId: currentSubmissionId,
              values: formDataRef.current || {},
            }
          : undefined;
      const result = await executeUserQuery(writesCurrentRecord && canCalculate(query) ? query : processedQuery, undefined, { currentRecord });
      console.log(`✅ QueryField: Query executed successfully in ${Date.now() - startTime}ms`);
      console.log('   Rows returned:', result.rows.length);
      console.log('   Columns:', result.columns);
      
      setQueryResult(result);
      setLastExecuted(new Date().toISOString());
      setCurrentPage(1); // Reset to first page
      
      if (writesCurrentRecord) {
        if (result.errors.length > 0) {
          console.error('❌ QueryField: Calculation returned errors:', result.errors);
        }
        for (const assignment of result.assignments || []) {
          if (!sameFieldValue(formDataRef.current?.[assignment.fieldId], assignment.value)) {
            onFieldChange?.(assignment.fieldId, assignment.value);
          }
        }
      } else if (result.errors.length > 0) {
        console.error('❌ QueryField: Query returned errors:', result.errors);
        toast({
          title: "Query Execution Error",
          description: result.errors.join(', '),
          variant: "destructive",
        });
      } else {
        // Check if this is an INSERT or UPDATE query
        const queryType = processedQuery.trim().toUpperCase();
        if (queryType.startsWith('INSERT') || queryType.startsWith('UPDATE')) {
          toast({
            title: "Query Executed Successfully",
            description: `${queryType.startsWith('INSERT') ? 'Records inserted' : 'Records updated'} successfully`,
          });
        }
        
        if (onChange) {
          // Store the result in the field value
          onChange({
            result,
            executedAt: new Date().toISOString(),
            query
          });
        }
      }
    } catch (error) {
      console.error('❌ QueryField: Query execution failed:', error);
      toast({
        title: "Query Error",
        description: error instanceof Error ? error.message : "Failed to execute query",
        variant: "destructive",
      });
    } finally {
      setIsExecuting(false);
    }
  }, [query, onChange, onFieldChange, toast, executeOn, targetFieldId, validationErrors, enableValidation, formId, submissionId, writesCurrentRecord, isSelectQuery, currentFormId, currentSubmissionId, coordinator, field.id]);

  useEffect(() => {
    if (!coordinator) return;
    setIsExecuting(!!calcState?.running);
    const r = calcState?.result;
    if (!r) {
      const target = coordinator.plan.byId.get(field.id)?.target;
      const stored = target ? formDataRef.current?.[target] : undefined;
      if (hasFieldValue(stored)) setQueryResult({ columns: ['Calculated value'], rows: [[displayValue(stored)]], errors: [] });
      return;
    }
    setQueryResult(r.error
      ? { columns: [], rows: [], errors: [r.error] }
      : { columns: ['Calculated value'], rows: [[displayValue(r.value)]], errors: [] });
    if (calcState?.at) setLastExecuted(calcState.at);
  }, [coordinator, calcState, field.id]);

  // Initialize hasExecutedOnLoad for field-change mode (needs to be ready before changes occur)
  useEffect(() => {
    if (!coordinator && executeOn === 'field-change' && !hasExecutedOnLoad) {
      console.log('🎬 QueryField: Initializing field-change mode');
      setHasExecutedOnLoad(true);
    }
  }, [executeOn, hasExecutedOnLoad, coordinator]);

  // Execute on load - only once
  useEffect(() => {
    if (!coordinator && executeOn === 'load' && query.trim() && !hasExecutedOnLoad) {
      console.log('🚀 QueryField: Executing query on load');
      executeQuery();
      setHasExecutedOnLoad(true);
    }
  }, [executeOn, query, hasExecutedOnLoad, executeQuery, coordinator]);

  // Execute on field change - track target field value with ref to prevent infinite loops
  const targetFieldValue = targetFieldId ? formData?.[targetFieldId] : undefined;
  
  useEffect(() => {
    if (!coordinator && executeOn === 'field-change' && targetFieldId && hasExecutedOnLoad && !readsCurrentRecord) {
      // Only execute if the target field value actually changed (not just formData reference)
      if (writesCurrentRecord && !observedTargetRef.current) {
        observedTargetRef.current = true;
        lastTargetValueRef.current = targetFieldValue;
        // Fill a blank result on open; after that, recalculate only when the watched field changes.
        const writtenFieldId = updateFormTarget(query)?.fieldId;
        if (writtenFieldId && hasFieldValue(formDataRef.current?.[writtenFieldId])) return;
        executeQuery();
        return;
      }

      // Cross-reference values are arrays that can be rebuilt with the same contents.
      const hasValueChanged = writesCurrentRecord
        ? !sameFieldValue(lastTargetValueRef.current, targetFieldValue)
        : lastTargetValueRef.current !== targetFieldValue;
      
      if (hasValueChanged) {
        console.log('🎯 QueryField: Target field changed');
        console.log('   Target Field ID:', targetFieldId);
        console.log('   Previous Value:', lastTargetValueRef.current);
        console.log('   New Value:', targetFieldValue);
        
        lastTargetValueRef.current = targetFieldValue;
        executeQuery();
      }
    }
  }, [targetFieldValue, executeOn, targetFieldId, hasExecutedOnLoad, executeQuery, writesCurrentRecord, readsCurrentRecord, query, coordinator]);

  // Re-run queries that read the open record whenever the fields they use change.
  const recordRefs = readsCurrentRecord ? currentRecordRefs(query) : { current: [], linked: [] };
  const writtenId = writesCurrentRecord ? updateFormTarget(query)?.fieldId : undefined;
  const watchedIds = [...recordRefs.current, ...recordRefs.linked, ...(targetFieldId ? [targetFieldId] : [])]
    .filter(id => id !== writtenId);
  const recordSignature = readsCurrentRecord
    ? JSON.stringify([currentSubmissionId ?? null, ...watchedIds.map(id => formData?.[id] ?? null)])
    : '';
  const lastRecordSignatureRef = useRef<string | null>(null);
  const executeQueryRef = useRef(executeQuery);
  executeQueryRef.current = executeQuery;
  useEffect(() => {
    if (coordinator || !readsCurrentRecord || !hasExecutedOnLoad) return;
    if (executeOn !== 'load' && executeOn !== 'field-change') return;
    if (lastRecordSignatureRef.current === null && executeOn === 'load') {
      lastRecordSignatureRef.current = recordSignature;
      return;
    }
    if (lastRecordSignatureRef.current === recordSignature) return;
    const timer = setTimeout(() => {
      lastRecordSignatureRef.current = recordSignature;
      executeQueryRef.current();
    }, 300);
    return () => clearTimeout(timer);
  }, [recordSignature, readsCurrentRecord, hasExecutedOnLoad, executeOn, coordinator]);

  // Auto-refresh interval - only if not submit mode
  useEffect(() => {
    if (!coordinator && refreshInterval > 0 && query.trim() && executeOn !== 'submit') {
      console.log(`⏰ QueryField: Setting up auto-refresh every ${refreshInterval} seconds`);
      const interval = setInterval(() => {
        console.log('🔄 QueryField: Auto-refresh triggered');
        executeQuery();
      }, refreshInterval * 1000);
      return () => {
        console.log('⏰ QueryField: Clearing auto-refresh');
        clearInterval(interval);
      };
    }
  }, [refreshInterval, query, executeOn, executeQuery, coordinator]);

  // Register submit trigger callback
  useEffect(() => {
    if (!coordinator && executeOn === 'submit' && onSubmitTrigger) {
      // Store the execute function for submit trigger
      (window as any)[`queryField_${field.id}_submit`] = executeQuery;
      
      return () => {
        delete (window as any)[`queryField_${field.id}_submit`];
      };
    }
  }, [executeOn, onSubmitTrigger, field.id, executeQuery, coordinator]);

  const handleManualExecute = () => {
    if (executeOn === 'submit') {
      toast({
        title: "Manual Execution",
        description: "This query is configured to run on form submission only",
        variant: "default",
      });
      return;
    }
    executeQuery();
    // Reset the onload flag so it can execute again if needed
    if (executeOn === 'load') {
      setHasExecutedOnLoad(true);
    }
  };

  const handleSaveResults = (e?: React.MouseEvent) => {
    // Prevent form submission
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    
    if (!queryResult || !onChange) return;

    // Save the current filtered/sorted state
    const savedData = {
      result: {
        ...queryResult,
        rows: filterState.processedRows,
      },
      filterSettings: {
        sortColumn: filterState.sortColumn,
        sortDirection: filterState.sortDirection,
        filterColumn: filterState.filterColumn,
        filterValue: filterState.filterValue,
        typedFilters: filterState.typedFilters,
        typedFilterLogic: filterState.typedFilterLogic,
        groupByColumn: filterState.groupByColumn,
        groupByValue: filterState.groupByValue,
        aggregateColumn: filterState.aggregateColumn,
        aggregationType: filterState.aggregationType,
      },
      savedAt: new Date().toISOString(),
      query,
    };

    onChange(savedData);
    setHasSavedResults(true);
    
    toast({
      title: "Results Saved",
      description: "Query results have been saved to this record",
    });
  };

  const renderQueryDisplay = () => (
    <div className="space-y-2">
      <Label className="text-sm font-medium">Query</Label>
      <div className="border rounded-md">
        <QueryCode query={query} />
      </div>
    </div>
  );

  // Filter hook - must be called at component level
  const filterState = useQueryResultFilters({
    rows: queryResult?.rows || [],
    columns: queryResult?.columns || [],
    formData,
    submissionId: currentSubmissionId,
  });

  // Load saved results on mount
  useEffect(() => {
    if (value && typeof value === 'object' && value.savedAt) {
      console.log('📦 QueryField: Loading saved results from value');
      setQueryResult(value.result);
      setLastExecuted(value.savedAt);
      setHasSavedResults(true);
      
      // Restore filter settings if they exist
      if (value.filterSettings) {
        const settings = value.filterSettings;
        filterState.setSortColumn(settings.sortColumn || '');
        filterState.setSortDirection(settings.sortDirection || 'asc');
        filterState.setFilterColumn(settings.filterColumn || '');
        filterState.setFilterValue(settings.filterValue || '');
        filterState.setTypedFilters(Array.isArray(settings.typedFilters) ? settings.typedFilters : []);
        filterState.setTypedFilterLogic(settings.typedFilterLogic === 'or' ? 'or' : 'and');
        filterState.setGroupByColumn(settings.groupByColumn || '');
        filterState.setGroupByValue(settings.groupByValue || '');
        filterState.setAggregateColumn(settings.aggregateColumn || '');
        filterState.setAggregationType(settings.aggregationType || 'sum');
      }
    }
    // Restore only when the saved value changes; filter state setters are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const renderDataDisplay = () => {
    if (!showResults) return null;

    // Calculate pagination using filtered rows
    const totalRows = filterState.processedRows.length;
    const originalTotal = queryResult?.rows.length || 0;
    const totalPages = Math.ceil(totalRows / pageSize);
    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    const paginatedRows = filterState.processedRows.slice(startIndex, endIndex);

    // Create filtered result for chart
    const filteredResult = queryResult ? {
      ...queryResult,
      rows: filterState.processedRows,
    } : null;

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-medium">Query Results</Label>
          <div className="flex items-center gap-2">
            {lastExecuted && (
              <span className="text-xs text-muted-foreground">
                {hasSavedResults ? 'Saved: ' : 'Last executed: '}{new Date(lastExecuted).toLocaleString()}
              </span>
            )}
            {!disabled && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleManualExecute}
                  disabled={disabled || isExecuting || !query.trim()}
                >
                  {isExecuting ? (
                    <Loader2 className="h-3 w-3 animate-spin mr-1 text-module-forms" />
                  ) : (
                    <Play className="h-3 w-3 mr-1 text-module-workflows" />
                  )}
                  Execute
                </Button>
                {queryResult && queryResult.rows.length > 0 && onChange && (
                  <Button
                    size="sm"
                    variant="default"
                    onClick={handleSaveResults}
                    disabled={disabled}
                    type="button"
                  >
                    Save Results
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Validation Alerts */}
        {enableValidation && validationErrors.length > 0 && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              <div className="text-sm font-medium">Validation Errors:</div>
              <ul className="text-xs mt-1 space-y-1">
                {validationErrors.map((error, i) => (
                  <li key={i}>• {error}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        
        {enableValidation && validationWarnings.length > 0 && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              <div className="text-sm font-medium">Warnings:</div>
              <ul className="text-xs mt-1 space-y-1">
                {validationWarnings.map((warning, i) => (
                  <li key={i}>• {warning}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        {queryResult ? (
          queryResult.errors.length > 0 ? (
            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md">
              <p className="text-sm text-destructive font-medium">Errors:</p>
              <ul className="text-sm text-destructive mt-1">
                {queryResult.errors.map((error, index) => (
                  <li key={index}>• {error}</li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              {/* Filter Controls */}
              {queryResult.rows.length > 0 && (
                <QueryResultFilters
                  columns={queryResult.columns}
                  sortColumn={filterState.sortColumn}
                  setSortColumn={filterState.setSortColumn}
                  sortDirection={filterState.sortDirection}
                  setSortDirection={filterState.setSortDirection}
                  filterColumn={filterState.filterColumn}
                  setFilterColumn={filterState.setFilterColumn}
                  filterValue={filterState.filterValue}
                  setFilterValue={filterState.setFilterValue}
                  filteredCount={totalRows}
                  totalCount={originalTotal}
                  groupByColumn={filterState.groupByColumn}
                  setGroupByColumn={filterState.setGroupByColumn}
                  groupByValue={filterState.groupByValue}
                  setGroupByValue={filterState.setGroupByValue}
                  groupByValues={filterState.groupByValues}
                  aggregateColumn={filterState.aggregateColumn}
                  setAggregateColumn={filterState.setAggregateColumn}
                  aggregationType={filterState.aggregationType}
                  setAggregationType={filterState.setAggregationType}
                  disabled={disabled}
                  typedFilters={{
                    filters: filterState.typedFilters,
                    onChange: filterState.setTypedFilters,
                    logic: filterState.typedFilterLogic,
                    onLogicChange: filterState.setTypedFilterLogic,
                    fields: filterState.queryFilterFields,
                    formFields: filterState.queryFormFields,
                  }}
                />
              )}

              {/* Chart View */}
              {displayMode === 'data' && filteredResult && filteredResult.rows.length > 0 && queryResult.columns.length >= 2 && chartType && (
                <QueryResultChart 
                  result={filteredResult} 
                  chartType={chartType} 
                  colorful={(customConfig as any).colorfulChart !== false}
                />
              )}
              
              {/* Table View */}
              <div className="border rounded-md">
                <div className="p-3 bg-muted/50 border-b">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Database className="h-4 w-4 text-module-query" />
                      <span className="text-sm font-medium">
                        {totalRows} row(s) {totalRows !== originalTotal ? `(filtered from ${originalTotal})` : 'returned'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {filterState.displayColumns.length > 0 && (
                        <Badge variant="secondary">
                          {filterState.displayColumns.length} column(s)
                        </Badge>
                      )}
                      <QueryResultExport
                        columns={filterState.displayColumns}
                        originalRows={queryResult.rows}
                        filteredRows={filterState.processedRows}
                        filename={`query-${field.id}`}
                        disabled={disabled}
                      />
                    </div>
                  </div>
                </div>
                
                {totalRows > 0 ? (
                  <>
                    <div className="p-3">
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b">
                              {filterState.displayColumns.map((column, index) => (
                                <th key={index} className="text-left p-2 font-medium">
                                  {column}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {paginatedRows.map((row, rowIndex) => (
                              <tr key={rowIndex} className="border-b border-border/50">
                                {row.map((cell, cellIndex) => (
                                  <td key={cellIndex} className="p-2">
                                    {cell !== null && cell !== undefined ? String(cell) : '—'}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    
                    {/* Pagination */}
                    {totalRows > pageSize && (
                      <QueryResultPagination
                        currentPage={currentPage}
                        totalPages={totalPages}
                        pageSize={pageSize}
                        totalRows={totalRows}
                        onPageChange={setCurrentPage}
                        onPageSizeChange={(size) => {
                          setPageSize(size);
                          setCurrentPage(1);
                        }}
                      />
                    )}
                  </>
                ) : (
                  <div className="p-8 text-center text-muted-foreground">
                    <Database className="h-8 w-8 mx-auto mb-2 opacity-50 text-module-query" />
                    <p className="text-sm">No data returned</p>
                  </div>
                )}
              </div>
            </>
          )
        ) : (
          <div className="p-8 text-center text-muted-foreground border rounded-md border-dashed">
            <Database className="h-8 w-8 mx-auto mb-2 opacity-50 text-module-query" />
            <p className="text-sm">No query executed yet</p>
            {query.trim() && (
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={handleManualExecute}
                disabled={disabled || isExecuting}
              >
                {isExecuting ? (
                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                ) : (
                  <Play className="h-3 w-3 mr-1 text-module-workflows" />
                )}
                Execute Query
              </Button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        {/* <Label htmlFor={field.id} className="text-sm font-medium">
          {field.label}
          {field.required && <span className="text-destructive ml-1">*</span>}
        </Label> */}
        <div className="flex items-center gap-2">
          {executeOn && (
            <Badge variant="outline" className="text-xs">
              Execute on: {executeOn.replace('-', ' ')}
            </Badge>
          )}
          {refreshInterval > 0 && (
            <Badge variant="outline" className="text-xs">
              Refresh: {refreshInterval}s
            </Badge>
          )}
        </div>
      </div>

      {field.tooltip && (
        <p className="text-sm text-muted-foreground">{field.tooltip}</p>
      )}

      <Card>
        <CardContent className="p-4 space-y-4">
          {displayMode === 'query' && renderQueryDisplay()}
          {displayMode === 'data' && renderDataDisplay()}
          {displayMode === 'query' && showResults && (
            <>
              <Separator />
              {renderDataDisplay()}
            </>
          )}
        </CardContent>
      </Card>

      {coordinator && !showResults && calcState?.result?.error && (
        <p className="text-sm text-destructive" role="alert">{calcState.result.error}</p>
      )}
      {error && (
        <p className="text-sm text-destructive">{error}</p>
      )}
    </div>
  );
}