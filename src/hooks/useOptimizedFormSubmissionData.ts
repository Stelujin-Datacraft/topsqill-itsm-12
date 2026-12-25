
import { useState, useEffect, useMemo, useRef } from 'react';
import { backend as supabase } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { useProject } from '@/contexts/ProjectContext';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';

interface FormSubmission {
  id: string;
  submission_ref_id: string;
  submitted_at: string;
  submitted_by: string;
  approval_status: string;
  form_id: string;
  submission_data: Record<string, any>;
}

interface FormField {
  id: string;
  label: string;
  field_type: string;
}

interface FilterCondition {
  field: string;
  operator: string;
  value: string;
  logic?: string;
}

interface SortCondition {
  field: string;
  direction: 'asc' | 'desc';
}

interface UseOptimizedFormSubmissionDataProps {
  targetFormId: string;
  displayColumns: string[];
  filters?: FilterCondition[];
  filterLogic?: string;
  runtimeFilters?: FilterCondition[];
  runtimeFilterLogic?: string;
  requiredFilters?: FilterCondition[];
  searchTerm?: string;
  sortConditions?: SortCondition[];
  currentPage?: number;
  pageSize?: number;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined || value === '-') return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function matchesFilter(row: Record<string, unknown>, filter: FilterCondition): boolean {
  if (!filter.field) return true;
  const operator = filter.operator;
  const needsValue = operator !== 'exists' && operator !== 'not_exists';
  if (needsValue && !filter.value) return true;

  const raw = cellText(row[filter.field]);
  const value = raw.toLowerCase();
  const filterValue = (filter.value || '').toLowerCase();
  const numericValue = Number(raw);
  const numericFilter = Number(filter.value);
  const bothNumeric = raw !== '' && filter.value !== '' && !Number.isNaN(numericValue) && !Number.isNaN(numericFilter);

  switch (operator) {
    case '==': return value === filterValue;
    case '!=': return value !== filterValue;
    case 'contains': return value.includes(filterValue);
    case 'not_contains': return !value.includes(filterValue);
    case 'startsWith':
    case 'starts_with': return value.startsWith(filterValue);
    case 'endsWith':
    case 'ends_with': return value.endsWith(filterValue);
    case '>': return bothNumeric ? numericValue > numericFilter : value > filterValue;
    case '<': return bothNumeric ? numericValue < numericFilter : value < filterValue;
    case '>=': return bothNumeric ? numericValue >= numericFilter : value >= filterValue;
    case '<=': return bothNumeric ? numericValue <= numericFilter : value <= filterValue;
    case 'exists': return raw.trim() !== '';
    case 'not_exists': return raw.trim() === '';
    default: return true;
  }
}

function matchesFilterGroup(row: Record<string, unknown>, filters: FilterCondition[], expression?: string): boolean {
  if (filters.length === 0) return true;
  const logic = (expression || '').trim();
  if (logic) {
    const context: Record<string, boolean> = {};
    filters.forEach((filter, index) => {
      context[String(index + 1)] = matchesFilter(row, filter);
    });
    try {
      return ExpressionEvaluator.evaluate(logic, context);
    } catch {
      // Invalid expressions fall back to AND so a bad expression does not hide every record.
    }
  }

  return filters.reduce((result, filter, index) => {
    const matched = matchesFilter(row, filter);
    if (index === 0) return matched;
    return (filter.logic || 'AND').toUpperCase() === 'OR' ? result || matched : result && matched;
  }, true);
}

export function useOptimizedFormSubmissionData({
  targetFormId,
  displayColumns,
  filters = [],
  filterLogic = '',
  runtimeFilters = [],
  runtimeFilterLogic = '',
  requiredFilters = [],
  searchTerm = '',
  sortConditions = [],
  currentPage = 1,
  pageSize = 10
}: UseOptimizedFormSubmissionDataProps) {
  const { userProfile } = useAuth();
  const { currentProject } = useProject();
  const [data, setData] = useState<any[]>([]);
  const [formFields, setFormFields] = useState<FormField[]>([]);
  const [targetForm, setTargetForm] = useState<{ name: string; reference_id: string; submission_prefix?: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [totalRecords, setTotalRecords] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fetchSeq = useRef(0);

  // Helper function to extract field value from submission data
  // Helper function to extract field value from submission data
  // Returns raw value to preserve objects for complex field types (submission-access, address, currency, etc.)
  const getFieldValue = (submissionData: Record<string, any>, fieldId: string): any => {
    if (!submissionData || !fieldId) return '-';
    
    // Direct lookup
    if (submissionData[fieldId] !== undefined) {
      const value = submissionData[fieldId];
      // For wrapped values with .value property (but not complex objects like submission-access)
      if (typeof value === 'object' && value !== null && 'value' in value && !('users' in value) && !('groups' in value) && !('street' in value) && !('amount' in value)) {
        return value.value ?? '-';
      }
      // Return raw value to preserve objects for complex types
      return value ?? '-';
    }
    
    // Case-insensitive lookup
    const keys = Object.keys(submissionData);
    const matchingKey = keys.find(key => key.toLowerCase() === fieldId.toLowerCase());
    if (matchingKey) {
      const value = submissionData[matchingKey];
      // For wrapped values with .value property (but not complex objects like submission-access)
      if (typeof value === 'object' && value !== null && 'value' in value && !('users' in value) && !('groups' in value) && !('street' in value) && !('amount' in value)) {
        return value.value ?? '-';
      }
      // Return raw value to preserve objects for complex types
      return value ?? '-';
    }
    
    return '-';
  };

  const fetchFormFields = async () => {
    if (!targetFormId) return;

    try {
      const { data: fields, error } = await supabase
        .from('form_fields')
        .select('id, label, field_type')
        .eq('form_id', targetFormId);

      if (error) throw error;

      setFormFields(fields || []);
    } catch (error) {
      console.error('Error fetching form fields:', error);
    }
  };

  const fetchTargetForm = async () => {
    if (!targetFormId) return;

    try {
      const { data: form, error } = await supabase
        .from('forms')
        .select('name, reference_id, submission_prefix')
        .eq('id', targetFormId)
        .single();

      if (error) throw error;

      setTargetForm(form);
    } catch (error) {
      console.error('Error fetching target form:', error);
    }
  };

  const fetchData = async () => {
    if (!targetFormId || !userProfile || !currentProject) return;

    const seq = ++fetchSeq.current;
    setLoading(true);
    setError(null);

    try {
      // Single query with exact count - eliminates N+1 round trip
      let query = supabase
        .from('form_submissions')
        .select('id, submission_ref_id, submitted_at, submitted_by, approval_status, form_id, submission_data', { count: 'exact' })
        .eq('form_id', targetFormId);

      // Apply sorting
      if (sortConditions.length > 0) {
        sortConditions.forEach(sort => {
          if (sort.field) {
            query = query.order(`submission_data->${sort.field}`, { ascending: sort.direction === 'asc' });
          }
        });
      } else {
        query = query.order('submitted_at', { ascending: false });
      }

      const offset = (currentPage - 1) * pageSize;
      const { data: submissions, error: queryError, count } = await query
        .range(offset, offset + pageSize - 1);

      if (queryError) throw queryError;

      // Process submissions data
      const processedData = (submissions || []).map((submission: FormSubmission) => {
        const rowData: any = {
          id: submission.id,
          submission_ref_id: submission.submission_ref_id,
          submitted_at: submission.submitted_at,
          submitted_by: submission.submitted_by,
          approval_status: submission.approval_status,
          form_id: submission.form_id
        };

        // Map display columns to their values
        displayColumns.forEach(fieldId => {
          rowData[fieldId] = getFieldValue(submission.submission_data, fieldId);
        });

        return rowData;
      });

      // Apply configured filters, then the filters chosen while selecting records.
      let filteredData = processedData;
      if (filters.length > 0 || runtimeFilters.length > 0 || requiredFilters.length > 0) {
        filteredData = processedData.filter(row => (
          matchesFilterGroup(row, filters, filterLogic) &&
          matchesFilterGroup(row, requiredFilters) &&
          matchesFilterGroup(row, runtimeFilters, runtimeFilterLogic)
        ));
      }

      // Apply search filter
      if (searchTerm) {
        filteredData = filteredData.filter(row => {
          return displayColumns.some(fieldId => {
            const value = String(row[fieldId] || '').toLowerCase();
            return value.includes(searchTerm.toLowerCase());
          });
        });
      }

      if (seq !== fetchSeq.current) return;

      setData(filteredData);
      setTotalRecords(count || 0);

    } catch (error) {
      if (seq !== fetchSeq.current) return;
      console.error('Error fetching submission data:', error);
      setError(error instanceof Error ? error.message : 'Failed to fetch data');
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  };

  // Stable hash keys to avoid JSON.stringify on every render
  const filtersKey = useMemo(() => JSON.stringify({ filters, filterLogic, runtimeFilters, runtimeFilterLogic, requiredFilters }), [filters, filterLogic, runtimeFilters, runtimeFilterLogic, requiredFilters]);
  const sortKey = useMemo(() => JSON.stringify(sortConditions), [sortConditions]);
  const columnsKey = useMemo(() => JSON.stringify(displayColumns), [displayColumns]);

  // Fetch form fields and target form info on mount
  useEffect(() => {
    fetchFormFields();
    fetchTargetForm();
  }, [targetFormId]);

  // Fetch data when dependencies change
  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetFormId, currentPage, searchTerm, filtersKey, sortKey, columnsKey]);

  return {
    data,
    formFields,
    targetForm,
    loading,
    totalRecords,
    error,
    refetch: fetchData
  };
}
