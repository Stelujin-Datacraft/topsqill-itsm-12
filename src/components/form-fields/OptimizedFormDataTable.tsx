import React, { useState, useEffect, useMemo, useRef } from 'react';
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
import type { TypedConditionMetadata } from '@/types/formConditions';
import { useFormConditionContext } from './FormConditionContext';
import { conditionOperatorLabel } from '@/lib/form-conditions';
import { recordMatchesConfiguredFilters } from '@/lib/crossReferenceRecordFilters';
import { crossReferenceEvidence, crossReferenceGuidance, crossReferenceNote, getCrossReferenceResponse, type CrossReferenceResponseEditor } from '@/lib/crossReferenceResponse';
import { crossReferenceActionVisible } from '@/lib/crossReferenceActions';
import { questionnaireAnswerFieldAllowed, questionnaireGridOptionEnabled } from '@/lib/questionnaireGridOptions';
import { CrossReferenceGridAI } from './CrossReferenceGridAI';
import { CrossReferenceResponseCell } from './CrossReferenceResponseCell';
import { CrossReferenceRequiredCell } from './CrossReferenceRequiredCell';
import { CrossReferenceGridExtras } from './CrossReferenceGridExtras';
import { useProject } from '@/contexts/ProjectContext';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
interface FilterCondition extends TypedConditionMetadata {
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
  filters?: Array<TypedConditionMetadata & {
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
  showSelectRecords?: boolean;
  showCreateAndLink?: boolean;
  selectRecordsFilters?: FormDataTableConfig['filters'];
  createAndLinkFilters?: FormDataTableConfig['filters'];
  selectRecordsFilterLogic?: string;
  createAndLinkFilterLogic?: string;
  aiSummary?: boolean;
  aiAutofill?: boolean;
  showAnswer?: boolean;
  showGuidance?: boolean;
  showNotes?: boolean;
  showEvidence?: boolean;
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
  responseEditor?: CrossReferenceResponseEditor;
  onResponseSaved?: (id: string, values: Record<string, unknown>) => void;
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
  responseEditor,
  onResponseSaved,
}: OptimizedFormDataTableProps) {
  const actionsAvailable = !disabled || Boolean(onRequestEdit);
  const showSelectRecords = crossReferenceActionVisible(config.showSelectRecords, config.selectRecordsFilters, config.selectRecordsFilterLogic, currentFormData);
  const showCreateAndLink = crossReferenceActionVisible(config.showCreateAndLink, config.createAndLinkFilters, config.createAndLinkFilterLogic, currentFormData);
  const conditionContext = useFormConditionContext();
  const { currentProject } = useProject();
  const { hasPermission, isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl(currentProject?.id);
  const { effectiveRole } = useEffectiveUser();
  const canSeeAdminFields = isOrgAdmin || isProjectAdmin || effectiveRole === 'admin';
  const hideRecordLinks = Boolean(responseEditor && !canSeeAdminFields);
  const canEditResponses = Boolean(responseEditor && hasPermission('forms', 'update', config.targetFormId));
  const showAnswer = Boolean(responseEditor && questionnaireGridOptionEnabled(config.showAnswer));
  const showGuidance = questionnaireGridOptionEnabled(config.showGuidance);
  const showNotes = questionnaireGridOptionEnabled(config.showNotes);
  const showEvidence = questionnaireGridOptionEnabled(config.showEvidence);
  const showAnswerIcons = Boolean(responseEditor && (showGuidance || showNotes || showEvidence));
  const presentedAnswerFieldIds = new Set(responseEditor ? [
    ...Object.values(responseEditor.answerFieldIds || {}),
    ...(showGuidance && responseEditor.guidanceFieldId ? [responseEditor.guidanceFieldId] : []),
    ...(showNotes && responseEditor.notesFieldId ? [responseEditor.notesFieldId] : []),
    ...(showEvidence && responseEditor.evidenceFieldId ? [responseEditor.evidenceFieldId] : []),
  ] : []);
  const { getUserDisplayName, getGroupDisplayName } = useUsersAndGroups();
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [activeFilters, setActiveFilters] = useState<FilterCondition[]>([]);
  const [runtimeFilterLogic, setRuntimeFilterLogic] = useState('');
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const [sortConditions, setSortConditions] = useState<SortCondition[]>([]);
  const [isSelectionModalOpen, setIsSelectionModalOpen] = useState(false);
  const [selectionExpanded, setSelectionExpanded] = useState(false);
  const [fieldExpanded, setFieldExpanded] = useState(false);
  const showExpanded = fieldExpanded;
  const [selectionFiltersOpen, setSelectionFiltersOpen] = useState(false);
  const [selectionDialogWidth, setSelectionDialogWidth] = useState<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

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
    ...(filter.typed ? {
      typed: true,
      fieldType: filter.fieldType,
      valueTo: filter.valueTo,
      compareToField: filter.compareToField,
      compareToFieldTo: filter.compareToFieldTo,
      timezone: filter.timezone,
    } : {}),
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
    pageSize,
    currentFormData: Object.keys(currentFormData).length ? currentFormData : (conditionContext.formData || currentFormData),
    currentSubmissionId: conditionContext.submissionId,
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

    // Required is stored on the answer for submit checks. The answering grid does not show it.
    // Selected answer fields are shown in the Answer column, using the field that matches Response Type.
    const answeringColumns = baseColumns.filter(fieldId => {
      if (responseEditor?.requiredQuestionFieldId === fieldId) return false;
      if (responseEditor && presentedAnswerFieldIds.has(fieldId)) return false;
      return true;
    });
    
    if (isChildCrossReference) {
      // For child cross-reference: filter out cross-reference fields from display
      const filteredColumns = answeringColumns.filter(fieldId => {
        const field = formFields.find(f => f.id === fieldId);
        if (!field) return false; // Field doesn't exist - filter it out
        return !crossRefFieldTypes.includes(field.field_type);
      });
      setVisibleColumns(filteredColumns);
    } else {
      // For regular cross-reference: filter out non-existent field IDs
      const filteredColumns = answeringColumns.filter(fieldId => {
        const field = formFields.find(f => f.id === fieldId);
        return !!field; // Only keep fields that exist
      });
      setVisibleColumns(filteredColumns);
    }
  }, [isChildCrossReference, formFields, configuredColumns, responseEditor, config.showAnswer, config.showGuidance, config.showNotes, config.showEvidence]);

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
  const measureSelectionDialogWidth = () => {
    const cardWidth = cardRef.current?.getBoundingClientRect().width ?? 0;
    const maxWidth = Math.max(320, window.innerWidth - 32);
    const nextWidth = Math.round(Math.min(Math.max(cardWidth, 0), maxWidth));
    setSelectionDialogWidth(nextWidth > 0 ? nextWidth : null);
  };

  const handleModalOpen = () => {
    console.log('🔍 Modal opening, initializing selection state with current selected records');
    const currentSelectedIds = selectedRecords.map(r => r.id);
    console.log('🔄 Setting modal selected IDs:', currentSelectedIds);
    setModalSelectedRecordIds(new Set(currentSelectedIds));
    measureSelectionDialogWidth();
    setIsSelectionModalOpen(true);
  };

  useEffect(() => {
    if (!isSelectionModalOpen || selectionExpanded) return;
    const onResize = () => measureSelectionDialogWidth();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isSelectionModalOpen, selectionExpanded]);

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
  const formatCellValue = (value: any, fieldType?: string, rawOptions?: unknown) => {
    const options = Array.isArray(rawOptions) ? rawOptions : typeof rawOptions === 'string' ? (() => { try { const parsed = JSON.parse(rawOptions); return Array.isArray(parsed) ? parsed : []; } catch { return []; } })() : [];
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
    if ((fieldType === 'select' || fieldType === 'radio' || fieldType === 'dropdown') && options?.length) {
      const match = options.find((option) => option.value === String(value)) || options.find((option) => option.label === String(value));
      if (match?.label) return match.label;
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
    isHyperlink: boolean = false,
    options?: Array<{ value?: string; label?: string }>,
  ) => {
    const value = fieldId === 'submission_ref_id' 
      ? (formatRecordRef(row.submission_ref_id) || `SUB-${row.id?.slice(0, 8)}`)
      : row[fieldId];
    const formattedValue = fieldId === 'submission_ref_id' 
      ? value 
      : formatCellValue(value, fieldType, options);

    if (isHyperlink && row.id && !hideRecordLinks) {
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
  const isSingleLayout = isCrossReference && config.selectionLayout === 'single' && !responseEditor;
  const singleFieldId = config.singleDisplayField || visibleColumns[0] || '';

  const formatPlainValue = (value: unknown, fieldType?: string, options?: Array<{ value?: string; label?: string }>) => {
    if (value === null || value === undefined || value === '' || value === '-') return '';
    if (fieldType === 'user-picker') {
      const ids = Array.isArray(value) ? value : [value];
      return ids.map((id) => getUserDisplayName(String(id))).filter(Boolean).join(', ');
    }
    if (fieldType === 'group-picker') return getGroupDisplayName(String(value));
    if (typeof value === 'object') return '';
    if ((fieldType === 'select' || fieldType === 'radio' || fieldType === 'dropdown') && options?.length) {
      const match = options.find((option) => option.value === String(value)) || options.find((option) => option.label === String(value));
      if (match?.label) return match.label;
    }
    return String(value);
  };

  const getSingleFieldValue = (record: SelectedRecord) => {
    const row = data.find((item) => item.id === record.id);
    const field = formFields.find((item) => item.id === singleFieldId);
    const raw = row?.[singleFieldId] ?? record.displayData?.[singleFieldId];
    return formatPlainValue(raw, field?.field_type, Array.isArray(field?.options) ? field.options : undefined) || record.submission_ref_id || 'Selected record';
  };

  const updateColumnFilter = (fieldId: string, value: string) => {
    setColumnFilters((prev) => ({ ...prev, [fieldId]: value }));
    setCurrentPage(1);
  };

  const columnSize = (label: string) => {
    const chars = Math.max(label.trim().length, 8);
    return {
      input: { width: `${chars}ch`, minWidth: `${chars}ch` } as React.CSSProperties
    };
  };
  const packedColumn = "w-px whitespace-nowrap px-3 py-1.5";
  const fillColumn = "w-full p-0";

  const columnFilterRow = (
    columns: string[],
    leadingCells: number,
    filters: Record<string, string>,
    onFilterChange: (fieldId: string, value: string) => void
  ) => (
    <TableRow className="bg-primary/[0.06] hover:bg-primary/[0.06]">
      {Array.from({ length: leadingCells }).map((_, index) => (
        <TableHead key={`lead-${index}`} className="w-px bg-primary/[0.06] py-2" />
      ))}
      <TableHead className={`${packedColumn} bg-primary/[0.06]`}>
        <Input
          value={filters.submission_ref_id || ''}
          onChange={(event) => onFilterChange('submission_ref_id', event.target.value)}
          aria-label="Ref ID"
          className="h-8 border-primary/20 bg-background text-sm normal-case tracking-normal"
          style={columnSize('Ref ID').input}
          onClick={(event) => event.stopPropagation()}
        />
      </TableHead>
      {columns.map((fieldId) => {
        const label = getFieldLabel(fieldId);
        const size = columnSize(label);
        return (
          <TableHead key={`filter-${fieldId}`} className={`${packedColumn} bg-primary/[0.06]`}>
            <Input
              value={filters[fieldId] || ''}
              onChange={(event) => onFilterChange(fieldId, event.target.value)}
              aria-label={label}
              className="h-8 border-primary/20 bg-background text-sm normal-case tracking-normal"
              style={size.input}
              onClick={(event) => event.stopPropagation()}
            />
          </TableHead>
        );
      })}
      <TableHead className={`${fillColumn} bg-primary/[0.06]`} />
    </TableRow>
  );

  const selectedRows = (responseEditor ? autoSelectedRecords : selectedRecords).map((record) => {
    // The response grid uses the live, reverse-linked answers, not saved selections
    // or the independently paginated list used by the record picker.
    const loaded = !responseEditor && data.find((item) => item.id === record.id);
    if (loaded) return loaded;
    return {
      id: record.id,
      submission_ref_id: record.submission_ref_id,
      form_id: record.form_id,
      ...record.displayData
    };
  });

  // Child cross-references list related records. A filter saved on the field narrows that list.
  const visibleSelectedRows = isChildCrossReference
    ? selectedRows.filter((row) => recordMatchesConfiguredFilters(row, config.filters, config.filterLogic, Object.keys(currentFormData).length ? currentFormData : conditionContext.formData))
    : selectedRows;
  const isCompactCrossRef = isSingleLayout;
  const compactSelectionLabel = (() => {
    if (!isCompactCrossRef || visibleSelectedRows.length === 0) return 'Select records...';
    if (visibleSelectedRows.length <= 2) {
      return visibleSelectedRows
        .map((row) => {
          const record = selectedRecords.find((item) => item.id === row.id);
          if (record) return getSingleFieldValue(record);
          const field = formFields.find((item) => item.id === singleFieldId);
          return formatPlainValue(row[singleFieldId], field?.field_type, Array.isArray(field?.options) ? field.options : undefined) || formatRecordRef(row.submission_ref_id);
        })
        .join(', ');
    }
    return `${visibleSelectedRows.length} selected`;
  })();
  const openSelectionModal = () => {
    if (disabled) {
      onRequestEdit?.('select');
      return;
    }
    handleModalOpen();
    setIsSelectionModalOpen(true);
  };
  // Filter data to show only selected records in the main table for cross-reference
  const displayData = isCrossReference ? visibleSelectedRows : data;
  const shownRecordCount = isCrossReference ? displayData.length : totalRecords;
  const selectedTableColumns = isSingleLayout ? [singleFieldId].filter(Boolean) : visibleColumns;
  if (!config.targetFormId) {
    return <Card className="w-full">
        <CardContent className="p-8 text-center">
          <Database className="h-12 w-12 text-gray-400 mx-auto mb-4 text-module-query" />
          <p className="text-gray-500">No target form configured</p>
        </CardContent>
      </Card>;
  }
  return <>
    {showExpanded && <div className="fixed inset-0 z-[60] bg-slate-900/40" onClick={() => setFieldExpanded(false)} />}
    <Card ref={cardRef} className={showExpanded ? "fixed inset-4 z-[70] flex flex-col overflow-hidden border-primary/30 bg-primary/[0.04] shadow-2xl" : isCompactCrossRef ? "w-full border-0 bg-transparent shadow-none" : isCrossReference ? `${isSingleLayout || responseEditor ? "w-full min-w-0 overflow-hidden" : "w-max min-w-full overflow-visible"} border-primary/25 border-l-4 border-l-primary bg-primary/[0.04] shadow-sm` : "w-full"}>
      {!isCompactCrossRef && <CardHeader className={isCrossReference ? "bg-primary/10 px-3 py-3 sm:px-4 sm:py-3" : "pb-4"}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex shrink-0 items-center gap-2">
            {(fieldType === 'cross-reference' || fieldType === 'child-cross-reference') ? <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"><LinkIcon className="h-4 w-4" /></span> : <Database className="h-5 w-5 text-module-query" />}
            <div className="flex flex-col">
              <CardTitle className={isCrossReference ? "whitespace-nowrap text-base text-foreground" : "text-lg"}>
                {targetForm?.name || config.targetFormName || 'Form Submissions'}
                {config.isParentReference && <Badge variant="secondary" className="ml-2">Parent</Badge>}
              </CardTitle>
              {targetForm?.reference_id && <FormReferenceTag referenceId={targetForm.reference_id} className="mt-1 w-fit shrink-0 whitespace-nowrap" />}
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Badge variant="outline" className={isCrossReference ? "border-primary/30 bg-primary/10 text-primary" : undefined}>
              {shownRecordCount} record{shownRecordCount !== 1 ? 's' : ''}
            </Badge>
            {config.aiSummary || config.aiAutofill ? <CrossReferenceGridAI
              formName={targetForm?.name || config.targetFormName || 'Questions'}
              rows={displayData}
              responseEditor={responseEditor}
              targetFormId={config.targetFormId}
              showSummary={Boolean(config.aiSummary)}
              showAutofill={Boolean(config.aiAutofill)}
              canEdit={canEditResponses}
              onSaved={onResponseSaved}
            /> : null}
            {canCreateRecord && onCreateRecord && actionsAvailable && showCreateAndLink && (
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
            {isCrossReference && !isCompactCrossRef && (
              <Button type="button" variant="outline" size="sm" onClick={() => setFieldExpanded((open) => !open)}>
                {fieldExpanded ? <Minimize2 className="mr-2 h-4 w-4" /> : <Maximize2 className="mr-2 h-4 w-4" />}
                {fieldExpanded ? 'Exit full page' : 'Expand'}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={refetch} disabled={loading} className="h-8 w-8 p-0">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''} text-module-feeds`}/>
            </Button>
          </div>
        </div>
      </CardHeader>}
      {isCrossReference && actionsAvailable && showSelectRecords && <Dialog open={isSelectionModalOpen} onOpenChange={(open) => {
                  setIsSelectionModalOpen(open);
                  if (open) handleModalOpen();
                  if (!open) {
                    setSelectionExpanded(false);
                    setSelectionFiltersOpen(false);
                    setColumnFilters({});
                  }
                }}>
                {!isCompactCrossRef && <DialogTrigger asChild>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={(event) => {
                      if (disabled) {
                        event.preventDefault();
                        onRequestEdit?.('select');
                        return;
                      }
                      handleModalOpen();
                    }}
                  >
                    <Search className="h-4 w-4 mr-2" />
                    Select Records
                  </Button>
                </DialogTrigger>}
                <DialogContent
                  className={selectionExpanded ? "left-0 top-0 z-[80] flex h-screen max-h-screen w-screen max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden rounded-none" : "z-[80] flex max-h-[92vh] max-w-[calc(100vw-2rem)] flex-col overflow-hidden"}
                  style={!selectionExpanded && selectionDialogWidth ? { width: selectionDialogWidth, minWidth: Math.min(selectionDialogWidth, Math.max(320, window.innerWidth - 32)) } : undefined}
                >
                  <DialogHeader className="rounded-md bg-primary/10 px-3 py-2">
                    <div className="flex items-center justify-between gap-3 pr-8">
                      <DialogTitle className="text-primary">Select Records from {targetForm?.name}</DialogTitle>
                      <Button type="button" variant="outline" size="sm" onClick={() => setSelectionExpanded((open) => !open)}>
                        {selectionExpanded ? <Minimize2 className="mr-2 h-4 w-4" /> : <Maximize2 className="mr-2 h-4 w-4" />}
                        {selectionExpanded ? 'Exit full page' : 'Expand'}
                      </Button>
                    </div>
                  </DialogHeader>
                  <div className="flex-1 overflow-hidden flex flex-col">
                    {/* Selection Controls */}
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={handleSelectAll} disabled={data.length === 0}>
                          Select All
                        </Button>
                        <Button variant="outline" size="sm" onClick={handleDeselectAll}>
                          Deselect All
                        </Button>
                        <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary">
                          {modalSelectedRecordIds.size} selected
                        </Badge>
                      </div>
                      <Button onClick={handleConfirmSelection}>
                        Confirm Selection
                      </Button>
                    </div>

                    {/* Search and Filters */}
                    <div className="mb-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                      {config.enableSearch && <div className="relative w-64 max-w-full">
                          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-primary" />
                          <Input placeholder="Search submissions..." value={searchTerm} onChange={e => handleSearch(e.target.value)} className="h-9 border-primary/20 pl-9" />
                        </div>}
                      <OptimizedFilterControls activeFilters={activeFilters} setActiveFilters={setActiveFilters} formFields={formFields} displayColumns={isSingleLayout ? selectedTableColumns : visibleColumns} filterLogic={runtimeFilterLogic} onFilterLogicChange={setRuntimeFilterLogic} onOpenChange={setSelectionFiltersOpen} />
                      </div>
                    </div>

                    {/* Selection Table */}
                    <div className="max-h-[min(28rem,60vh)] w-max min-w-full max-w-full overflow-auto rounded-lg border border-primary/20 bg-background">
                      <Table className="w-max min-w-full" wrapperClassName="w-max min-w-full">
                        <TableHeader>
                          <TableRow className="bg-primary/15">
                            <TableHead className="w-px bg-primary/15 px-3 py-1.5">
                              <Checkbox checked={data.length > 0 && modalSelectedRecordIds.size === data.length} onCheckedChange={checked => {
                            if (checked) {
                              handleSelectAll();
                            } else {
                              handleDeselectAll();
                            }
                          }} />
                            </TableHead>
                            <TableHead className={`${packedColumn} bg-primary/15 text-primary`}>Ref ID</TableHead>
                            {(isSingleLayout ? [singleFieldId].filter(Boolean) : visibleColumns).map((fieldId) => <TableHead key={fieldId} className={`${packedColumn} bg-primary/15 text-primary ${config.enableSorting ? "cursor-pointer hover:bg-primary/25" : ""}`} onClick={() => handleSort(fieldId)}>
                                <div className="flex items-center gap-2 whitespace-nowrap">
                                  {getFieldLabel(fieldId)}
                                  {config.enableSorting && getSortIcon(fieldId, sortConditions)}
                                </div>
                              </TableHead>)}
                            <TableHead className={`${fillColumn} bg-primary/15`} />
                          </TableRow>
                          {columnFilterRow(isSingleLayout ? [singleFieldId].filter(Boolean) : visibleColumns, 1, columnFilters, updateColumnFilter)}
                        </TableHeader>
                        <TableBody>
                          {loading ? <TableRow>
                              <TableCell colSpan={(isSingleLayout ? 1 : visibleColumns.length) + 3} className="px-3 py-4 text-center">
                                <div className="flex items-center justify-center gap-2">
                                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-500"></div>
                                  Loading...
                                </div>
                              </TableCell>
                            </TableRow> : data.length === 0 ? <TableRow>
                              <TableCell colSpan={(isSingleLayout ? 1 : visibleColumns.length) + 3} className="px-3 py-4 text-center text-gray-500">
                                No submissions found
                              </TableCell>
                            </TableRow> : data.map((row, index) => <TableRow key={row.id || index} className={modalSelectedRecordIds.has(row.id) ? "bg-primary/10" : "hover:bg-primary/5"}>
                                <TableCell className="w-px px-3 py-1.5">
                                  <Checkbox checked={modalSelectedRecordIds.has(row.id)} onCheckedChange={checked => handleRecordSelection(row.id, checked as boolean)} />
                                </TableCell>
                                <TableCell className={`${packedColumn} font-mono text-sm text-primary`}>
                                  <OpenLink to={`/submission/${row.id}`} className="inline-flex rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-medium text-primary">
                                    {formatRecordRef(row.submission_ref_id) || `SUB-${String(index + 1).padStart(3, '0')}`}
                                  </OpenLink>
                                </TableCell>
                                {(isSingleLayout ? [singleFieldId].filter(Boolean) : visibleColumns).map((fieldId) => {
                          const field = formFields.find(f => f.id === fieldId);
                          return <TableCell key={fieldId} className={packedColumn}>
                                      {formatCellValue(row[fieldId], field?.field_type, field?.options)}
                                    </TableCell>;
                        })}
                                <TableCell className={fillColumn} />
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
      
      <CardContent className={showExpanded ? "flex-1 overflow-auto" : isCompactCrossRef ? "p-0" : isCrossReference ? "px-3 pb-3 pt-2 sm:px-4 sm:pb-3" : undefined}>
        {isCompactCrossRef && (
          <div className="space-y-2">
            <div className="flex h-10 w-full items-center gap-0.5 rounded-md border border-input bg-background px-2">
              <span className={`min-w-0 flex-1 truncate text-sm ${visibleSelectedRows.length === 0 ? 'text-muted-foreground' : ''}`}>
                {compactSelectionLabel}
              </span>
              {showSelectRecords && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  title="Select records"
                  aria-label="Select records"
                  onClick={openSelectionModal}
                >
                  <Search className="h-4 w-4 text-muted-foreground" />
                </Button>
              )}
              {canCreateRecord && onCreateRecord && actionsAvailable && showCreateAndLink && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  title={createRecordLabel}
                  aria-label={createRecordLabel}
                  onClick={() => {
                    if (disabled) {
                      onRequestEdit?.('create');
                      return;
                    }
                    onCreateRecord();
                  }}
                  disabled={!disabled && createRecordDisabled}
                >
                  <Plus className="h-4 w-4 text-module-forms" />
                </Button>
              )}
            </div>
            {!responseEditor && isCrossReference && (autoSelectedRecords.length > 0 || isAutoSelectionLoading) && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {autoSelectedRecords.length > 0 && <span>{autoSelectedRecords.length} auto-selected</span>}
                {isAutoSelectionLoading && <span>Loading auto-selection…</span>}
              </div>
            )}
          </div>
        )}
        {/* Error Display */}
        {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded text-red-700">
            <strong>Error:</strong> {error}
          </div>}

        {/* Applied Filters from Config. Questionnaire grids are already narrowed to the page category. */}
        {!isCompactCrossRef && !responseEditor && config.filters && config.filters.length > 0 && <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded">
            <div className="flex items-center gap-2 mb-2">
              <Badge variant="secondary">Pre-configured Filters</Badge>
            </div>
            <div className="flex flex-wrap gap-2">
              {config.filters.map((filter, index) => <Badge key={index} variant="outline" className="text-xs">
                  {getFieldLabel(filter.field)} {filter.typed ? conditionOperatorLabel(filter.operator) : filter.operator} {filter.typed && filter.compareToField ? (conditionContext.fields?.find(f => f.id === filter.compareToField)?.label || filter.compareToField) : filter.value}{filter.typed && filter.valueTo ? ` – ${filter.valueTo}` : ''}
                </Badge>)}
            </div>
          </div>}

        {!isCompactCrossRef && !responseEditor && isCrossReference && (autoSelectedRecords.length > 0 || isAutoSelectionLoading) && <div className="mb-2 flex flex-wrap items-center gap-2">
              {autoSelectedRecords.length > 0 && <Badge variant="outline" className="border-primary/30 bg-primary/10 text-xs text-primary">
                  {autoSelectedRecords.length} Auto-selected
                </Badge>}
              {isAutoSelectionLoading && <Badge variant="outline" className="text-xs">
                  <div className="mr-1 h-3 w-3 animate-spin rounded-full border-b-1 border-primary"></div>
                  Loading auto-selection...
                </Badge>}
          </div>}

        {/* Search and Controls - Only for non-cross-reference */}
        {!isCrossReference && <div className="mb-4 space-y-3">
            {config.enableSearch && <div className="relative max-w-sm">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input placeholder="Search submissions..." value={searchTerm} onChange={e => handleSearch(e.target.value)} className="pl-9" />
              </div>}
            <OptimizedFilterControls activeFilters={activeFilters} setActiveFilters={setActiveFilters} formFields={formFields} displayColumns={displayColumns} filterLogic={runtimeFilterLogic} onFilterLogicChange={setRuntimeFilterLogic} />
          </div>}

        {/* Sort Display - Only for non-cross-reference */}
        {!isCrossReference && <SortControls sortConditions={sortConditions} setSortConditions={setSortConditions} formFields={formFields} displayColumns={displayColumns} />}

        {/* Data Table */}
        {isSingleLayout ? (
          <div className={`overflow-hidden rounded-md border border-input ${isCompactCrossRef ? 'mt-2' : 'rounded-lg border-primary/20'}`}>
            {!isCompactCrossRef && (
              <div className="flex items-center justify-between bg-primary/10 px-3 py-1.5">
                <span className="text-sm font-medium text-foreground">{getFieldLabel(singleFieldId) || 'Selected record'}</span>
              </div>
            )}
            <div className="divide-y max-h-56 overflow-y-auto">
              {displayData.length === 0 ? (
                !isCompactCrossRef ? <div className="px-3 py-3 text-center text-sm text-gray-500">No records selected</div> : null
              ) : displayData.map((row) => {
                const record = selectedRecords.find((item) => item.id === row.id);
                return (
                  <div key={row.id} className="flex items-center justify-between gap-3 bg-background px-3 py-2">
                    <OpenLink to={`/submission/${row.id}`} className="text-sm font-medium text-foreground">
                      {record ? getSingleFieldValue(record) : formatCellValue(row[singleFieldId], formFields.find((field) => field.id === singleFieldId)?.field_type, formFields.find((field) => field.id === singleFieldId)?.options)}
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
        <div className={responseEditor ? "w-full overflow-x-auto rounded-lg border border-primary/20 bg-background" : isCrossReference ? "w-max min-w-full overflow-x-auto rounded-lg border border-primary/20 bg-background" : "mt-4 overflow-x-auto rounded-lg border border-border"}>
          <Table className={responseEditor ? "w-full table-fixed" : isCrossReference ? "w-max min-w-full" : undefined} wrapperClassName={responseEditor ? "w-full" : isCrossReference ? "w-max min-w-full" : undefined}>
            <TableHeader>
              <TableRow className={isCrossReference ? "bg-primary/15" : "bg-primary/5"}>
                <TableHead className={responseEditor ? "w-[7.5rem] whitespace-nowrap px-2 py-1.5 text-primary" : isCrossReference ? `${packedColumn} text-primary` : "w-32"}>Ref ID</TableHead>
                {visibleColumns.map((fieldId) => <TableHead key={fieldId} className={`${responseEditor ? `${fieldId === responseEditor.questionFieldId ? "w-[26%] px-2 py-1.5" : fieldId === responseEditor.requiredQuestionFieldId ? "w-[6.75rem] px-2 py-1.5" : "w-[6.25rem] px-2 py-1.5"} text-primary` : isCrossReference ? `${packedColumn} text-primary` : ""} ${config.enableSorting && !isCrossReference ? "cursor-pointer hover:bg-gray-50" : ""}`} onClick={() => !isCrossReference && handleSort(fieldId)}>
                    <div className="flex items-center gap-2">
                      {getFieldLabel(fieldId)}
                      {config.enableSorting && !isCrossReference && getSortIcon(fieldId, sortConditions)}
                    </div>
                  </TableHead>)}
                {(showAnswer || showAnswerIcons) && <TableHead className="px-3 py-1.5 text-primary">{showAnswer ? 'Answer' : <span className="sr-only">Answer details</span>}</TableHead>}
                {isCrossReference && !disabled && <TableHead className="w-px px-2 py-1.5"><span className="sr-only">Remove</span></TableHead>}
                {isCrossReference && !responseEditor && <TableHead className={fillColumn} />}
                {!isCrossReference && <TableHead>Status</TableHead>}
                {!isCrossReference && <TableHead>Submitted</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(responseEditor ? isAutoSelectionLoading && displayData.length === 0 : loading && !(isCrossReference && selectedRecords.length > 0)) ? <TableRow>
                  <TableCell colSpan={visibleColumns.length + (showAnswer || showAnswerIcons ? 1 : 0) + (isCrossReference ? (disabled ? 2 : 3) : 3)} className={isCrossReference ? "px-3 py-3 text-left" : "py-8 text-center"}>
                    <div className={`flex items-center gap-2 ${isCrossReference ? "justify-start" : "justify-center"}`}>
                      <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary"></div>
                      Loading...
                    </div>
                  </TableCell>
                </TableRow> : displayData.length === 0 ? <TableRow>
                  <TableCell colSpan={visibleColumns.length + (showAnswer || showAnswerIcons ? 1 : 0) + (isCrossReference ? (disabled ? 2 : 3) : 3)} className={isCrossReference ? "px-3 py-3 text-left text-gray-500" : "py-8 text-center text-gray-500"}>
                    {error ? 'Error loading data' : isCrossReference ? 'No records selected' : 'No submissions have been made yet!'}
                    {config.isParentReference && !error && !isCrossReference && <div className="mt-1 text-sm">
                        Parent form records will appear here when available
                      </div>}
                  </TableCell>
                  </TableRow> : displayData.map((row, index) => <TableRow key={row.id || index} className={isCrossReference ? "bg-background hover:bg-primary/5" : undefined}>
                    <TableCell className={responseEditor ? "w-[7.5rem] whitespace-nowrap px-2 py-1.5 font-mono text-sm text-primary" : isCrossReference ? `${packedColumn} font-mono text-sm text-primary` : "font-mono text-sm"}>
                      {isCrossReference ? <span className={`inline-flex rounded-md px-2 py-0.5 font-mono text-xs font-medium ${hideRecordLinks ? 'bg-muted text-foreground' : 'bg-primary/10 text-primary'}`}>{renderCellWithHyperlink(
                        row, 
                        'submission_ref_id', 
                        undefined, 
                        true
                      )}</span> : renderCellWithHyperlink(
                        row, 
                        'submission_ref_id', 
                        undefined, 
                        true
                      )}
                    </TableCell>
                    {visibleColumns.map((fieldId) => {
                const field = formFields.find(f => f.id === fieldId);
                const isHyperlink = config.hyperlinkField === fieldId;
                const requiredFieldId = responseEditor?.requiredQuestionFieldId;
                const requiredValue = requiredFieldId ? String(row[requiredFieldId] ?? '').trim() : '';
                return <TableCell key={fieldId} className={fieldId === responseEditor?.questionFieldId ? "w-[26%] whitespace-normal break-words px-2 py-1.5" : fieldId === responseEditor?.requiredQuestionFieldId ? "w-[6.75rem] whitespace-nowrap px-2 py-1.5" : responseEditor ? "w-[6.25rem] whitespace-nowrap px-2 py-1.5" : isCrossReference ? packedColumn : undefined}>
                          {responseEditor && requiredFieldId === fieldId ? (
                            <CrossReferenceRequiredCell
                              recordId={row.id}
                              formId={config.targetFormId}
                              fieldId={requiredFieldId}
                              value={requiredValue}
                              label={`Required for ${String(row[responseEditor.questionFieldId] || row.submission_ref_id || 'question')}`}
                              editable={canSeeAdminFields && canEditResponses}
                              onSaved={(id, values) => onResponseSaved?.(id, values)}
                            />
                          ) : renderCellWithHyperlink(row, fieldId, field?.field_type, isHyperlink, Array.isArray(field?.options) ? field.options : undefined)}
                        </TableCell>;
              })}
                    {(showAnswer || showAnswerIcons) && responseEditor && (() => {
                      const { fieldId, value, control, choices } = getCrossReferenceResponse(responseEditor, row);
                      const question = String(row[responseEditor.questionFieldId] || '');
                      const field = formFields.find((item) => item.id === fieldId);
                      const answerAllowed = questionnaireAnswerFieldAllowed(configuredColumns, responseEditor.answerFieldIds, fieldId);
                      return <TableCell className="px-2 py-1.5 align-middle">
                        {showAnswer && !answerAllowed && !showAnswerIcons ? '—' : <div className="flex flex-wrap items-start gap-1">
                          {showAnswer && !answerAllowed && <span className="text-muted-foreground">—</span>}
                          {showAnswer && answerAllowed && fieldId && <div className="min-w-[6.5rem] flex-1">
                            <span className="mb-0.5 block text-xs text-muted-foreground">{field?.label || 'Answer'}</span>
                            <CrossReferenceResponseCell
                              recordId={row.id}
                              formId={config.targetFormId}
                              fieldId={fieldId}
                              value={value}
                              control={control}
                              options={choices.length > 0 ? choices : field?.options}
                              label={`${field?.label || 'Answer'} for ${question || row.submission_ref_id}`}
                              disabled={!canEditResponses}
                              onSaved={(id, values) => onResponseSaved?.(id, values)}
                              scoreEditor={responseEditor}
                            />
                          </div>}
                          {showAnswerIcons && <div className="ml-auto flex shrink-0 pt-0.5">
                          <CrossReferenceGridExtras
                            recordId={row.id}
                            formId={config.targetFormId}
                            question={question || String(row.submission_ref_id || '')}
                            guidance={showGuidance ? crossReferenceGuidance(responseEditor, row) : ''}
                            note={crossReferenceNote(responseEditor, row)}
                            evidence={crossReferenceEvidence(responseEditor, row)}
                            editor={responseEditor}
                            showNotes={showNotes}
                            showEvidence={showEvidence}
                            disabled={!canEditResponses}
                            onSaved={onResponseSaved}
                          />
                          </div>}
                        </div>}
                      </TableCell>;
                    })()}
                    {isCrossReference && !disabled && <TableCell className="w-px px-2 py-1.5">
                      <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-primary hover:bg-primary/10" onClick={() => handleRemoveSelectedRecord(row.id)} title="Remove selected record">
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>}
                    {isCrossReference && !responseEditor && <TableCell className={fillColumn} />}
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