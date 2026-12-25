import React, { useState, useEffect, useMemo } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Search, ChevronLeft, ChevronRight, Database, LinkIcon, RefreshCw, Plus, X, Maximize2, Minimize2 } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { FormReferenceTag } from '@/components/FormReferenceTag';
import { OptimizedFilterControls } from './components/OptimizedFilterControls';
import { SortControls, getSortIcon } from './components/SortControls';
import { useOptimizedFormSubmissionData } from '@/hooks/useOptimizedFormSubmissionData';
import { useUsersAndGroups } from '@/hooks/useUsersAndGroups';
import { backend as supabase } from '@/services/api';
import { OpenLink } from '@/components/shared/OpenLink';
import { formatSubmissionRefId } from '@/lib/submissionRef';
interface FilterCondition {
  id: string;
  field: string;
  operator: string;
  value: string;
  logic?: string;
}
interface SortCondition {
  field: string;
  direction: 'asc' | 'desc';
}
interface DynamicFieldMapping {
  id: string;
  parentFieldId: string;
  parentFieldLabel?: string;
  childFieldId: string;
  childFieldLabel?: string;
  operator: string;
}
interface FormDataTableConfig {
  targetFormId: string;
  targetFormName?: string;
  filters?: Array<{
    field: string;
    operator: string;
    value: string;
  }>;
  dynamicFieldMappings?: DynamicFieldMapping[];
  displayColumns?: string[];
  tableDisplayFields?: string[];
  enableSorting?: boolean;
  enableSearch?: boolean;
  pageSize?: number;
  isParentReference?: boolean;
  tableDisplayField?: string;
  hyperlinkField?: string; // Field ID to render as a hyperlink to the record
  selectionLayout?: 'table' | 'single';
  singleDisplayField?: string;
  filterLogic?: string;
}
interface OptimizedFormDataTableProps {
  config: FormDataTableConfig;
  fieldType: 'record-table' | 'cross-reference' | 'child-cross-reference' | 'matrix-grid';
  value?: any[];
  onChange?: (selectedRecords: any[]) => void;
  autoSelectedRecords?: SelectedRecord[];
  isAutoSelectionLoading?: boolean;
  onCreateRecord?: () => void;
  createRecordLabel?: string;
  canCreateRecord?: boolean;
  createRecordDisabled?: boolean;
  // Current form's submission data for resolving dynamic field mappings
  currentFormData?: Record<string, any>;
  // Whether we're editing an existing submission (auto-selection only runs in edit mode)
  isEditing?: boolean;
  // Whether the entire field is in read-only mode
  disabled?: boolean;
  // Saved-record view: show Select Records / Create & Link, then start editing
  onRequestEdit?: (action: 'select' | 'create') => void;
  pendingAction?: 'select' | 'create' | null;
  onPendingActionHandled?: () => void;
}
interface SelectedRecord {
  id: string;
  submission_ref_id: string;
  form_id: string;
  displayData: Record<string, any>;
}
export function OptimizedFormDataTable({
  config,
  fieldType,
  value = [],
  onChange,
  autoSelectedRecords = [],
  isAutoSelectionLoading = false,
  onCreateRecord,
  createRecordLabel = 'Create Record',
  canCreateRecord = false,
  createRecordDisabled = false,
  currentFormData = {},
  isEditing = false,
  disabled = false,
  onRequestEdit,
  pendingAction = null,
  onPendingActionHandled,
}: OptimizedFormDataTableProps) {
  const actionsAvailable = !disabled || Boolean(onRequestEdit);
  const { getUserDisplayName, getGroupDisplayName } = useUsersAndGroups();
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [activeFilters, setActiveFilters] = useState<FilterCondition[]>([]);
  const [runtimeFilterLogic, setRuntimeFilterLogic] = useState('');
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const [selectedColumnFilters, setSelectedColumnFilters] = useState<Record<string, string>>({});
  const [sortConditions, setSortConditions] = useState<SortCondition[]>([]);
  const [isSelectionModalOpen, setIsSelectionModalOpen] = useState(false);
  const [selectionExpanded, setSelectionExpanded] = useState(false);
  const [fieldExpanded, setFieldExpanded] = useState(false);

  // Separate state for modal selection (temporary until confirmed)
  const [modalSelectedRecordIds, setModalSelectedRecordIds] = useState<Set<string>>(new Set());

  // State for confirmed selected records
  const [selectedRecords, setSelectedRecords] = useState<SelectedRecord[]>([]);
  // const pageSize = config.pageSize || 50;
    const pageSize = 50;
  const displayColumns = config.displayColumns || [];
  const tableDisplayFields = config.tableDisplayFields || [];
  const isCrossReference = fieldType === 'cross-reference' || fieldType === 'child-cross-reference';
  const isChildCrossReference = fieldType === 'child-cross-reference';
  
  // State for visible columns - will be computed after formFields are loaded
  const [visibleColumns, setVisibleColumns] = useState<string[]>([]);
  
  // For table display, use displayColumns (what to show in THIS cross-reference table)
  // NOTE: tableDisplayFields is SEPARATE - it controls what gets SAVED with selections
  // for display in Dynamic Tables/reports, not what shows in the cross-reference field itself
  // If displayColumns is empty, we'll show all form fields once they're loaded
  const configuredColumns = displayColumns;
  
  // Merge displayColumns and tableDisplayFields to ensure all needed data is fetched
  // displayColumns: what shows in the cross-reference selection table
  // tableDisplayFields: what gets SAVED for display in Dynamic Tables/reports
  const columnsToFetch = useMemo(() => {
    const uniqueColumns = new Set([...displayColumns, ...tableDisplayFields]);
    if (config.singleDisplayField) uniqueColumns.add(config.singleDisplayField);
    return Array.from(uniqueColumns);
  }, [displayColumns, tableDisplayFields, config.singleDisplayField]);

  // Convert config filters to the format expected by the hook
  const configFilters = (config.filters || []).map(filter => ({
    field: filter.field,
    operator: filter.operator,
    value: filter.value,
    logic: 'AND'
  }));

  // Convert dynamic field mappings to filters using current form data
  const dynamicMappingFilters = useMemo(() => {
    if (!config.dynamicFieldMappings || config.dynamicFieldMappings.length === 0) {
      return [];
    }

    return config.dynamicFieldMappings
      .filter(mapping => mapping.parentFieldId && mapping.childFieldId)
      .map(mapping => {
        // Get the parent field value from current form data
        let parentValue = currentFormData[mapping.parentFieldId];
        
        // Handle various value formats
        if (parentValue !== null && parentValue !== undefined) {
          if (typeof parentValue === 'object' && parentValue !== null) {
            // Handle {value: 'x'} or {amount: 'x', currency: 'y'} formats
            if ('value' in parentValue) {
              parentValue = parentValue.value;
            } else if ('amount' in parentValue) {
              parentValue = parentValue.amount;
            } else {
              parentValue = JSON.stringify(parentValue);
            }
          }
          parentValue = String(parentValue);
        } else {
          parentValue = '';
        }

        console.log(`Dynamic mapping: ${mapping.parentFieldLabel} (${mapping.parentFieldId}) = "${parentValue}" => ${mapping.childFieldLabel} (${mapping.childFieldId})`);

        return {
          field: mapping.childFieldId,
          operator: mapping.operator || '==',
          value: parentValue,
          logic: 'AND'
        };
      })
      .filter(filter => filter.value !== ''); // Only apply filters with non-empty parent values
  }, [config.dynamicFieldMappings, currentFormData]);

  // Combine configured filters. Runtime filters and column filters stay in their own group
  // so a saved filter expression keeps referring to the configured condition numbers.
  const allConfigFilters = configFilters;
  const runtimeFilters = activeFilters;
  const selectionColumnFilters = useMemo(() => {
    if (!isSelectionModalOpen) return [];
    return Object.entries(columnFilters)
      .filter(([, value]) => value.trim())
      .map(([field, value]) => ({
        field,
        operator: 'contains',
        value: value.trim(),
        logic: 'AND'
      }));
  }, [columnFilters, isSelectionModalOpen]);
  const {
    data,
    formFields,
    targetForm,
    loading,
    totalRecords,
    error,
    refetch
  } = useOptimizedFormSubmissionData({
    targetFormId: config.targetFormId,
    displayColumns: columnsToFetch, // Fetch both displayColumns AND tableDisplayFields
    filters: allConfigFilters,
    filterLogic: config.filterLogic || '',
    requiredFilters: [...dynamicMappingFilters, ...selectionColumnFilters],
    runtimeFilters,
    runtimeFilterLogic,
    searchTerm,
    sortConditions,
    currentPage,
    pageSize
  });

  // Filter out cross-reference fields and non-existent fields from visible columns for child-cross-reference field type
  // Also: if no columns are configured, use all form fields
  useEffect(() => {
    if (formFields.length === 0) {
      // FormFields not loaded yet - wait
      return;
    }
    
    const crossRefFieldTypes = ['cross-reference', 'child-cross-reference'];
    
    // Determine base columns: use configured columns, or all form fields if none configured
    let baseColumns = configuredColumns.length > 0 
      ? configuredColumns 
      : formFields.map(f => f.id);
    
    if (isChildCrossReference) {
      // For child cross-reference: filter out cross-reference fields from display
      const filteredColumns = baseColumns.filter(fieldId => {
        const field = formFields.find(f => f.id === fieldId);
        if (!field) return false; // Field doesn't exist - filter it out
        return !crossRefFieldTypes.includes(field.field_type);
      });
      setVisibleColumns(filteredColumns);
    } else {
      // For regular cross-reference: filter out non-existent field IDs
      const filteredColumns = baseColumns.filter(fieldId => {
        const field = formFields.find(f => f.id === fieldId);
        return !!field; // Only keep fields that exist
      });
      setVisibleColumns(filteredColumns);
    }
  }, [isChildCrossReference, formFields, configuredColumns]);

  // Initialize selected records from value prop and auto-selected records (only once on mount)
  useEffect(() => {
    console.log('🚀 Initializing selected records from props:', {
      value,
      autoSelectedRecords
    });
    
    // Fetch full record data if value contains only submission_ref_ids
    const initializeRecords = async () => {
      let manuallySelectedRecords: SelectedRecord[] = [];
      
      if (value && Array.isArray(value) && value.length > 0) {
        // Check if value contains full objects or just ref IDs
        const firstItem = value[0];
        const isObject = typeof firstItem === 'object' && firstItem !== null;
        const hasFullData = isObject && 'id' in firstItem;
        const hasRefIdOnly = isObject && !('id' in firstItem) && 'submission_ref_id' in firstItem;
        
        if (hasFullData) {
          // Value already contains full record objects with id
          manuallySelectedRecords = value.map(item => ({
            id: item.id || item.recordId,
            submission_ref_id: item.submission_ref_id || item.refId,
            form_id: item.form_id || config.targetFormId,
            displayData: item.displayData || item
          }));
        } else if (hasRefIdOnly) {
          // Value contains objects with submission_ref_id but no id - need to fetch full data
          const refIds = value.map(item => item.submission_ref_id).filter(Boolean);
          if (refIds.length > 0 && config.targetFormId) {
            try {
              console.log('📥 Fetching records by submission_ref_id:', refIds);
              const { data: submissions, error } = await supabase
                .from('form_submissions')
                .select('id, submission_ref_id, submission_data')
                .eq('form_id', config.targetFormId)
                .in('submission_ref_id', refIds);
              
              if (error) throw error;
              
              manuallySelectedRecords = (submissions || []).map(sub => ({
                id: sub.id,
                submission_ref_id: sub.submission_ref_id || '',
                form_id: config.targetFormId,
                displayData: (sub.submission_data as Record<string, any>) || {}
              }));
              console.log('✅ Fetched full records:', manuallySelectedRecords.length);
            } catch (error) {
              console.error('Error fetching cross-reference records:', error);
            }
          }
        } else {
          // Value contains only submission_ref_ids (strings) - fetch full data
          const refIds = value.filter(id => typeof id === 'string' && id.trim());
          if (refIds.length > 0 && config.targetFormId) {
            try {
              const { data: submissions, error } = await supabase
                .from('form_submissions')
                .select('id, submission_ref_id, submission_data')
                .eq('form_id', config.targetFormId)
                .in('submission_ref_id', refIds);
              
              if (error) throw error;
              
              manuallySelectedRecords = (submissions || []).map(sub => ({
                id: sub.id,
                submission_ref_id: sub.submission_ref_id || '',
                form_id: config.targetFormId,
                displayData: (sub.submission_data as Record<string, any>) || {}
              }));
            } catch (error) {
              console.error('Error fetching cross-reference records:', error);
            }
          }
        }
      }

      // Combine manually selected and auto-selected records, avoiding duplicates
      const allRecords = [...manuallySelectedRecords];
      autoSelectedRecords.forEach(autoRecord => {
        const alreadyExists = allRecords.some(record => record.id === autoRecord.id);
        if (!alreadyExists) {
          allRecords.push(autoRecord);
        }
      });
      console.log('✅ Setting initial selected records:', allRecords);
      setSelectedRecords(allRecords);
    };
    
    initializeRecords();
  }, []); // Only run once on mount

  // Update selected records when autoSelectedRecords changes (but don't reset manually selected ones)
  useEffect(() => {
    if (autoSelectedRecords.length > 0) {
      console.log('🔄 Auto-selected records updated:', autoSelectedRecords);
      setSelectedRecords(prevSelected => {
        // Keep existing manually selected records
        const manuallySelected = prevSelected.filter(record => !autoSelectedRecords.some(autoRecord => autoRecord.id === record.id));

        // Add new auto-selected records
        const updatedRecords = [...manuallySelected, ...autoSelectedRecords];
        console.log('✅ Updated selected records with auto-selection:', updatedRecords);
        return updatedRecords;
      });
    }
  }, [autoSelectedRecords]);

  // Track if initial auto-selection has been done (to prevent re-selection on data changes)
  const [hasInitialAutoSelection, setHasInitialAutoSelection] = useState(false);

  // Auto-select records that match dynamic field mappings
  // This triggers ONLY in EDIT mode (existing submission) - NOT during new form creation
  useEffect(() => {
    // CRITICAL: Only auto-select when editing an existing submission
    // This prevents auto-selection while user is typing values in a new form
    if (!isEditing) {
      return;
    }

    // Only run for cross-reference fields with dynamic mappings configured
    if (!isCrossReference || !config.dynamicFieldMappings || config.dynamicFieldMappings.length === 0) {
      return;
    }

    // Only run if we have valid dynamic mapping filters (parent values are set)
    if (dynamicMappingFilters.length === 0) {
      return;
    }

    // Only run when data is loaded and not empty
    if (loading || data.length === 0) {
      return;
    }

    // CRITICAL: Only run auto-selection ONCE on initial load
    // This prevents re-selecting records when new ones are created by workflows
    if (hasInitialAutoSelection) {
      return;
    }

    console.log('🔗 Auto-selecting records based on dynamic field mappings (initial load):', {
      dynamicMappingFilters,
      dataCount: data.length
    });

    // Mark that initial auto-selection has been done
    setHasInitialAutoSelection(true);

    // All records that match the dynamic filters should be auto-selected
    const matchingRecords: SelectedRecord[] = data.map(record => {
      const configuredSaveFields = config.tableDisplayFields && config.tableDisplayFields.length > 0 
        ? config.tableDisplayFields 
        : (config.tableDisplayField ? [config.tableDisplayField] : []);
      const fieldsToSave = config.singleDisplayField && !configuredSaveFields.includes(config.singleDisplayField)
        ? [...configuredSaveFields, config.singleDisplayField]
        : configuredSaveFields;
      
      const displayData: Record<string, any> = {};
      fieldsToSave.forEach(fieldId => {
        displayData[fieldId] = record[fieldId];
      });

      return {
        id: record.id,
        submission_ref_id: record.submission_ref_id || `SUB-${record.id.slice(0, 8)}`,
        form_id: config.targetFormId,
        displayData
      };
    });

    if (matchingRecords.length > 0) {
      console.log('✅ Auto-selecting matching records:', matchingRecords.length);
      
      setSelectedRecords(prevSelected => {
        // Merge with existing selections, avoiding duplicates
        const existingIds = new Set(prevSelected.map(r => r.id));
        const newRecords = matchingRecords.filter(r => !existingIds.has(r.id));
        
        if (newRecords.length === 0) {
          return prevSelected; // No new records to add
        }

        const updatedRecords = [...prevSelected, ...newRecords];
        
        // Notify parent of the auto-selection
        if (onChange) {
          onChange(updatedRecords);
        }
        
        return updatedRecords;
      });
    }
  }, [data, loading, dynamicMappingFilters, isCrossReference, config.dynamicFieldMappings, config.targetFormId, config.tableDisplayFields, config.tableDisplayField, hasInitialAutoSelection, isEditing]);

  // Initialize modal selection state when modal opens
  const handleModalOpen = () => {
    console.log('🔍 Modal opening, initializing selection state with current selected records');
    const currentSelectedIds = selectedRecords.map(r => r.id);
    console.log('🔄 Setting modal selected IDs:', currentSelectedIds);
    setModalSelectedRecordIds(new Set(currentSelectedIds));
    setIsSelectionModalOpen(true);
  };

  useEffect(() => {
    if (disabled || !pendingAction) return;
    if (pendingAction === 'select') {
      handleModalOpen();
    } else if (pendingAction === 'create') {
      onCreateRecord?.();
    }
    onPendingActionHandled?.();
  }, [disabled, pendingAction]);

  const totalPages = Math.ceil(totalRecords / pageSize);
  const getFieldLabel = (fieldId: string) => {
    const field = formFields.find(f => f.id === fieldId);
    return field?.label || fieldId;
  };
  const handleSort = (fieldId: string) => {
    if (!config.enableSorting) return;
    setSortConditions(prev => {
      const existing = prev.find(s => s.field === fieldId);
      if (existing) {
        if (existing.direction === 'asc') {
          return prev.map(s => s.field === fieldId ? {
            ...s,
            direction: 'desc' as const
          } : s);
        } else {
          return prev.filter(s => s.field !== fieldId);
        }
      } else {
        return [...prev, {
          field: fieldId,
          direction: 'asc' as const
        }];
      }
    });
  };
  const handleSearch = (value: string) => {
    setSearchTerm(value);
    setCurrentPage(1);
  };
  const formatCellValue = (value: any, fieldType?: string) => {
    if (value === null || value === undefined || value === '' || value === '-') {
      return <span className="text-gray-400">-</span>;
    }
    if (fieldType === 'date' || fieldType === 'datetime') {
      try {
        return new Date(value).toLocaleDateString();
      } catch {
        return value;
      }
    }
    // Handle submission-access fields
    if (fieldType === 'submission-access' && typeof value === 'object' && value !== null) {
      const { users = [], groups = [] } = value;
      const displayItems: string[] = [];
      
      if (Array.isArray(users) && users.length > 0) {
        users.forEach((userId: string) => {
          displayItems.push(getUserDisplayName(userId));
        });
      }
      
      if (Array.isArray(groups) && groups.length > 0) {
        groups.forEach((groupId: string) => {
          displayItems.push(getGroupDisplayName(groupId));
        });
      }
      
      if (displayItems.length === 0) {
        return <span className="text-gray-400">-</span>;
      }
      
      return displayItems.join(', ');
    }
    // Handle cross-reference field values (arrays of objects with displayData or submission_ref_id)
    if ((fieldType === 'cross-reference' || fieldType === 'child-cross-reference') && Array.isArray(value)) {
      const displayValues = value.map(item => {
        if (typeof item === 'object' && item !== null) {
          // Try to get a readable display value
          if (item.displayData && typeof item.displayData === 'object') {
            const displayVals = Object.values(item.displayData).filter(v => v && typeof v !== 'object');
            if (displayVals.length > 0) {
              return displayVals.join(' ');
            }
          }
          // Fallback to submission_ref_id
          if (item.submission_ref_id) {
            return item.submission_ref_id;
          }
          // Last fallback to id
          if (item.id) {
            return item.id.slice(0, 8);
          }
        }
        return String(item);
      });
      return displayValues.filter(Boolean).join(', ') || <span className="text-gray-400">-</span>;
    }
    // Handle single object values
    if (typeof value === 'object' && value !== null) {
      if (value.submission_ref_id) {
        return value.submission_ref_id;
      }
      if (value.displayData) {
        const displayVals = Object.values(value.displayData).filter(v => v && typeof v !== 'object');
        return displayVals.length > 0 ? displayVals.join(' ') : '-';
      }
    }
    return String(value);
  };

  // Render a cell as a hyperlink to the record
  const renderCellWithHyperlink = (
    row: any, 
    fieldId: string, 
    fieldType?: string, 
    isHyperlink: boolean = false
  ) => {
    const value = fieldId === 'submission_ref_id' 
      ? (formatRecordRef(row.submission_ref_id) || `SUB-${row.id?.slice(0, 8)}`)
      : row[fieldId];
    const formattedValue = fieldId === 'submission_ref_id' 
      ? value 
      : formatCellValue(value, fieldType);

    if (isHyperlink && row.id) {
      return (
        <OpenLink to={`/submission/${row.id}`} className="font-mono text-sm">
          {formattedValue}
        </OpenLink>
      );
    }

    return formattedValue;
  };

  const getStatusBadge = (status: string) => {
    const statusColors: Record<string, string> = {
      'pending': 'bg-yellow-100 text-yellow-800',
      'approved': 'bg-green-100 text-green-800',
      'rejected': 'bg-red-100 text-red-800',
      'draft': 'bg-gray-100 text-gray-800'
    };
    return <Badge className={statusColors[status] || 'bg-gray-100 text-gray-800'}>
        {status}
      </Badge>;
  };
  const handleRecordSelection = (recordId: string, isSelected: boolean) => {
    console.log('🔍 handleRecordSelection called:', {
      recordId,
      isSelected,
      currentSelectedIds: Array.from(modalSelectedRecordIds)
    });
    const newSelectedIds = new Set(modalSelectedRecordIds);
    if (isSelected) {
      newSelectedIds.add(recordId);
      console.log('✅ Adding record to modal selection:', recordId, 'New set size:', newSelectedIds.size);
    } else {
      newSelectedIds.delete(recordId);
      console.log('❌ Removing record from modal selection:', recordId, 'New set size:', newSelectedIds.size);
    }
    console.log('🔄 Setting new modalSelectedRecordIds:', Array.from(newSelectedIds));
    setModalSelectedRecordIds(newSelectedIds);
  };
  const handleSelectAll = () => {
    const allRecordIds = data.map(record => record.id);
    console.log('🔍 handleSelectAll called:', {
      allRecordIds,
      dataLength: data.length
    });
    console.log('🔄 Setting modalSelectedRecordIds to all records:', allRecordIds);
    setModalSelectedRecordIds(new Set(allRecordIds));
  };
  const handleDeselectAll = () => {
    console.log('🔍 handleDeselectAll called');
    console.log('🔄 Setting modalSelectedRecordIds to empty set');
    setModalSelectedRecordIds(new Set());
  };
  const handleConfirmSelection = () => {
    console.log('🔍 Confirming selection:', Array.from(modalSelectedRecordIds));

    // Keep auto-selected records (they shouldn't be removed)
    const autoSelectedIds = autoSelectedRecords.map(r => r.id);
    const preservedAutoRecords = selectedRecords.filter(record => autoSelectedIds.includes(record.id));

    // Add newly selected records from modal
    const newRecordsFromModal = data.filter(record => modalSelectedRecordIds.has(record.id)).map(record => {
      const displayData: Record<string, any> = {};
      
      // Only include tableDisplayFields if configured (multiple selection)
      // This is what gets saved and returned in SQL queries
      const configuredSaveFields = config.tableDisplayFields && config.tableDisplayFields.length > 0 
        ? config.tableDisplayFields 
        : (config.tableDisplayField ? [config.tableDisplayField] : []);
      const fieldsToSave = config.singleDisplayField && !configuredSaveFields.includes(config.singleDisplayField)
        ? [...configuredSaveFields, config.singleDisplayField]
        : configuredSaveFields;
      
      fieldsToSave.forEach(fieldId => {
        displayData[fieldId] = record[fieldId];
      });
      
      return {
        id: record.id,
        submission_ref_id: record.submission_ref_id || `SUB-${record.id.slice(0, 8)}`,
        form_id: config.targetFormId,
        displayData
      };
    });

    // Combine preserved auto-selected and newly selected records
    const allSelectedRecords = [...preservedAutoRecords, ...newRecordsFromModal];
    console.log('✅ Final confirmed selection:', allSelectedRecords);
    setSelectedRecords(allSelectedRecords);
    setIsSelectionModalOpen(false);
    setSelectionExpanded(false);
    setColumnFilters({});

    // Call onChange with all selected records
    if (onChange) {
      onChange(allSelectedRecords);
    }
  };
  const handleRemoveSelectedRecord = (recordId: string) => {
    console.log('🗑️ Removing selected record:', recordId);
    const updatedRecords = selectedRecords.filter(record => record.id !== recordId);
    setSelectedRecords(updatedRecords);
    if (onChange) {
      onChange(updatedRecords);
    }
  };
  const formatRecordRef = (submissionRefId?: string) => (
    formatSubmissionRefId(
      submissionRefId,
      targetForm?.submission_prefix,
      targetForm?.name || config.targetFormName,
      targetForm?.reference_id,
    ) || submissionRefId || ''
  );
  const getDisplayValue = (record: SelectedRecord) => {
    // In the cross-reference field preview, ALWAYS show just the submission_ref_id (ID)
    // The tableDisplayFields are for Dynamic Tables/reports only, NOT for the preview badges
    return formatRecordRef(record.submission_ref_id);
  };

  const isSingleLayout = isCrossReference && config.selectionLayout === 'single';
  const singleFieldId = config.singleDisplayField || visibleColumns[0] || '';

  const formatPlainValue = (value: unknown, fieldType?: string) => {
    if (value === null || value === undefined || value === '' || value === '-') return '';
    if (fieldType === 'user-picker') {
      const ids = Array.isArray(value) ? value : [value];
      return ids.map((id) => getUserDisplayName(String(id))).filter(Boolean).join(', ');
    }
    if (fieldType === 'group-picker') return getGroupDisplayName(String(value));
    if (typeof value === 'object') return '';
    return String(value);
  };

  const getSingleFieldValue = (record: SelectedRecord) => {
    const row = data.find((item) => item.id === record.id);
    const field = formFields.find((item) => item.id === singleFieldId);
    const raw = row?.[singleFieldId] ?? record.displayData?.[singleFieldId];
    return formatPlainValue(raw, field?.field_type) || record.submission_ref_id || 'Selected record';
  };

  const updateColumnFilter = (fieldId: string, value: string) => {
    setColumnFilters((prev) => ({ ...prev, [fieldId]: value }));
    setCurrentPage(1);
  };

  const columnFilterRow = (
    columns: string[],
    leadingCells: number,
    filters: Record<string, string>,
    onFilterChange: (fieldId: string, value: string) => void
  ) => (
    <TableRow className="bg-teal-50/70 hover:bg-teal-50/70">
      {Array.from({ length: leadingCells }).map((_, index) => (
        <TableHead key={`lead-${index}`} className="py-2" />
      ))}
      <TableHead className="py-2">
        <Input
          value={filters.submission_ref_id || ''}
          onChange={(event) => onFilterChange('submission_ref_id', event.target.value)}
          placeholder="Filter"
          className="h-8 bg-white text-xs"
          onClick={(event) => event.stopPropagation()}
        />
      </TableHead>
      {columns.map((fieldId) => (
        <TableHead key={`filter-${fieldId}`} className="py-2">
          <Input
            value={filters[fieldId] || ''}
            onChange={(event) => onFilterChange(fieldId, event.target.value)}
            placeholder="Filter"
            className="h-8 bg-white text-xs"
            onClick={(event) => event.stopPropagation()}
          />
        </TableHead>
      ))}
    </TableRow>
  );

  const rowMatchesColumnFilters = (row: Record<string, any>, filters: Record<string, string>) => (
    Object.entries(filters).every(([field, value]) => {
      const query = value.trim().toLowerCase();
      if (!query) return true;
      const raw = field === 'submission_ref_id' ? formatRecordRef(row.submission_ref_id) : row[field];
      return String(raw ?? '').toLowerCase().includes(query);
    })
  );

  const selectedRows = selectedRecords.map((record) => {
    const loaded = data.find((item) => item.id === record.id);
    if (loaded) return loaded;
    return {
      id: record.id,
      submission_ref_id: record.submission_ref_id,
      form_id: record.form_id,
      ...record.displayData
    };
  });

  // Filter data to show only selected records in the main table for cross-reference
  const displayData = isCrossReference
    ? selectedRows.filter((row) => rowMatchesColumnFilters(row, selectedColumnFilters))
    : data;
  const selectedTableColumns = isSingleLayout ? [singleFieldId].filter(Boolean) : visibleColumns;
  const openSelectionDialog = () => {
    handleModalOpen();
  };
  if (!config.targetFormId) {
    return <Card className="w-full">
        <CardContent className="p-8 text-center">
          <Database className="h-12 w-12 text-gray-400 mx-auto mb-4 text-module-query" />
          <p className="text-gray-500">No target form configured</p>
        </CardContent>
      </Card>;
  }
  return <>
    {fieldExpanded && <div className="fixed inset-0 z-[60] bg-slate-900/40" onClick={() => setFieldExpanded(false)} />}
    <Card className={fieldExpanded ? "fixed inset-4 z-[70] flex flex-col overflow-hidden border-teal-200 shadow-2xl" : isCrossReference ? "w-full overflow-x-auto border-teal-200 shadow-sm" : "w-full"}>
      <CardHeader className={isCrossReference ? "bg-gradient-to-r from-teal-50 via-white to-cyan-50 pb-4" : "pb-4"}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex shrink-0 items-center gap-2">
            {(fieldType === 'cross-reference' || fieldType === 'child-cross-reference') ? <LinkIcon className="h-5 w-5 shrink-0 text-teal-600" /> : <Database className="h-5 w-5 text-module-query" />}
            <div className="flex flex-col">
              <CardTitle className={isCrossReference ? "whitespace-nowrap text-lg text-teal-950" : "text-lg"}>
                {targetForm?.name || config.targetFormName || 'Form Submissions'}
                {config.isParentReference && <Badge variant="secondary" className="ml-2">Parent</Badge>}
              </CardTitle>
              {targetForm?.reference_id && <FormReferenceTag referenceId={targetForm.reference_id} className="mt-1 w-fit shrink-0 whitespace-nowrap" />}
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Badge variant="outline">
              {isCrossReference ? selectedRecords.length : totalRecords} record{(isCrossReference ? selectedRecords.length : totalRecords) !== 1 ? 's' : ''}
            </Badge>
            {canCreateRecord && onCreateRecord && actionsAvailable && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (disabled) {
                    onRequestEdit?.('create');
                    return;
                  }
                  onCreateRecord();
                }}
                disabled={!disabled && createRecordDisabled}
              >
                <Plus className="h-4 w-4 mr-2 text-module-forms" />
                {createRecordLabel}
              </Button>
            )}
            {isCrossReference && actionsAvailable && <Dialog open={isSelectionModalOpen} onOpenChange={(open) => {
                  setIsSelectionModalOpen(open);
                  if (open) handleModalOpen();
                  if (!open) {
                    setSelectionExpanded(false);
                    setColumnFilters({});
                  }
                }}>
                <DialogTrigger asChild>
                  <Button
                    variant="default"
                    size="sm"
                    className="bg-teal-600 text-white hover:bg-teal-700"
                    onClick={(event) => {
                      if (disabled) {
                        event.preventDefault();
                        onRequestEdit?.('select');
                        return;
                      }
                      handleModalOpen();
                    }}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Select Records
                  </Button>
                </DialogTrigger>
                <DialogContent className={selectionExpanded ? "left-0 top-0 z-[80] flex h-screen max-h-screen w-screen max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden rounded-none" : "z-[80] max-w-4xl max-h-[80vh] overflow-hidden flex flex-col"}>
                  <DialogHeader>
                    <div className="flex items-center justify-between gap-3 pr-8">
                      <DialogTitle>Select Records from {targetForm?.name}</DialogTitle>
                      <Button type="button" variant="outline" size="sm" onClick={() => setSelectionExpanded((open) => !open)}>
                        {selectionExpanded ? <Minimize2 className="mr-2 h-4 w-4" /> : <Maximize2 className="mr-2 h-4 w-4" />}
                        {selectionExpanded ? 'Exit full page' : 'Expand'}
                      </Button>
                    </div>
                  </DialogHeader>
                  <div className="flex-1 overflow-hidden flex flex-col">
                    {/* Selection Controls */}
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={handleSelectAll} disabled={data.length === 0}>
                          Select All
                        </Button>
                        <Button variant="outline" size="sm" onClick={handleDeselectAll}>
                          Deselect All
                        </Button>
                        <Badge variant="secondary">
                          {modalSelectedRecordIds.size} selected
                        </Badge>
                      </div>
                      <Button onClick={handleConfirmSelection}>
                        Confirm Selection
                      </Button>
                    </div>

                    {/* Search and Filters */}
                    <div className="flex items-center gap-4 mb-4">
                      {config.enableSearch && <div className="relative flex-1 max-w-sm">
                          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                          <Input placeholder="Search submissions..." value={searchTerm} onChange={e => handleSearch(e.target.value)} className="pl-9" />
                        </div>}
                      
                      <OptimizedFilterControls activeFilters={activeFilters} setActiveFilters={setActiveFilters} formFields={formFields} displayColumns={isSingleLayout ? selectedTableColumns : visibleColumns} filterLogic={runtimeFilterLogic} onFilterLogicChange={setRuntimeFilterLogic} />
                    </div>

                    {/* Selection Table */}
                    <div className="border rounded-lg overflow-auto flex-1">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-12">
                              <Checkbox checked={data.length > 0 && modalSelectedRecordIds.size === data.length} onCheckedChange={checked => {
                            if (checked) {
                              handleSelectAll();
                            } else {
                              handleDeselectAll();
                            }
                          }} />
                            </TableHead>
                            <TableHead className="w-32">Ref ID</TableHead>
                            {(isSingleLayout ? [singleFieldId].filter(Boolean) : visibleColumns).map(fieldId => <TableHead key={fieldId} className={config.enableSorting ? "cursor-pointer hover:bg-gray-50" : ""} onClick={() => handleSort(fieldId)}>
                                <div className="flex items-center gap-2">
                                  {getFieldLabel(fieldId)}
                                  {config.enableSorting && getSortIcon(fieldId, sortConditions)}
                                </div>
                              </TableHead>)}
                          </TableRow>
                          {columnFilterRow(isSingleLayout ? [singleFieldId].filter(Boolean) : visibleColumns, 1, columnFilters, updateColumnFilter)}
                        </TableHeader>
                        <TableBody>
                          {loading ? <TableRow>
                              <TableCell colSpan={(isSingleLayout ? 1 : visibleColumns.length) + 2} className="text-center py-8">
                                <div className="flex items-center justify-center gap-2">
                                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-500"></div>
                                  Loading...
                                </div>
                              </TableCell>
                            </TableRow> : data.length === 0 ? <TableRow>
                              <TableCell colSpan={(isSingleLayout ? 1 : visibleColumns.length) + 2} className="text-center py-8 text-gray-500">
                                No submissions found
                              </TableCell>
                            </TableRow> : data.map((row, index) => <TableRow key={row.id || index}>
                                <TableCell>
                                  <Checkbox checked={modalSelectedRecordIds.has(row.id)} onCheckedChange={checked => handleRecordSelection(row.id, checked as boolean)} />
                                </TableCell>
                                <TableCell className="font-mono text-sm">
                                  <OpenLink to={`/submission/${row.id}`}>
                                    {formatRecordRef(row.submission_ref_id) || `SUB-${String(index + 1).padStart(3, '0')}`}
                                  </OpenLink>
                                </TableCell>
                                {(isSingleLayout ? [singleFieldId].filter(Boolean) : visibleColumns).map(fieldId => {
                          const field = formFields.find(f => f.id === fieldId);
                          return <TableCell key={fieldId}>
                                      {formatCellValue(row[fieldId], field?.field_type)}
                                    </TableCell>;
                        })}
                              </TableRow>)}
                        </TableBody>
                      </Table>
                    </div>

                    {/* Pagination */}
                    {totalPages > 1 && <div className="flex items-center justify-between mt-4">
                        <div className="text-sm text-gray-500">
                          Showing {(currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, totalRecords)} of {totalRecords} records
                        </div>
                        <div className="flex items-center gap-2">
                          <Button variant="outline" size="sm" onClick={() => setCurrentPage(Math.max(1, currentPage - 1))} disabled={currentPage === 1}>
                            <ChevronLeft className="h-4 w-4" />
                            Previous
                          </Button>
                          
                          <Select value={currentPage.toString()} onValueChange={value => setCurrentPage(parseInt(value))}>
                            <SelectTrigger className="w-20">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {Array.from({
                          length: totalPages
                        }, (_, i) => <SelectItem key={i + 1} value={(i + 1).toString()}>
                                  {i + 1}
                                </SelectItem>)}
                            </SelectContent>
                          </Select>
                          
                          <Button variant="outline" size="sm" onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))} disabled={currentPage === totalPages}>
                            Next
                            <ChevronRight className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>}
                  </div>
                </DialogContent>
              </Dialog>}
            {isCrossReference && (
              <Button type="button" variant="outline" size="sm" className="border-cyan-200 text-cyan-800" onClick={() => setFieldExpanded((open) => !open)}>
                {fieldExpanded ? <Minimize2 className="mr-2 h-4 w-4" /> : <Maximize2 className="mr-2 h-4 w-4" />}
                {fieldExpanded ? 'Exit full page' : 'Expand'}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={refetch} disabled={loading} className="h-8 w-8 p-0">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''} text-module-feeds`}/>
            </Button>
          </div>
        </div>
      </CardHeader>
      
      <CardContent className={fieldExpanded ? "flex-1 overflow-auto" : undefined}>
        {/* Error Display */}
        {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded text-red-700">
            <strong>Error:</strong> {error}
          </div>}

        {/* Applied Filters from Config */}
        {config.filters && config.filters.length > 0 && <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded">
            <div className="flex items-center gap-2 mb-2">
              <Badge variant="secondary">Pre-configured Filters</Badge>
            </div>
            <div className="flex flex-wrap gap-2">
              {config.filters.map((filter, index) => <Badge key={index} variant="outline" className="text-xs">
                  {getFieldLabel(filter.field)} {filter.operator} {filter.value}
                </Badge>)}
            </div>
          </div>}

        {/* Selected Records Display for Cross Reference */}
        {isCrossReference && selectedRecords.length > 0 && <div className="mb-4 rounded-lg border border-emerald-200 bg-gradient-to-r from-emerald-50 to-cyan-50 p-3">
            <div className="flex items-center gap-2 mb-2">
              <Badge variant="secondary" className="bg-emerald-100 text-emerald-800">Selected Records ({selectedRecords.length})</Badge>
              {autoSelectedRecords.length > 0 && <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700">
                  {autoSelectedRecords.length} Auto-selected
                </Badge>}
              {isAutoSelectionLoading && <Badge variant="outline" className="text-xs">
                  <div className="animate-spin rounded-full h-3 w-3 border-b-1 border-blue-500 mr-1"></div>
                  Loading auto-selection...
                </Badge>}
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedRecords.map(record => {
            const isAutoSelected = autoSelectedRecords.some(autoRecord => autoRecord.id === record.id);
            return <Badge key={record.id} variant="outline" className={`flex items-center gap-1 ${isAutoSelected ? 'bg-blue-50 border-blue-300 text-blue-700' : 'border-teal-200 bg-white text-teal-900'}`} title={isAutoSelected ? 'Auto-selected from parent form' : 'Manually selected'}>
                    {isAutoSelected && <span className="text-xs mr-1">🔗</span>}
                    {isSingleLayout ? getSingleFieldValue(record) : getDisplayValue(record)}
                    {!disabled && <Button variant="ghost" size="sm" className="h-4 w-4 p-0 ml-1 hover:bg-red-100" onClick={() => handleRemoveSelectedRecord(record.id)} title={isAutoSelected ? 'Remove auto-selected record' : 'Remove selected record'}>
                      <X className="h-3 w-3" />
                    </Button>}
                  </Badge>;
          })}
            </div>
          </div>}

        {isCrossReference && actionsAvailable && (
          <div className="mb-3 flex items-center justify-between gap-3">
            <Button
              type="button"
              size="sm"
              className="bg-cyan-600 text-white hover:bg-cyan-700"
              onClick={() => {
                if (disabled) {
                  onRequestEdit?.('select');
                  return;
                }
                openSelectionDialog();
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              Select Records
            </Button>
            <span className="text-xs text-muted-foreground">
              {isSingleLayout ? `Showing ${getFieldLabel(singleFieldId) || 'one field'}` : 'Selected records'}
            </span>
          </div>
        )}

        {/* Search and Controls - Only for non-cross-reference */}
        {!isCrossReference && <div className="flex items-center gap-4 mb-4">
            {config.enableSearch && <div className="relative flex-1 max-w-sm">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input placeholder="Search submissions..." value={searchTerm} onChange={e => handleSearch(e.target.value)} className="pl-9" />
              </div>}
            
            <OptimizedFilterControls activeFilters={activeFilters} setActiveFilters={setActiveFilters} formFields={formFields} displayColumns={displayColumns} filterLogic={runtimeFilterLogic} onFilterLogicChange={setRuntimeFilterLogic} />
          </div>}

        {/* Sort Display - Only for non-cross-reference */}
        {!isCrossReference && <SortControls sortConditions={sortConditions} setSortConditions={setSortConditions} formFields={formFields} displayColumns={displayColumns} />}

        {/* Data Table */}
        {isSingleLayout ? (
          <div className="mt-2 overflow-hidden rounded-lg border border-teal-200">
            <div className="flex items-center justify-between bg-teal-50 px-3 py-2">
              <span className="text-sm font-medium text-teal-900">{getFieldLabel(singleFieldId) || 'Selected record'}</span>
              <Input
                value={selectedColumnFilters[singleFieldId] || ''}
                onChange={(event) => setSelectedColumnFilters((prev) => ({ ...prev, [singleFieldId]: event.target.value }))}
                placeholder="Filter"
                className="h-8 w-40 bg-white text-xs"
              />
            </div>
            <div className="divide-y">
              {selectedRecords.length === 0 ? (
                <div className="px-3 py-8 text-center text-sm text-gray-500">No records selected</div>
              ) : displayData.length === 0 ? (
                <div className="px-3 py-8 text-center text-sm text-gray-500">No records match this filter</div>
              ) : displayData.map((row) => {
                const record = selectedRecords.find((item) => item.id === row.id);
                return (
                  <div key={row.id} className="flex items-center justify-between gap-3 bg-white px-3 py-2">
                    <OpenLink to={`/submission/${row.id}`} className="text-sm font-medium text-teal-900">
                      {record ? getSingleFieldValue(record) : formatCellValue(row[singleFieldId], formFields.find((field) => field.id === singleFieldId)?.field_type)}
                    </OpenLink>
                    {!disabled && (
                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => handleRemoveSelectedRecord(row.id)}>
                        <X className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
        <div className="border border-teal-100 rounded-lg overflow-x-auto mt-4">
          <Table>
            <TableHeader>
              <TableRow className="bg-teal-50/80">
                <TableHead className="w-32">Ref ID</TableHead>
                {visibleColumns.map(fieldId => <TableHead key={fieldId} className={config.enableSorting && !isCrossReference ? "cursor-pointer hover:bg-gray-50" : ""} onClick={() => !isCrossReference && handleSort(fieldId)}>
                    <div className="flex items-center gap-2">
                      {getFieldLabel(fieldId)}
                      {config.enableSorting && !isCrossReference && getSortIcon(fieldId, sortConditions)}
                    </div>
                  </TableHead>)}
                {!isCrossReference && <TableHead>Status</TableHead>}
                {!isCrossReference && <TableHead>Submitted</TableHead>}
              </TableRow>
              {isCrossReference && columnFilterRow(visibleColumns, 0, selectedColumnFilters, (fieldId, value) => setSelectedColumnFilters((prev) => ({ ...prev, [fieldId]: value })))}
            </TableHeader>
            <TableBody>
              {loading && !(isCrossReference && selectedRecords.length > 0) ? <TableRow>
                  <TableCell colSpan={visibleColumns.length + (isCrossReference ? 1 : 3)} className="text-center py-8">
                    <div className="flex items-center justify-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-500"></div>
                      Loading...
                    </div>
                  </TableCell>
                </TableRow> : displayData.length === 0 ? <TableRow>
                  <TableCell colSpan={visibleColumns.length + (isCrossReference ? 1 : 3)} className="text-center py-8 text-gray-500">
                    {error ? 'Error loading data' : isCrossReference ? (selectedRecords.length > 0 ? 'No records match this filter' : 'No records selected') : 'No submissions have been made yet!'}
                    {config.isParentReference && !error && !isCrossReference && <div className="text-sm mt-1">
                        Parent form records will appear here when available
                      </div>}
                  </TableCell>
                </TableRow> : displayData.map((row, index) => <TableRow key={row.id || index}>
                    <TableCell className="font-mono text-sm">
                      {renderCellWithHyperlink(
                        row, 
                        'submission_ref_id', 
                        undefined, 
                        true
                      )}
                    </TableCell>
                    {visibleColumns.map(fieldId => {
                const field = formFields.find(f => f.id === fieldId);
                const isHyperlink = config.hyperlinkField === fieldId;
                return <TableCell key={fieldId}>
                          {renderCellWithHyperlink(row, fieldId, field?.field_type, isHyperlink)}
                        </TableCell>;
              })}
                    {!isCrossReference && <TableCell>
                      {getStatusBadge(row.approval_status || 'pending')}
                    </TableCell>}
                    {!isCrossReference && <TableCell className="text-sm text-gray-500">
                      {row.submitted_at ? new Date(row.submitted_at).toLocaleDateString() : '-'}
                    </TableCell>}
                  </TableRow>)}
            </TableBody>
          </Table>
        </div>
        )}

        {/* Pagination for non-cross-reference only */}
        {!isCrossReference && totalPages > 1 && <div className="flex items-center justify-between mt-4">
            <div className="text-sm text-gray-500">
              Showing {(currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, totalRecords)} of {totalRecords} records
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setCurrentPage(Math.max(1, currentPage - 1))} disabled={currentPage === 1}>
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>
              
              <Select value={currentPage.toString()} onValueChange={value => setCurrentPage(parseInt(value))}>
                <SelectTrigger className="w-20">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({
                length: totalPages
              }, (_, i) => <SelectItem key={i + 1} value={(i + 1).toString()}>
                      {i + 1}
                    </SelectItem>)}
                </SelectContent>
              </Select>
              
              <Button variant="outline" size="sm" onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))} disabled={currentPage === totalPages}>
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>}
      </CardContent>
    </Card>
  </>;
}