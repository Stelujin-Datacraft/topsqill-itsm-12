import { notifyRecordsWritten, notifyRecordsDeleted } from '@/lib/calculations/runtime';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { parseISO, isAfter, isBefore, isWithinInterval, startOfDay, endOfDay, subDays, subWeeks, subMonths, isValid } from 'date-fns';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from '@/components/ui/pagination';
import { ChevronUp, ChevronDown, Search, Filter, Settings, Maximize2, Minimize2, Trash2, Edit3, FileText, User, Calendar, CheckCircle, ExternalLink, Move, History, PlayCircle, ChevronDown as ChevronDownIcon, Database, Zap, Download, Upload, RefreshCw, Columns, ScrollText, GitBranch } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { backend as supabase } from '@/services/api';
import { useReports } from '@/hooks/useReports';
import { useOnRecordChanges } from '@/hooks/useRecordChanges';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useSubmissionAccessFilter } from '@/hooks/useSubmissionAccessFilter';
import { Form } from '@/types/form';
import { parseShareSettings } from '@/lib/formShareSettings';
import { useDebounce } from '@/hooks/useDebounce';
import { DynamicTableColumnSelector } from './DynamicTableColumnSelector';
import { SubmissionAnalytics } from './SubmissionAnalytics';
import { FormDataCell } from './FormDataCell';
import { SubmittedByCell } from './SubmittedByCell';
import { UserEmailCell } from './UserEmailCell';
import { DeleteSubmissionButton } from './DeleteSubmissionButton';
import { ExportDropdown } from './ExportDropdown';
import { SortingControls, SortConfig } from './SortingControls';
import { ComplexFilter, FilterGroup, FilterCondition } from '@/components/ui/complex-filter';
import { SavedFiltersManager } from './SavedFiltersManager';
import { ExpressionEvaluator, EvaluationContext } from '@/utils/expressionEvaluator';
import { evaluateFilterCondition } from '@/utils/filterUtils';
import { evaluateRecordFilter, isTypedRecordFilter } from '@/lib/record-filters';
import { useRecordFilterIdentity } from '@/lib/record-filter-identity';
import { InlineEditDialog } from './InlineEditDialog';
import { MultiLineEditDialog } from './MultiLineEditDialog';
import { BulkActionsBar } from './BulkActionsBar';
import { BulkDeleteDialog } from './BulkDeleteDialog';
import { CrossReferenceDialog } from './CrossReferenceDialog';
import { ColumnOrderManager } from './ColumnOrderManager';
import { CopyRecordsDialog } from './CopyRecordsDialog';

import { ImportDialog } from '@/components/ImportDialog';
import { SubmissionUpdateDialog } from '@/components/submissions/SubmissionUpdateDialog';
import { RecordHistoryDialog } from '@/components/RecordHistoryDialog';
import { ManualWorkflowTrigger } from '@/components/ManualWorkflowTrigger';
import { RecordWorkflowButtons } from '@/components/RecordWorkflowButtons';
import { SubmissionRefDisplay } from '@/components/SubmissionRefDisplay';
import { formatSubmissionRefId } from '@/lib/submissionRef';
import { OpenLink } from '@/components/shared/OpenLink';
import { useBulkWorkflowTrigger } from '@/hooks/useBulkWorkflowTrigger';
import { BulkWorkflowTriggerDialog } from './BulkWorkflowTriggerDialog';
import { PolicyGeneratorDialog } from './PolicyGeneratorDialog';
import { RecordLinkageMap } from './RecordLinkageMap';
import { toast } from 'sonner';
import { RecalculateButton } from './RecalculateButton';
import { patchRows, useFreshCalculations } from '@/hooks/useFreshCalculations';
import { AIQueryInput } from './AIQueryInput';
import { ColumnTextFilter, ColumnValueFilter, formatFilterCell, usesColumnValueListFilter } from './ColumnValueFilter';
interface TableConfig {
  title: string;
  formId: string;
  selectedColumns: string[];
  showMetadata?: boolean;
  enableFiltering?: boolean;
  enableSorting?: boolean;
  enableSearch?: boolean;
  highlightSubmissionRef?: string;
}
interface DynamicTableProps {
  config: TableConfig;
  onEdit?: () => void;
  isExpanded?: boolean;
  onExpandChange?: (expanded: boolean) => void;
  hideHeaderActions?: boolean;
  compactChrome?: boolean;
  fillHeight?: boolean;
  toolbarStart?: React.ReactNode;
  hideCreateButton?: boolean;
  onColumnsChange?: (columnIds: string[]) => void;
}

function DynamicTableScrollFrame({ compact, children }: { compact?: boolean; children: React.ReactNode }) {
  if (compact) {
    return (
      <div className="flex-1 min-h-0 h-full bg-background overflow-hidden border-t">
        <div className="records-table-scroll h-full w-full min-h-0 overflow-x-scroll overflow-y-scroll">
          {children}
        </div>
      </div>
    );
  }
  return (
    <div className="flex-1 min-h-0 border rounded-md overflow-x-auto">
      <div className="h-full w-full overflow-y-auto">{children}</div>
    </div>
  );
}

function getColumnFilterValue(row: any, fieldId: string): string {
  if (fieldId === '__ref') return formatFilterCell(row.display_submission_ref_id || row.submission_ref_id || row.id);
  if (fieldId === '__user') return formatFilterCell(row.submitted_by_email || row.submitted_by);
  if (fieldId === '__submitted') {
    return row.submitted_at ? new Date(row.submitted_at).toLocaleDateString() : formatFilterCell('');
  }
  return formatFilterCell(row.submission_data?.[fieldId]);
}

export function DynamicTable({
  config,
  onEdit,
  isExpanded: isExpandedProp,
  onExpandChange,
  hideHeaderActions,
  compactChrome,
  fillHeight,
  toolbarStart,
  hideCreateButton,
  onColumnsChange,
}: DynamicTableProps) {
  // All state hooks first
  const [data, setData] = useState<any[]>([]);
  const [formFields, setFormFields] = useState<any[]>([]);
  const [currentForm, setCurrentForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebounce(searchTerm, 250);
  const [sortConfigs, setSortConfigs] = useState<SortConfig[]>([]);
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const [columnValueFilters, setColumnValueFilters] = useState<Record<string, string[]>>({});
  const [complexFilters, setComplexFilters] = useState<FilterGroup[]>([]);
  const [appliedFilters, setAppliedFilters] = useState<FilterGroup[]>([]);
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [columnOrder, setColumnOrder] = useState<string[]>([]);
  const [hasUserInteractedWithColumns, setHasUserInteractedWithColumns] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [internalIsExpanded, setInternalIsExpanded] = useState(false);
  const isExpanded = isExpandedProp !== undefined ? isExpandedProp : internalIsExpanded;
  const setIsExpanded = useCallback((value: boolean) => {
    if (onExpandChange) {
      onExpandChange(value);
    } else {
      setInternalIsExpanded(value);
    }
  }, [onExpandChange]);
  const [autoRefresh, setAutoRefresh] = useState(true);

  // New state for bulk operations and inline editing
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [showInlineEdit, setShowInlineEdit] = useState(false);
  const [editingSubmission, setEditingSubmission] = useState<any>(null);
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [showMultiLineEdit, setShowMultiLineEdit] = useState(false);
  const [showBulkDelete, setShowBulkDelete] = useState(false);
  const [showColumnOrderManager, setShowColumnOrderManager] = useState(false);
  const [canDeleteSubmissions, setCanDeleteSubmissions] = useState(false);
  const [showCrossReferenceDialog, setShowCrossReferenceDialog] = useState(false);
  const [showCopyRecords, setShowCopyRecords] = useState(false);
  const [crossReferenceData, setCrossReferenceData] = useState<string[]>([]);
  const [crossReferenceFieldName, setCrossReferenceFieldName] = useState<string>('Cross Reference');
  const [crossReferenceTargetFormId, setCrossReferenceTargetFormId] = useState<string>();
  const [crossReferenceDisplayFields, setCrossReferenceDisplayFields] = useState<string[]>([]);
  const [highlightedSubmissionRef, setHighlightedSubmissionRef] = useState<string | null>(null);
  const [showRecordHistory, setShowRecordHistory] = useState(false);
  const [recordHistorySubmission, setRecordHistorySubmission] = useState<{ id: string; refId: string } | null>(null);
  const [showBulkWorkflowTrigger, setShowBulkWorkflowTrigger] = useState(false);
  const [bulkWorkflowTriggerMode, setBulkWorkflowTriggerMode] = useState<'selected' | 'all'>('selected');
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [showUpdateDialog, setShowUpdateDialog] = useState(false);
  const [showPolicyDialog, setShowPolicyDialog] = useState(false);
  const [showLinkageMap, setShowLinkageMap] = useState(false);
  const [aiQueryFilters, setAiQueryFilters] = useState<Array<{ fieldId: string; operator: string; value: string }>>([]);
  const [aiQuerySort, setAiQuerySort] = useState<{ field: string | null; order: 'asc' | 'desc' }>({ field: null, order: 'asc' });

  // Custom hooks
  const {
    forms
  } = useReports();
  const navigate = useNavigate();
  const { userProfile } = useAuth();
  const {
    filterSubmissions: applyAccessFilter,
    canEditSubmission,
    canDeleteSubmission,
    loading: accessFilterLoading,
  } = useSubmissionAccessFilter(
    currentForm,
    userProfile?.id
  );
  
  // Bulk workflow trigger hook
  const { hasWorkflows, executing: workflowExecuting, triggerWorkflowsForRecords } = useBulkWorkflowTrigger(config.formId);

  // Helper function to evaluate filter conditions using proper type-aware evaluation
  const filterIdentityVersion = useRecordFilterIdentity();
  const evaluateCondition = useCallback((row: any, condition: any) => {
    if (!condition.field || !condition.operator) return true;
    if (isTypedRecordFilter(condition)) {
      const typedField = formFields.find(f => f.id === condition.field);
      return evaluateRecordFilter(row, condition, { fieldType: typedField?.field_type || undefined });
    }
    const value = row.submission_data?.[condition.field];
    const filterValue = condition.value?.toString() || '';
    
    // Get the field type for proper handling
    const field = formFields.find(f => f.id === condition.field);
    const fieldType = field?.field_type || '';
    
    // Use the comprehensive evaluateFilterCondition from filterUtils
    return evaluateFilterCondition(value, condition.operator, filterValue, fieldType);
    // The identity version invalidates cached results when user or group data loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formFields, filterIdentityVersion]);

  // All useMemo hooks
  const displayFields = useMemo(() => {
    let fields = [];
    
    // If user has interacted with column selection, strictly respect their choices and order
    if (hasUserInteractedWithColumns && selectedColumns.length > 0) {
      // Preserve order from selectedColumns
      fields = selectedColumns
        .map((colId: string) => formFields.find(field => field.id === colId))
        .filter((field): field is typeof formFields[0] => field !== undefined);
    } else if (config.selectedColumns && config.selectedColumns.length > 0) {
      // Preserve order from config.selectedColumns
      fields = config.selectedColumns
        .map((colId: string) => formFields.find(field => field.id === colId))
        .filter((field): field is typeof formFields[0] => field !== undefined);
    } else {
      // Default fallback: show all available fields
      fields = formFields;
    }
    
    // Apply column ordering if specified
    if (columnOrder.length > 0) {
      const orderedFields = [];
      
      // Add fields in the specified order
      columnOrder.forEach(fieldId => {
        const field = fields.find(f => f.id === fieldId);
        if (field) {
          orderedFields.push(field);
        }
      });
      
      // Add any remaining fields that weren't in the order
      fields.forEach(field => {
        if (!columnOrder.includes(field.id)) {
          orderedFields.push(field);
        }
      });
      
      return orderedFields;
    }
    
    return fields;
  }, [formFields, selectedColumns, config.selectedColumns, hasUserInteractedWithColumns, columnOrder]);

  useEffect(() => {
    if (!onColumnsChange || selectedColumns.length === 0) return;
    const ordered = columnOrder.length > 0
      ? [
          ...columnOrder.filter((id) => selectedColumns.includes(id)),
          ...selectedColumns.filter((id) => !columnOrder.includes(id)),
        ]
      : selectedColumns;
    onColumnsChange(ordered);
  }, [columnOrder, onColumnsChange, selectedColumns]);

  const uniqueValuesByColumn = useMemo(() => {
    const map: Record<string, string[]> = {};
    const collect = (key: string, value: string) => {
      if (!map[key]) map[key] = [];
      if (!map[key].includes(value)) map[key].push(value);
    };
    for (const row of applyAccessFilter(data)) {
      collect('__ref', getColumnFilterValue(row, '__ref'));
      collect('__user', getColumnFilterValue(row, '__user'));
      collect('__submitted', getColumnFilterValue(row, '__submitted'));
      for (const field of displayFields) {
        collect(field.id, getColumnFilterValue(row, field.id));
      }
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    }
    return map;
  }, [data, displayFields, applyAccessFilter]);

   const filteredAndSortedData = useMemo(() => {
    console.log('🔍 Filtering data - Input count:', data.length);
    console.log('🔍 Search term:', searchTerm);
    console.log('🔍 Column filters:', columnFilters);
    console.log('🔍 Applied filters:', appliedFilters);
    
    // Apply access control filter first
    let filtered = applyAccessFilter(data);
    console.log('🔒 After access control filter:', filtered.length);

    // Apply search (debounced)
    if (debouncedSearchTerm && config.enableSearch) {
      const term = debouncedSearchTerm.toLowerCase();
      filtered = filtered.filter(row => {
        // Search in submission ID
        const displayedRef = formatSubmissionRefId(
          row.submission_ref_id,
          currentForm?.submissionPrefix,
          currentForm?.name,
          currentForm?.reference_id,
        );
        if (
          (row.submission_ref_id && row.submission_ref_id.toLowerCase().includes(term))
          || (displayedRef && displayedRef.toLowerCase().includes(term))
        ) {
          return true;
        }

        // Search in internal ID
        if (row.id && row.id.toLowerCase().includes(term)) {
          return true;
        }

        // Search in form fields
        return displayFields.some(field => {
          const value = row.submission_data?.[field.id];
          return value && value.toString().toLowerCase().includes(term);
        });
      });
    }

    // Apply column filters
    if (config.enableFiltering) {
      Object.entries(columnFilters).forEach(([fieldId, filterValue]) => {
        if (filterValue) {
          console.log('🔍 Applying column filter:', fieldId, '=', filterValue);
          const beforeFilter = filtered.length;
          const term = filterValue.toLowerCase();
          filtered = filtered.filter((row) => getColumnFilterValue(row, fieldId).toLowerCase().includes(term));
          console.log('🔍 After column filter:', beforeFilter, '->', filtered.length);
        }
      });
      Object.entries(columnValueFilters).forEach(([fieldId, selected]) => {
        if (!selected || selected.length === 0) return;
        const allowed = new Set(selected);
        filtered = filtered.filter((row) => allowed.has(getColumnFilterValue(row, fieldId)));
      });
    }

    // Apply complex filters using appliedFilters
    if (appliedFilters.length > 0) {
      console.log('🔍 Applying complex filters:', appliedFilters.length);
      const beforeComplexFilter = filtered.length;
      filtered = filtered.filter(row => {
        return appliedFilters.some(group => {
          if (group.conditions.length === 0) return true;
          
          // Use new expression system if logicExpression is defined
          if (group.logicExpression?.trim()) {
            try {
              // Build evaluation context with condition results
              const context: EvaluationContext = {};
              group.conditions.forEach((condition, index) => {
                const conditionNumber = (index + 1).toString();
                const conditionResult = evaluateCondition(row, condition);
                context[conditionNumber] = conditionResult;
                console.log(`Condition ${conditionNumber} (${condition.field} ${condition.operator} ${condition.value}):`, conditionResult);
              });
              
              console.log('Expression:', group.logicExpression);
              console.log('Context:', context);
              
              // Evaluate the expression
              const result = ExpressionEvaluator.evaluate(group.logicExpression, context);
              console.log('Result:', result);
              console.log('---');
              return result;
            } catch (error) {
              console.error('Filter expression evaluation error:', error);
              // Fallback to legacy behavior
              return group.logic === 'AND'
                ? group.conditions.every(condition => evaluateCondition(row, condition))
                : group.conditions.some(condition => evaluateCondition(row, condition));
            }
          }
          
          // Legacy behavior: simple AND/OR logic
          if (group.logic === 'AND') {
            return group.conditions.every(condition => evaluateCondition(row, condition));
          } else {
            return group.conditions.some(condition => evaluateCondition(row, condition));
          }
        });
      });
      console.log('🔍 After complex filters:', beforeComplexFilter, '->', filtered.length);
    }

    // Apply AI query filters with comprehensive operator support
    if (aiQueryFilters.length > 0) {
      console.log('🤖 Applying AI query filters:', aiQueryFilters);
      const beforeAIFilter = filtered.length;
      filtered = filtered.filter(row => {
        return aiQueryFilters.every(filter => {
          const value = row.submission_data?.[filter.fieldId];
          const filterValue = filter.value?.toString().toLowerCase() || '';
          const actualValue = value?.toString().toLowerCase() || '';
          
          // Helper to parse dates
          const parseDate = (dateStr: string): Date | null => {
            try {
              // Handle relative dates
              const lowerStr = dateStr.toLowerCase().trim();
              const now = new Date();
              
              if (lowerStr === 'today') return startOfDay(now);
              if (lowerStr === 'yesterday') return startOfDay(subDays(now, 1));
              if (lowerStr === 'last week' || lowerStr === 'last_week') return startOfDay(subWeeks(now, 1));
              if (lowerStr === 'last month' || lowerStr === 'last_month') return startOfDay(subMonths(now, 1));
              if (lowerStr.match(/^\d+ days? ago$/)) {
                const days = parseInt(lowerStr);
                return startOfDay(subDays(now, days));
              }
              
              // Try ISO parse
              const parsed = parseISO(dateStr);
              return isValid(parsed) ? parsed : null;
            } catch {
              return null;
            }
          };
          
          switch (filter.operator) {
            case 'equals':
              return actualValue === filterValue;
            case 'not_equals':
              return actualValue !== filterValue;
            case 'contains':
              return actualValue.includes(filterValue);
            case 'not_contains':
              return !actualValue.includes(filterValue);
            case 'starts_with':
              return actualValue.startsWith(filterValue);
            case 'ends_with':
              return actualValue.endsWith(filterValue);
            case 'greater_than': {
              // Try numeric first
              const numActual = parseFloat(actualValue);
              const numFilter = parseFloat(filterValue);
              if (!isNaN(numActual) && !isNaN(numFilter)) {
                return numActual > numFilter;
              }
              // Try date
              const dateActual = parseDate(value?.toString() || '');
              const dateFilter = parseDate(filterValue);
              if (dateActual && dateFilter) {
                return isAfter(dateActual, dateFilter);
              }
              return actualValue > filterValue;
            }
            case 'less_than': {
              const numActual = parseFloat(actualValue);
              const numFilter = parseFloat(filterValue);
              if (!isNaN(numActual) && !isNaN(numFilter)) {
                return numActual < numFilter;
              }
              const dateActual = parseDate(value?.toString() || '');
              const dateFilter = parseDate(filterValue);
              if (dateActual && dateFilter) {
                return isBefore(dateActual, dateFilter);
              }
              return actualValue < filterValue;
            }
            case 'greater_than_or_equal': {
              const numActual = parseFloat(actualValue);
              const numFilter = parseFloat(filterValue);
              if (!isNaN(numActual) && !isNaN(numFilter)) {
                return numActual >= numFilter;
              }
              return actualValue >= filterValue;
            }
            case 'less_than_or_equal': {
              const numActual = parseFloat(actualValue);
              const numFilter = parseFloat(filterValue);
              if (!isNaN(numActual) && !isNaN(numFilter)) {
                return numActual <= numFilter;
              }
              return actualValue <= filterValue;
            }
            case 'between': {
              // Expect value format: "start,end" or "start|end"
              const parts = filterValue.split(/[,|]/);
              if (parts.length === 2) {
                const start = parts[0].trim();
                const end = parts[1].trim();
                // Try numeric
                const numActual = parseFloat(actualValue);
                const numStart = parseFloat(start);
                const numEnd = parseFloat(end);
                if (!isNaN(numActual) && !isNaN(numStart) && !isNaN(numEnd)) {
                  return numActual >= numStart && numActual <= numEnd;
                }
                // Try date
                const dateActual = parseDate(value?.toString() || '');
                const dateStart = parseDate(start);
                const dateEnd = parseDate(end);
                if (dateActual && dateStart && dateEnd) {
                  return isWithinInterval(dateActual, { start: startOfDay(dateStart), end: endOfDay(dateEnd) });
                }
              }
              return false;
            }
            case 'is_empty':
              return !value || actualValue === '' || actualValue === 'null' || actualValue === 'undefined';
            case 'is_not_empty':
              return value && actualValue !== '' && actualValue !== 'null' && actualValue !== 'undefined';
            case 'in': {
              // Expect comma-separated values
              const options = filterValue.split(',').map(o => o.trim().toLowerCase());
              return options.includes(actualValue);
            }
            case 'not_in': {
              const options = filterValue.split(',').map(o => o.trim().toLowerCase());
              return !options.includes(actualValue);
            }
            default:
              return actualValue.includes(filterValue);
          }
        });
      });
      console.log('🤖 After AI query filters:', beforeAIFilter, '->', filtered.length);
    }

    // Apply AI query sorting if set
    if (aiQuerySort.field) {
      filtered = [...filtered].sort((a, b) => {
        try {
          const aRaw = a.submission_data?.[aiQuerySort.field!];
          const bRaw = b.submission_data?.[aiQuerySort.field!];
          const aValue = aRaw === null || aRaw === undefined ? '' : (typeof aRaw === 'object' ? JSON.stringify(aRaw) : String(aRaw));
          const bValue = bRaw === null || bRaw === undefined ? '' : (typeof bRaw === 'object' ? JSON.stringify(bRaw) : String(bRaw));
          const comparison = aValue.localeCompare(bValue);
          return aiQuerySort.order === 'asc' ? comparison : -comparison;
        } catch {
          return 0;
        }
      });
    }

    // Apply multi-level sorting
    if (sortConfigs.length > 0 && config.enableSorting) {
      filtered = [...filtered].sort((a, b) => {
        try {
          for (const sortConfig of sortConfigs) {
            const aRaw = a.submission_data?.[sortConfig.field];
            const bRaw = b.submission_data?.[sortConfig.field];
            const aValue = aRaw === null || aRaw === undefined ? '' : (typeof aRaw === 'object' ? JSON.stringify(aRaw) : String(aRaw));
            const bValue = bRaw === null || bRaw === undefined ? '' : (typeof bRaw === 'object' ? JSON.stringify(bRaw) : String(bRaw));
            const comparison = sortConfig.direction === 'asc'
              ? aValue.localeCompare(bValue)
              : bValue.localeCompare(aValue);
            if (comparison !== 0) return comparison;
          }
          return 0;
        } catch {
          return 0;
        }
      });
    }

    console.log('✅ Final filtered count:', filtered.length);
    return filtered;
  }, [data, debouncedSearchTerm, columnFilters, columnValueFilters, appliedFilters, sortConfigs, displayFields, config, evaluateCondition, applyAccessFilter, aiQueryFilters, aiQuerySort, currentForm]);
  const paginatedData = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    return filteredAndSortedData.slice(startIndex, endIndex);
  }, [filteredAndSortedData, currentPage, pageSize]);
  const fresh = useFreshCalculations(config.formId, paginatedData, changes => setData(prev => patchRows(prev, changes)), true);
  const exportData = useMemo(() => {
    // Include Submission ID as the first column
    const headers = ['Submission ID', ...displayFields.map(field => field.label)];
    if (config.showMetadata) {
      headers.push('Submitted At', 'Submitted By');
    }
    const rows = filteredAndSortedData.map(row => {
      // Add display Submission ID (e.g., #URF251023002) as first value
      const displaySubmissionId = formatSubmissionRefId(
        row.submission_ref_id,
        currentForm?.submissionPrefix,
        currentForm?.name,
        currentForm?.reference_id,
      ) || row.id.slice(0, 8);
      const values = [displaySubmissionId, ...displayFields.map(field => {
        const value = row.submission_data?.[field.id];
        if (value === null || value === undefined) return 'N/A';
        
        // Handle cross-reference and child-cross-reference fields - extract only submission_ref_id values
        if ((field.field_type === 'cross-reference' || field.field_type === 'child-cross-reference') && Array.isArray(value)) {
          const refIds = value
            .map(item => item?.submission_ref_id)
            .filter(Boolean)
            .join(',');
          return refIds || 'N/A';
        }
        
        if (typeof value === 'object') return JSON.stringify(value);
        return value.toString();
      })];
      if (config.showMetadata) {
        values.push(new Date(row.submitted_at).toLocaleDateString(), row.submitted_by || 'Anonymous');
      }
      return values;
    });
    
    // Convert to proper format for ExportData interface
    const dataObjects = rows.map(row => {
      const obj: Record<string, any> = {};
      headers.forEach((header, index) => {
        obj[header] = row[index];
      });
      return obj;
    });
    
    return {
      data: dataObjects,
      filename: `${config.title || 'submission-data'}-${new Date().toISOString().split('T')[0]}`,
      title: config.title || 'Submission Data'
    };
  }, [filteredAndSortedData, displayFields, config, currentForm]);
  const availableFields = useMemo(() => {
    // Since unwanted fields are already filtered out at the query level,
    // all formFields are available for use
    return formFields.map(field => ({
      id: field.id,
      label: field.label,
      type: field.field_type || 'text',
      options: field.options,
      custom_config: field.custom_config
    }));
  }, [formFields]);

  // useEffect hooks
  useEffect(() => {
    if (config.formId) {
      // Reset state immediately for instant visual feedback on form switch
      setData([]);
      setFormFields([]);
      setSelectedColumns([]);
      setHasUserInteractedWithColumns(false);
      setCurrentPage(1);
      setLoading(true);
      
      // Run all async loads in parallel
      Promise.all([
        loadData(),
        loadFormFields(),
        checkUserPermissions()
      ]);
    }
  }, [config.formId]);
  useOnRecordChanges([config.formId], () => void loadData(true));
  useEffect(() => {
    const handleCrossReference = (event: any) => {
      console.log('Cross-reference event received:', event.detail);
      const {
        submissionIds,
        fieldName,
        targetFormId,
        displayFieldIds
      } = event.detail;
      setCrossReferenceData(submissionIds);
      setCrossReferenceFieldName(fieldName || 'Cross Reference');
      setCrossReferenceTargetFormId(targetFormId);
      setCrossReferenceDisplayFields(displayFieldIds || []);
      setShowCrossReferenceDialog(true);
    };
    
    // Use a slight delay to ensure DOM is ready
    const setupListener = () => {
      const tableElement = document.querySelector('[data-dynamic-table="main"]');
      if (tableElement) {
        tableElement.addEventListener('showCrossReference', handleCrossReference);
        return () => {
          tableElement.removeEventListener('showCrossReference', handleCrossReference);
        };
      } else {
        return undefined;
      }
    };

    const timer = setTimeout(setupListener, 100);
    const cleanup = setupListener();
    
    return () => {
      clearTimeout(timer);
      if (cleanup) cleanup();
    };
  }, [data]); // Re-run when data changes to ensure listener is active

  // Handle highlighting submission reference
  useEffect(() => {
    if (config.highlightSubmissionRef) {
      setHighlightedSubmissionRef(config.highlightSubmissionRef);
      // Don't automatically set search term - just highlight the row
      
      // Auto-scroll to highlighted submission after data loads
      setTimeout(() => {
        const targetRow = document.querySelector(`[data-submission-ref="${config.highlightSubmissionRef}"]`);
        if (targetRow) {
          targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);
    }
  }, [config.highlightSubmissionRef, data]);

  // Regular functions and event handlers
  const handleDeleteSubmission = async (submissionId: string) => {
    const { data: deleted, error } = await supabase.from('form_submissions').delete().eq('id', submissionId);
    if (!error) notifyRecordsDeleted(deleted);
    if (error) {
      console.error('Error deleting submission:', error);
      throw new Error(error.message || 'Failed to delete submission');
    }

    loadData();
  };
  const handleEditSubmission = (submission: any) => {
    setEditingSubmission(submission);
    setShowInlineEdit(true);
  };
  const handleRowSelect = (submissionId: string, checked: boolean) => {
    setSelectedRows(prev => {
      const newSet = new Set(prev);
      if (checked) {
        newSet.add(submissionId);
      } else {
        newSet.delete(submissionId);
      }
      return newSet;
    });
  };
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedRows(new Set(paginatedData.map(row => row.id)));
    } else {
      setSelectedRows(new Set());
    }
  };
  const handleBulkEdit = () => {
    const selectedSubmissions = paginatedData.filter(row => selectedRows.has(row.id));
    if (selectedSubmissions.length > 0) {
      setEditingSubmission(selectedSubmissions);
      setShowInlineEdit(true);
    }
  };

  const handleMultiLineEdit = () => {
    const selectedSubmissions = paginatedData.filter(row => selectedRows.has(row.id));
    if (selectedSubmissions.length > 0) {
      setEditingSubmission(selectedSubmissions);
      setShowMultiLineEdit(true);
    }
  };

  const handleCopyRecords = () => {
    if (selectedRows.size > 0) {
      setShowCopyRecords(true);
    }
  };

  const handleCopySubmissions = async (numberOfCopies: number) => {
    const selectedSubmissions = paginatedData.filter(row => selectedRows.has(row.id));
    
    try {
      for (const submission of selectedSubmissions) {
        for (let i = 0; i < numberOfCopies; i++) {
          const { id, created_at, updated_at, submitted_at, submission_ref_id, ...submissionData } = submission;
          
          const { data: copied, error } = await supabase
            .from('form_submissions')
            .insert({
              form_id: submission.form_id,
              submission_data: submission.submission_data,
              submitted_by: submission.submitted_by,
              ip_address: submission.ip_address,
              user_agent: submission.user_agent,
              approval_status: submission.approval_status,
              approval_notes: submission.approval_notes,
              approved_by: submission.approved_by,
              approval_timestamp: submission.approval_timestamp
              // Note: submission_ref_id is auto-generated by the database trigger
            });

          if (error) {
            console.error('Error copying submission:', error);
            throw error;
          }
          notifyRecordsWritten(copied);
        }
      }

      // Refresh data after successful copy
      await loadData();
      
      // Clear selection
      setSelectedRows(new Set());
      
    } catch (error) {
      console.error('Error during copy operation:', error);
      throw error;
    }
  };
  const handleBulkDelete = () => {
    if (selectedRows.size > 0) {
      setShowBulkDelete(true);
    }
  };
  const handleClearSelection = () => {
    setSelectedRows(new Set());
  };
  const handleInlineEditSave = () => {
    loadData(); // Reload data after editing
    setSelectedRows(new Set()); // Clear selection
  };
  const handleBulkDeleteComplete = () => {
    loadData(); // Reload data after deletion
    setSelectedRows(new Set()); // Clear selection
  };

  // Bulk workflow trigger handlers
  const handleRunAllWorkflows = () => {
    setBulkWorkflowTriggerMode('all');
    setShowBulkWorkflowTrigger(true);
  };

  const handleRetriggerSelected = () => {
    setBulkWorkflowTriggerMode('selected');
    setShowBulkWorkflowTrigger(true);
  };

  const handleBulkWorkflowConfirm = async () => {
    const recordsToTrigger = bulkWorkflowTriggerMode === 'selected'
      ? filteredAndSortedData.filter(row => selectedRows.has(row.id)).map(row => ({
          id: row.id,
          submission_data: row.submission_data || {},
          submission_ref_id: row.submission_ref_id,
        }))
      : filteredAndSortedData.map(row => ({
          id: row.id,
          submission_data: row.submission_data || {},
          submission_ref_id: row.submission_ref_id,
        }));

    return await triggerWorkflowsForRecords(recordsToTrigger);
  };
  const checkDeletePermission = async (submissionId: string): Promise<boolean> => {
    try {
      const {
        data: submission
      } = await supabase.from('form_submissions').select('form_id').eq('id', submissionId).single();
      if (!submission) return false;
      const {
        data: form
      } = await supabase.from('forms').select('created_by, organization_id').eq('id', submission.form_id).single();
      if (!form) return false;
      const {
        data: user
      } = await supabase.auth.getUser();
      if (!user?.user) return false;
      const {
        data: profile
      } = await supabase.from('user_profiles').select('email, role, organization_id').eq('id', user.user.id).single();
      if (!profile) return false;
      return form.created_by === profile.email || profile.role === 'admin' && form.organization_id === profile.organization_id;
    } catch (error) {
      console.error('Error checking delete permission:', error);
      return false;
    }
  };
  const checkUserPermissions = async () => {
    if (!config.formId) return;
    try {
      const {
        data: form
      } = await supabase.from('forms').select('created_by, organization_id').eq('id', config.formId).single();
      if (!form) return;
      const {
        data: user
      } = await supabase.auth.getUser();
      if (!user?.user) return;
      const {
        data: profile
      } = await supabase.from('user_profiles').select('email, role, organization_id').eq('id', user.user.id).single();
      if (!profile) return;
      const canDelete = form.created_by === profile.email || profile.role === 'admin' && form.organization_id === profile.organization_id;
      setCanDeleteSubmissions(canDelete);
    } catch (error) {
      console.error('Error checking user permissions:', error);
      setCanDeleteSubmissions(false);
    }
  };
  const loadFormFields = async () => {
    try {
      // Define excluded field types at the query level
      const excludedFieldTypes = [
        'header', 'description', 'section-break', 'horizontal-line', 
        'full-width-container', 'approval', 
        'query-field', 'geo-location', 'conditional-section', 
        'signature', 'dynamic-dropdown', 'rich-text',
        'record-table', 'matrix-grid', 'workflow-trigger','child-cross-reference','barcode'
      ];

      const {
        data: fields,
        error
      } = await supabase
        .from('form_fields')
        .select('*')
        .eq('form_id', config.formId)
        .not('field_type', 'in', `(${excludedFieldTypes.map(type => `"${type}"`).join(',')})`)
        .not('label', 'like', 'Reference from %')
        .order('field_order', { ascending: true });

      if (error) {
        console.error('Error fetching form fields:', error);
        return;
      }

      // Transform fields to use camelCase and parse custom_config
      const parseCustomConfig = (jsonString: any, fallback: any = null) => {
        if (!jsonString) return fallback;
        if (typeof jsonString === 'object') return jsonString;
        try {
          return JSON.parse(jsonString);
        } catch (error) {
          return fallback;
        }
      };

      const transformedFields = (fields || []).map((field: any) => ({
        ...field,
        customConfig: field.custom_config ? parseCustomConfig(field.custom_config, {}) : {}
      }));

      console.log('DynamicTable: Transformed fields with customConfig:', transformedFields);
      setFormFields(transformedFields);
      if (selectedColumns.length === 0 && transformedFields && transformedFields.length > 0) {
        const configuredIds = Array.isArray(config.selectedColumns)
          ? config.selectedColumns.filter((id: string) => transformedFields.some((field: { id: string }) => field.id === id))
          : [];
        setSelectedColumns(configuredIds.length > 0 ? configuredIds : transformedFields.map(f => f.id));
      }

      // Load the full form structure for access control
      const { data: formData, error: formError } = await supabase
        .from('forms')
        .select('*')
        .eq('id', config.formId)
        .single();

      if (formError) {
        console.error('Error loading form:', formError);
        return;
      }

      const safeParseJson = (jsonString: any, fallback: any = null) => {
        if (!jsonString) return fallback;
        if (typeof jsonString === 'object') return jsonString;
        try {
          return JSON.parse(jsonString);
        } catch (error) {
          return fallback;
        }
      };

      // Parse pages first to determine field-to-page mapping
      const parsedPages = safeParseJson(formData.pages, [{ id: 'default', name: 'Page 1', order: 0, fields: [] }]);
      
      // Build a map of fieldId -> pageId
      const fieldToPageMap = new Map<string, string>();
      parsedPages.forEach((page: any) => {
        const pageFields = page.fields || [];
        pageFields.forEach((fieldId: string) => {
          fieldToPageMap.set(fieldId, page.id);
        });
      });

      const transformedForm: Form = {
        id: formData.id,
        name: formData.name,
        description: formData.description || '',
        organizationId: formData.organization_id,
        projectId: formData.project_id,
        status: formData.status as Form['status'],
        fields: (fields || []).map((field: any) => ({
          id: field.id,
          type: field.field_type as any,
          label: field.label,
          customConfig: field.custom_config ? safeParseJson(field.custom_config, {}) : undefined,
          pageId: fieldToPageMap.get(field.id) || parsedPages[0]?.id || 'default',
        })),
        permissions: safeParseJson(formData.permissions, { view: [], submit: [], edit: [] }),
        createdAt: formData.created_at,
        updatedAt: formData.updated_at,
        createdBy: formData.created_by,
        isPublic: formData.is_public,
        shareSettings: parseShareSettings(formData.share_settings),
        fieldRules: safeParseJson(formData.field_rules, []),
        formRules: safeParseJson(formData.form_rules, []),
        layout: safeParseJson(formData.layout, { columns: 1 }),
        pages: parsedPages,
        reference_id: formData.reference_id || undefined,
        submissionPrefix: formData.submission_prefix || undefined,
      };

      setCurrentForm(transformedForm);
    } catch (error) {
      console.error('Error loading form fields:', error);
    }
  };
  const loadData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      console.log('🔍 Loading data for form ID:', config.formId);
      
      // Optimized query - fetch submissions without join first
      const {
        data: submissions,
        error
      } = await supabase
        .from('form_submissions')
        .select('id, form_id, submission_data, submission_ref_id, submitted_at, submitted_by, approval_status, approval_notes, approved_by, approval_timestamp, ip_address, user_agent')
        .eq('form_id', config.formId)
        .order('submitted_at', { ascending: false });
      
      if (error) {
        console.error('❌ Error fetching submissions:', error);
        setLoading(false);
        return;
      }

      console.log('📊 Raw submissions fetched:', submissions?.length || 0);

      // Fetch user emails in a separate optimized query if needed
      const userIds = [...new Set((submissions || []).map(s => s.submitted_by).filter(Boolean))];
      let userEmailMap: Record<string, string> = {};
      
      if (userIds.length > 0 && userIds.length <= 100) {
        const { data: profiles } = await supabase
          .from('user_profiles')
          .select('id, email')
          .in('id', userIds);
        
        if (profiles) {
          userEmailMap = profiles.reduce((acc, p) => {
            acc[p.id] = p.email;
            return acc;
          }, {} as Record<string, string>);
        }
      }

      // Transform submissions to include user email
      const transformedSubmissions = (submissions || []).map(submission => ({
        ...submission,
        submitted_by_email: userEmailMap[submission.submitted_by] || submission.submitted_by
      }));
      
      console.log('✅ Transformed submissions:', transformedSubmissions.length);
      setData(transformedSubmissions);
    } catch (error) {
      console.error('💥 Error loading data:', error);
    } finally {
      setLoading(false);
    }
  };
  const totalPages = Math.ceil(filteredAndSortedData.length / pageSize);
  const handleAddSort = (field: string, label: string) => {
    setSortConfigs(prev => [...prev, {
      field,
      direction: 'asc',
      label
    }]);
  };
  const handleRemoveSort = (index: number) => {
    setSortConfigs(prev => prev.filter((_, i) => i !== index));
  };
  const handleToggleDirection = (index: number) => {
    setSortConfigs(prev => prev.map((config, i) => i === index ? {
      ...config,
      direction: config.direction === 'asc' ? 'desc' : 'asc'
    } : config));
  };
  const handleColumnFilter = (fieldId: string, value: string) => {
    setColumnFilters((prev) => {
      const next = { ...prev };
      if (!value) delete next[fieldId];
      else next[fieldId] = value;
      return next;
    });
  };
  const handleColumnValueFilter = (fieldId: string, values: string[]) => {
    setColumnValueFilters((prev) => {
      const next = { ...prev };
      if (!values.length) delete next[fieldId];
      else next[fieldId] = values;
      return next;
    });
  };
  const handleColumnToggle = (fieldId: string) => {
    setHasUserInteractedWithColumns(true);
    setSelectedColumns(prev => {
      if (prev.includes(fieldId)) {
        return prev.filter(id => id !== fieldId);
      } else {
        return [...prev, fieldId];
      }
    });
  };

  const handleApplyFilters = () => {
    setAppliedFilters([...complexFilters]);
  };

  const handleClearFilters = () => {
    setComplexFilters([]);
    setAppliedFilters([]);
  };

  const handleColumnOrderChange = (newOrder: string[]) => {
    setColumnOrder(newOrder);
  };
  if (loading) {
    return <Card className="h-full">
        <CardContent className="flex items-center justify-center h-48">
          <div className="text-muted-foreground">Loading table data...</div>
        </CardContent>
      </Card>;
  }
  if (!config.formId) {
    return <Card className="h-full">
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span>{config.title || 'Dynamic Table'}</span>
            {onEdit && <Button variant="outline" size="sm" onClick={onEdit}>
                <Settings className="icon-md mr-2 text-module-overview" />
                Configure
              </Button>}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-center h-48">
          <div className="text-center">
            <p className="text-muted-foreground">No form selected</p>
            <p className="text-sm text-muted-foreground mt-1">Configure this table to select a data source</p>
          </div>
        </CardContent>
      </Card>;
  }
  const containerClasses = isExpanded
    ? (compactChrome || fillHeight
      ? "fixed inset-0 z-50 bg-background p-4 flex flex-col min-h-0"
      : "fixed inset-0 z-50 bg-background p-4 space-y-6")
    : fillHeight
      ? "h-full min-h-0 flex flex-col"
      : "space-y-6";
  return <div className={containerClasses} data-dynamic-table="main">
      {/* Analytics Section */}
      {/* {!isExpanded && <SubmissionAnalytics data={data} />} */}
      
      <Card
        className={compactChrome || fillHeight ? "h-full min-h-0 w-full flex flex-col overflow-hidden" : "h-full flex flex-col overflow-hidden"}
        style={fillHeight || compactChrome ? undefined : {
          width: isExpanded ? '100vw' : 'calc(100vw - 280px)',
        }}
      >
        <CardHeader className={compactChrome ? "p-1 sm:p-1 pb-0 sm:pb-0 space-y-0 shrink-0" : hideHeaderActions ? "pb-2 pt-2 space-y-2" : "pb-2 space-y-3"}>
          {/* Row 1: Title + Primary Actions — skipped in compact chrome (merged into toolbar) */}
          {!compactChrome && (hideHeaderActions ? (
            <div className="flex items-center gap-2">
              <CardTitle className="text-sm font-semibold truncate">{config.title}</CardTitle>
              <span className="text-xs text-muted-foreground whitespace-nowrap">
                · {filteredAndSortedData.length} record{filteredAndSortedData.length !== 1 ? 's' : ''}
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <CardTitle className="text-lg font-semibold">{config.title}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {filteredAndSortedData.length} record{filteredAndSortedData.length !== 1 ? 's' : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {/* Primary Action - Create Record */}
                <Button variant="default" size="sm" onClick={() => navigate(`/form/${config.formId}`)}>
                  <FileText className="icon-md mr-1" />
                  Create Record
                </Button>

                {/* Expand/Collapse */}
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setIsExpanded(!isExpanded)}
                  title={isExpanded ? 'Normal View' : 'Expand View'}
                  className="px-2"
                >
                  {isExpanded ? <Minimize2 className="icon-md" /> : <Maximize2 className="icon-md" />}
                </Button>
              </div>
            </div>
          ))}

          {/* Professional Toolbar — grouped & labeled */}
          <div className={compactChrome
            ? "flex items-center gap-2 min-w-0"
            : "flex items-center justify-between gap-3 border-t border-b py-2 flex-wrap"}>
            <div className={compactChrome ? "flex items-center gap-2 flex-nowrap flex-1 min-w-0 overflow-x-auto scrollbar-grey" : "contents"}>
            {toolbarStart}
            <div className={compactChrome ? "flex items-center gap-2 shrink-0" : "flex items-center gap-2 flex-wrap min-w-0"}>
              {/* Group: Columns */}
              <div className="flex items-center gap-1 shrink-0">
                {!compactChrome && <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mr-1">Columns</span>}
                <div className="flex items-center gap-1 rounded-md border bg-muted/30 p-0.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowColumnOrderManager(true)}
                    disabled={selectedColumns.length === 0}
                    title="Reorder Columns"
                    className="h-7 px-2"
                  >
                    <Move className="h-3.5 w-3.5 mr-1 text-module-reports" />
                    Reorder
                  </Button>
                  <div className="w-px h-4 bg-border" />
                  <DynamicTableColumnSelector formFields={formFields} selectedColumns={selectedColumns} onColumnToggle={handleColumnToggle} compact={compactChrome} />
                </div>
              </div>

              {/* Group: Data */}
              <div className="flex items-center gap-1 shrink-0">
                {!compactChrome && <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mr-1">Data</span>}
                <div className="flex items-center gap-1 rounded-md border bg-muted/30 p-0.5">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="h-7 px-2">
                        <Database className="h-3.5 w-3.5 mr-1 text-module-query" />
                        Manage
                        <ChevronDown className="icon-xs ml-1" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-48 bg-popover">
                      <DropdownMenuLabel>Data Operations</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <ExportDropdown data={exportData} formId={config.formId} formName={currentForm?.name} asSubMenu />
                      <DropdownMenuItem onClick={() => setShowImportDialog(true)}>
                        <Upload className="icon-md text-module-forms" />
                        Import Data
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setShowUpdateDialog(true)}>
                        <RefreshCw className="icon-md text-module-feeds" />
                        Update Records
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setShowPolicyDialog(true)}>
                        <ScrollText className="icon-md text-module-forms" />
                        Create Docs
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setShowLinkageMap(true)}>
                        <GitBranch className="icon-md text-module-forms" />
                        Relationship Map
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {hasWorkflows && filteredAndSortedData.length > 0 && (
                    <>
                      <div className="w-px h-4 bg-border" />
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-7 px-2">
                            <Zap className="h-3.5 w-3.5 mr-1" />
                            Workflows
                            <ChevronDown className="icon-xs ml-1" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-56 bg-popover">
                          <DropdownMenuLabel>Workflow Actions</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={handleRunAllWorkflows}>
                            <PlayCircle className="icon-md mr-2" />
                            Run All Workflows ({filteredAndSortedData.length})
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  )}

                  {onEdit && (
                    <>
                      <div className="w-px h-4 bg-border" />
                      <Button variant="ghost" size="sm" onClick={onEdit} title="Configure" className="h-7 px-2">
                        <Settings className="h-3.5 w-3.5 text-module-overview" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {/* Group: Filters & Sort */}
              <div className="flex items-center gap-1 shrink-0">
                {!compactChrome && <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mr-1">Filters</span>}
                <div className="flex items-center gap-1 rounded-md border bg-muted/30 p-0.5">
                  <SavedFiltersManager formId={config.formId} onApplyFilter={setAppliedFilters} currentFilters={appliedFilters} compact={compactChrome} />
                  {config.enableFiltering && (
                    <>
                      <div className="w-px h-4 bg-border" />
                      <ComplexFilter
                        filters={complexFilters}
                        onFiltersChange={setComplexFilters}
                        availableFields={availableFields}
                        formId={config.formId}
                        onApplyFilters={handleApplyFilters}
                        onClearFilters={handleClearFilters}
                        compact={compactChrome}
                      />
                    </>
                  )}
                  {config.enableSorting && (
                    <>
                      <div className="w-px h-4 bg-border" />
                      <SortingControls
                        availableFields={displayFields.map(f => ({ id: f.id, label: f.label }))}
                        sortConfigs={sortConfigs}
                        onAddSort={handleAddSort}
                        onRemoveSort={handleRemoveSort}
                        onToggleDirection={handleToggleDirection}
                        compact={compactChrome}
                      />
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Compact: AI stays with the scrolling controls */}
            {compactChrome && config.enableSearch && currentForm && (
              <AIQueryInput
                formFields={currentForm.fields}
                compact
                onApplyQuery={(result) => {
                  setAiQueryFilters(result.filters);
                  setAiQuerySort({ field: result.sortBy, order: result.sortOrder });
                }}
                onClearQuery={() => {
                  setAiQueryFilters([]);
                  setAiQuerySort({ field: null, order: 'asc' });
                }}
              />
            )}
            </div>
            <div className={compactChrome ? "flex items-center gap-2 shrink-0" : "flex items-center gap-2 flex-wrap ml-auto shrink-0"}>
              {!compactChrome && config.enableSearch && currentForm && (
                <AIQueryInput
                  formFields={currentForm.fields}
                  onApplyQuery={(result) => {
                    setAiQueryFilters(result.filters);
                    setAiQuerySort({ field: result.sortBy, order: result.sortOrder });
                  }}
                  onClearQuery={() => {
                    setAiQueryFilters([]);
                    setAiQuerySort({ field: null, order: 'asc' });
                  }}
                />
              )}
              {config.enableSearch && (
                <div className={compactChrome ? "relative w-32 min-w-[7.5rem]" : "relative w-64"}>
                  <Search className="absolute left-2.5 top-1/2 transform -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder={compactChrome ? "Search..." : "Search records..."}
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="pl-8 pr-8 h-8 text-xs"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground hover:text-foreground"
                    >
                      ×
                    </button>
                  )}
                </div>
              )}

              <div className={`flex items-center space-x-1 bg-muted/30 rounded-md border ${compactChrome ? 'px-1.5 py-1 h-7' : 'px-2 py-1 h-8'}`} title="Auto refresh">
                <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></div>
                {!compactChrome && <span className="text-xs text-muted-foreground">Auto</span>}
                <Button variant="ghost" size="sm" onClick={() => { void loadData(); fresh.recheck(); }} className="icon-lg p-0" aria-label="Refresh">
                  <svg className="h-2.5 w-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                </Button>
              </div>
              <RecalculateButton formId={config.formId} fresh={fresh} onDone={() => void loadData(true)} />
              {compactChrome && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2"
                  onClick={() => setIsExpanded(!isExpanded)}
                  title={isExpanded ? 'Normal View' : 'Expand View'}
                >
                  {isExpanded ? <Minimize2 className="icon-md" /> : <Maximize2 className="icon-md" />}
                </Button>
              )}
            </div>
            {compactChrome && !hideCreateButton && (
              <Button variant="default" size="sm" className="h-8 shrink-0" onClick={() => navigate(`/form/${config.formId}`)}>
                <FileText className="icon-md mr-1" />
                Create Record
              </Button>
            )}
          </div>

          {/* Applied Filters Badges */}
          {(Object.keys(columnFilters).length > 0 || appliedFilters.length > 0) && (
            <div className="flex flex-wrap gap-1">
              {Object.entries(columnFilters).map(([fieldId, value]) => {
                if (!value) return null;
                const field = displayFields.find(f => f.id === fieldId);
                const label = field?.label
                  || (fieldId === '__ref' ? 'Submission ID' : fieldId === '__submitted' ? 'Submitted' : fieldId);
                return (
                  <Badge key={fieldId} variant="secondary" className="text-xs h-5">
                    {label}: {value}
                    <button className="ml-1" onClick={() => handleColumnFilter(fieldId, '')}>
                      ×
                    </button>
                  </Badge>
                );
              })}
              {appliedFilters.map((group, index) => (
                <Badge key={`complex-${index}`} variant="secondary" className="text-xs h-5">
                  Applied Filter {index + 1}
                  <button className="ml-1" onClick={() => setAppliedFilters(prev => prev.filter((_, i) => i !== index))}>
                    ×
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </CardHeader>
      
        <CardContent className={compactChrome || fillHeight ? "p-0 sm:p-0 flex flex-col flex-1 min-h-0 bg-background" : "p-0 flex flex-col h-full bg-muted/30"}>
          <div className={`${isExpanded ? 'h-[85vh]' : 'flex-1 min-h-0'} flex flex-col`}>
            <div className={compactChrome ? "flex flex-col h-full min-h-0 p-0" : "flex flex-col h-full space-y-2 p-2"}>
              {!compactChrome && (
              <div className="flex items-center justify-between px-2">
                <div className="flex items-center space-x-1">
                  <span className="text-xs text-muted-foreground">Show:</span>
                  <Select value={pageSize.toString()} onValueChange={value => setPageSize(parseInt(value))}>
                    <SelectTrigger className="w-16 h-6 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10</SelectItem>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              )}

    <DynamicTableScrollFrame compact={compactChrome}>
    <Table
      className={compactChrome ? "min-w-max" : "min-w-full"}
      wrapperClassName={compactChrome ? "!overflow-visible w-max min-w-full" : undefined}
    >

                <TableHeader className="sticky top-0 z-[5] bg-gradient-to-r from-primary/25 via-primary/15 to-primary/25 border-b-2 border-primary/50">
                 <TableRow className="border-b border-primary/40 hover:bg-transparent [&>th]:border-r [&>th]:border-primary/40 [&>th:last-child]:border-r-0">
                    <TableHead className="w-10 h-9">
                      <Checkbox checked={paginatedData.length > 0 && paginatedData.every(row => selectedRows.has(row.id))} onCheckedChange={handleSelectAll} aria-label="Select all rows" />
                    </TableHead>
                    <TableHead className="text-xs font-semibold h-9 text-foreground min-w-[140px]">
                      <div className="flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-module-forms" />
                        Submission ID
                      </div>
                    </TableHead>
                    <TableHead className="text-xs font-semibold h-9 text-foreground min-w-[100px]">
                      <div className="flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-module-access" />
                        User
                      </div>
                    </TableHead>
                    <TableHead className="text-xs font-semibold h-9 text-foreground min-w-[120px]">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-module-workflows" />
                        Submitted
                      </div>
                    </TableHead>
                    {/* Status column hidden */}
                    
                    {/* Form fields */}
                    {displayFields.map(field => <TableHead key={field.id} className="text-xs font-semibold h-9 text-foreground min-w-[200px]">
                        <div className="flex items-center gap-1">
                          <span className="font-medium">{field.label}</span>
                          {config.enableFiltering && <Popover>
                              <PopoverTrigger asChild>
                                <Button variant="ghost" size="icon" className={`${columnFilters[field.id] ? 'text-primary' : 'text-muted-foreground'} h-5 w-5 p-0 hover:bg-primary/10`} aria-label={`Filter ${field.label}`}>
                                  <Filter className="h-2.5 w-2.5 text-module-forms" />
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-64">
                                <div className="space-y-2">
                                  <Input placeholder={`Filter ${field.label}...`} value={columnFilters[field.id] || ''} onChange={e => handleColumnFilter(field.id, e.target.value)} />
                                  {columnFilters[field.id] && <div className="flex justify-end">
                                      <Button variant="ghost" size="sm" onClick={() => handleColumnFilter(field.id, '')}>
                                        Clear
                                      </Button>
                                    </div>}
                                </div>
                              </PopoverContent>
                            </Popover>}
                        </div>
                      </TableHead>)}
                    <TableHead className="text-xs font-semibold text-center h-9 text-foreground min-w-[110px]">Actions</TableHead>
                  </TableRow>
                  {compactChrome && config.enableFiltering && (
                    <TableRow className="bg-white hover:bg-white [&>th]:bg-white [&>th]:border-r [&>th]:border-border [&>th:last-child]:border-r-0">
                      <TableHead className="p-1 h-auto normal-case font-normal" />
                      <TableHead className="p-1 h-auto normal-case font-normal min-w-[140px]">
                        <ColumnTextFilter
                          value={columnFilters.__ref || ''}
                          onChange={(next) => handleColumnFilter('__ref', next)}
                        />
                      </TableHead>
                      <TableHead className="p-1 h-auto normal-case font-normal min-w-[100px]">
                        <ColumnValueFilter
                          values={uniqueValuesByColumn.__user || []}
                          selected={columnValueFilters.__user || []}
                          onChange={(next) => handleColumnValueFilter('__user', next)}
                        />
                      </TableHead>
                      <TableHead className="p-1 h-auto normal-case font-normal min-w-[120px]">
                        <ColumnTextFilter
                          value={columnFilters.__submitted || ''}
                          onChange={(next) => handleColumnFilter('__submitted', next)}
                        />
                      </TableHead>
                      {displayFields.map((field) => (
                        <TableHead key={`filter-${field.id}`} className="p-1 h-auto normal-case font-normal min-w-[200px]">
                          {usesColumnValueListFilter(field.id, field) ? (
                            <ColumnValueFilter
                              values={uniqueValuesByColumn[field.id] || []}
                              selected={columnValueFilters[field.id] || []}
                              onChange={(next) => handleColumnValueFilter(field.id, next)}
                            />
                          ) : (
                            <ColumnTextFilter
                              value={columnFilters[field.id] || ''}
                              onChange={(next) => handleColumnFilter(field.id, next)}
                            />
                          )}
                        </TableHead>
                      ))}
                      <TableHead className="p-1 h-auto" />
                    </TableRow>
                  )}
                </TableHeader>
                <TableBody>
                  {paginatedData.length === 0 ? <TableRow>
                      <TableCell colSpan={displayFields.length + 5} className="text-center py-8">
                        <div className="text-muted-foreground">
                          {data.length === 0 ? (
                            <div className="space-y-2">
                              <div>No data available</div>
                              <div className="text-sm">No submissions have been made for this form yet.</div>
                            </div>
                          ) : filteredAndSortedData.length === 0 ? (
                            <div className="space-y-2">
                              <div>No records match your filters</div>
                              <div className="text-sm">Try adjusting your filter criteria or clearing all filters.</div>
                            </div>
                          ) : 'No records found'}
                        </div>
                      </TableCell>
                    </TableRow> : paginatedData.map((row, idx) => <TableRow
                      key={row.id} 
                      data-submission-ref={row.submission_ref_id}
                      className={`border-b border-gray-200 transition-all duration-300 cursor-pointer ${compactChrome ? '[&>td]:whitespace-nowrap ' : ''}${ selectedRows.has(row.id) ? 'bg-primary/10' : row.submission_ref_id === highlightedSubmissionRef ? 'bg-yellow-100 border-yellow-300' : 'bg-white hover:bg-gradient-to-r hover:from-primary/5 hover:via-primary/10 hover:to-primary/5' }`}>
                        <TableCell className="py-2 bg-white">
                          <Checkbox checked={selectedRows.has(row.id)} onCheckedChange={checked => handleRowSelect(row.id, Boolean(checked))} aria-label={`Select row ${row.id}`} />
                        </TableCell>
                        
                        {/* Submission ID */}
                        <TableCell className="py-2 bg-white">
                          <OpenLink to={`/submission/${row.id}`} className="font-mono">
                            <SubmissionRefDisplay
                              submissionRefId={row.submission_ref_id}
                              submissionId={row.id}
                              formReferenceId={currentForm?.reference_id}
                              formName={currentForm?.name}
                              submissionPrefix={currentForm?.submissionPrefix}
                              variant="compact"
                              className="underline hover:no-underline"
                            />
                          </OpenLink>
                        </TableCell>
                        
                        {/* User Info */}
                        <TableCell className="py-2 bg-white">
                            <UserEmailCell userId={row.submitted_by} fallbackEmail={row.submitted_by_email} />
                        </TableCell>
                        
                       {/* Submitted Date */}
                       <TableCell className="py-2 bg-white">
                         <div className="text-xs">
                           <div className="font-medium">
                             {row.submitted_at ? new Date(row.submitted_at).toLocaleDateString() : '-'}
                           </div>
                           <div className="text-muted-foreground">
                             {row.submitted_at ? new Date(row.submitted_at).toLocaleTimeString() : '-'}
                           </div>
                         </div>
                       </TableCell>
                       
                       {/* Status column hidden */}
                       
                       {/* Form Fields */}
                      {displayFields.map(field => <TableCell key={field.id} className="py-2 max-w-58 bg-white align-top">
                           <div className="min-w-0 overflow-visible">
                             <FormDataCell value={row.submission_data?.[field.id]} fieldType={field.field_type || field.type} field={field} submissionId={row.id} />
                           </div>
                         </TableCell>)}
                       
                        <TableCell className="py-2 bg-background">
                           <div className="flex items-center justify-center gap-1">
                               {canEditSubmission(row.submission_data || {}) && (
                                 <Button variant="ghost" size="sm" onClick={e => {
                                    e.stopPropagation();
                                    handleEditSubmission(row);
                                   }} className="icon-xl p-0 hover:bg-amber-500/10" title="Edit submission">
                                     <Edit3 className="icon-xs text-module-reports" />
                                  </Button>
                               )}
                              <Button variant="ghost" size="sm" onClick={e => {
                                 e.stopPropagation();
                                 setRecordHistorySubmission({ id: row.id, refId: row.submission_ref_id || row.id.slice(0, 8) });
                                 setShowRecordHistory(true);
                                }} className="icon-xl p-0 hover:bg-violet-500/10" title="View record history">
                                  <History className="icon-xs text-module-reports" />
                              </Button>
                             <RecordWorkflowButtons
                               formId={config.formId}
                               submissionId={row.id}
                               submissionData={row.submission_data || {}}
                               submissionRefId={row.submission_ref_id}
                               compact
                             />
                             <ManualWorkflowTrigger
                               formId={config.formId}
                               submissionId={row.id}
                               submissionData={row.submission_data || {}}
                               submissionRefId={row.submission_ref_id}
                               compact
                             />
                              {canDeleteSubmissions && canDeleteSubmission(row.submission_data || {}) && (
                               <DeleteSubmissionButton submissionId={row.id} onDelete={() => handleDeleteSubmission(row.id)} checkPermission={() => checkDeletePermission(row.id)} />
                             )}
                          </div>
                        </TableCell>
                    </TableRow>)}
                </TableBody>
              </Table>
              </DynamicTableScrollFrame>

              {/* Compact Pagination */}
              <div data-records-footer="" className="flex items-center justify-between px-2 py-1 border-t bg-muted/30 shrink-0">
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>
                    {Math.min((currentPage - 1) * pageSize + 1, filteredAndSortedData.length)}-{Math.min(currentPage * pageSize, filteredAndSortedData.length)} of {filteredAndSortedData.length}
                  </span>
                  {compactChrome && (
                    <div className="flex items-center space-x-1">
                      <span>Show:</span>
                      <Select value={pageSize.toString()} onValueChange={value => setPageSize(parseInt(value))}>
                        <SelectTrigger className="w-16 h-6 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="10">10</SelectItem>
                          <SelectItem value="25">25</SelectItem>
                          <SelectItem value="50">50</SelectItem>
                          <SelectItem value="100">100</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
                <Pagination>
                  <PaginationContent>
                    <PaginationItem>
                      <PaginationPrevious onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))} className={`${currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'} h-6 px-2 text-xs`} />
                    </PaginationItem>
                    {Array.from({
                    length: Math.min(3, totalPages)
                  }, (_, i) => {
                    const pageNumber = currentPage <= 2 ? i + 1 : currentPage - 1 + i;
                    if (pageNumber > totalPages) return null;
                    return <PaginationItem key={pageNumber}>
                          <PaginationLink onClick={() => setCurrentPage(pageNumber)} isActive={currentPage === pageNumber} className="cursor-pointer h-6 px-2 text-xs">
                            {pageNumber}
                          </PaginationLink>
                        </PaginationItem>;
                  })}
                    <PaginationItem>
                      <PaginationNext onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))} className={`${currentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'} h-6 px-2 text-xs`} />
                    </PaginationItem>
                  </PaginationContent>
                </Pagination>
               </div>
             </div>
           </div>
         </CardContent>
       </Card>

      {/* Bulk Actions Bar */}
      {selectedRows.size > 0 && (
        <BulkActionsBar 
          selectedCount={selectedRows.size} 
          onBulkEdit={handleBulkEdit} 
          onMultiLineEdit={handleMultiLineEdit} 
          onCopyRecords={handleCopyRecords} 
          onBulkDelete={handleBulkDelete} 
          onClearSelection={handleClearSelection} 
          onRetriggerSelected={handleRetriggerSelected}
          canDelete={canDeleteSubmissions}
          hasWorkflows={hasWorkflows}
        />
      )}

      {/* Dialogs */}
      <InlineEditDialog isOpen={showInlineEdit} onOpenChange={setShowInlineEdit} submissions={editingSubmission ? Array.isArray(editingSubmission) ? editingSubmission : [editingSubmission] : []} formFields={formFields || []} onSave={handleInlineEditSave} />

      <MultiLineEditDialog isOpen={showMultiLineEdit} onOpenChange={setShowMultiLineEdit} submissions={editingSubmission ? Array.isArray(editingSubmission) ? editingSubmission : [editingSubmission] : []} formFields={formFields || []} onSave={handleInlineEditSave} />

      <BulkDeleteDialog isOpen={showBulkDelete} onOpenChange={setShowBulkDelete} submissionIds={Array.from(selectedRows)} onDelete={handleBulkDeleteComplete} />

      {/* Bulk Workflow Trigger Dialog */}
      <BulkWorkflowTriggerDialog
        open={showBulkWorkflowTrigger}
        onOpenChange={setShowBulkWorkflowTrigger}
        mode={bulkWorkflowTriggerMode}
        selectedCount={selectedRows.size}
        totalCount={filteredAndSortedData.length}
        onConfirm={handleBulkWorkflowConfirm}
        executing={workflowExecuting}
      />

      <ColumnOrderManager isOpen={showColumnOrderManager} onOpenChange={setShowColumnOrderManager} formFields={formFields} selectedColumns={columnOrder.length > 0 ? columnOrder : formFields.map(f => f.id)} onColumnOrderChange={handleColumnOrderChange} />

      <CopyRecordsDialog 
        isOpen={showCopyRecords} 
        onOpenChange={setShowCopyRecords} 
        selectedCount={selectedRows.size}
        selectedRecords={paginatedData.filter(row => selectedRows.has(row.id))}
        onCopy={handleCopySubmissions} 
      />

      <CrossReferenceDialog
        open={showCrossReferenceDialog} 
        onOpenChange={setShowCrossReferenceDialog} 
        submissionIds={crossReferenceData || []} 
        parentFormId={config.formId}
        fieldName={crossReferenceFieldName}
        targetFormId={crossReferenceTargetFormId}
        displayFieldIds={crossReferenceDisplayFields}
      />
      
      {/* Record History Dialog */}
      <RecordHistoryDialog
        open={showRecordHistory}
        onOpenChange={setShowRecordHistory}
        submissionId={recordHistorySubmission?.id || ''}
        submissionRefId={recordHistorySubmission?.refId}
      />

      {/* Import Dialog */}
      <ImportDialog
        isOpen={showImportDialog}
        onOpenChange={setShowImportDialog}
        formId={config.formId}
        formFields={formFields || []}
        onImportComplete={loadData}
      />

      {/* Update Dialog */}
      <SubmissionUpdateDialog
        open={showUpdateDialog}
        onOpenChange={setShowUpdateDialog}
        formId={config.formId}
        onUpdateComplete={loadData}
      />

      {/* Document Generator Dialog */}
      <PolicyGeneratorDialog
        open={showPolicyDialog}
        onOpenChange={setShowPolicyDialog}
        formId={config.formId}
        formName={currentForm?.name || config.title || 'Form'}
        formDescription={currentForm?.description || ''}
        fields={formFields.map(f => ({ id: f.id, label: f.label, field_type: f.field_type }))}
        submissions={filteredAndSortedData}
        organizationId={(currentForm as any)?.organization_id || undefined}
      />

      {/* Record Linkage Map */}
      <RecordLinkageMap
        open={showLinkageMap}
        onOpenChange={setShowLinkageMap}
        formId={config.formId}
        submissions={filteredAndSortedData}
        formFields={formFields}
        formName={currentForm?.name || config.title || 'Records'}
      />
    </div>;
}