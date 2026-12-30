
import { useState, useEffect, useMemo, useRef } from 'react';
import { backend as supabase } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { useProject } from '@/contexts/ProjectContext';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';
import { evaluateFormCondition, isTypedCondition, submissionFilterValue } from '@/lib/form-conditions';
import { loadFormConditionIdentity } from '@/lib/form-condition-identity';
import type { TypedConditionMetadata } from '@/types/formConditions';
import { filterNeedsIdentity, type FilterIdentity } from '@/lib/typed-filters';
import {
  evaluateRecordFilter, isKnownTypedOperator, isRecordFilterComplete, prepareRecordFilters,
  type RecordFilterOptions,
} from '@/lib/record-filters';
import { useRecordFilterIdentity } from '@/lib/record-filter-identity';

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
  options?: unknown;
}

interface FilterCondition extends TypedConditionMetadata, RecordFilterOptions {
  field: string;
  operator: string;
  value: string;
  logic?: string;
}

interface TypedEvaluation {
  submissions: WeakMap<object, FormSubmission>;
  sourceData: Record<string, any>;
  identity: FilterIdentity;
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
  currentFormData?: Record<string, any>;
  currentSubmissionId?: string;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined || value === '-') return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function matchesFilter(row: Record<string, unknown>, filter: FilterCondition, typed?: TypedEvaluation): boolean {
  if (filter.filterScope === 'record') {
    if (!filter.field) return true;
    if (!isRecordFilterComplete(filter)) {
      // Ignore unfinished conditions while the user is entering a value, as with existing table filters.
      return isKnownTypedOperator(filter.operator);
    }
    const submission = typed?.submissions.get(row);
    if (!submission) return false;
    return evaluateRecordFilter(submission, filter, { currentData: typed?.sourceData });
  }
  if (isTypedCondition(filter)) {
    if (!filter.field) return true;
    const submission = typed?.submissions.get(row);
    if (!submission || !typed) return false;
    if (filter.filterScope === 'record') {
      if (!isRecordFilterComplete(filter)) return true;
      let data: any = submission.submission_data || {};
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { data = {}; }
      }
      return evaluateRecordFilter({ ...submission, submission_data: data }, filter, {
        currentData: typed.sourceData,
        currentRecordId: typed.identity.recordId,
        currentRecordRef: typed.identity.recordRef,
        identity: typed.identity,
      });
    }
    const identity = {
      ...typed.identity,
      recordSubmittedBy: submission.submitted_by || typed.identity.recordSubmittedBy,
    };
    return evaluateFormCondition(filter, submissionFilterValue(submission, filter.field), typed.sourceData, identity);
  }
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
    default: {
      const submission = typed?.submissions.get(row);
      if (!submission || !isKnownTypedOperator(operator)) return false;
      return evaluateRecordFilter(submission, { ...filter, typed: true });
    }
  }
}

function matchesFilterGroup(row: Record<string, unknown>, filters: FilterCondition[], expression?: string, typed?: TypedEvaluation): boolean {
  if (filters.length === 0) return true;
  const logic = (expression || '').trim();
  if (logic) {
    const context: Record<string, boolean> = {};
    filters.forEach((filter, index) => {
      context[String(index + 1)] = matchesFilter(row, filter, typed);
    });
    try {
      return ExpressionEvaluator.evaluate(logic, context);
    } catch {
      // Invalid expressions fall back to AND so a bad expression does not hide every record.
    }
  }

  return filters.reduce((result, filter, index) => {
    const matched = matchesFilter(row, filter, typed);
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
  pageSize = 10,
  currentFormData = {},
  currentSubmissionId,
}: UseOptimizedFormSubmissionDataProps) {
  const { userProfile, user } = useAuth();
  const { currentProject } = useProject();
  const [data, setData] = useState<any[]>([]);
  const [formFields, setFormFields] = useState<FormField[]>([]);
  const [targetForm, setTargetForm] = useState<{ name: string; reference_id: string; submission_prefix?: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [totalRecords, setTotalRecords] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fetchSeq = useRef(0);
  const filterIdentityVersion = useRecordFilterIdentity();
  const identityDependency = [...filters, ...runtimeFilters, ...requiredFilters]
    .some(f => f.filterScope === 'record' && filterNeedsIdentity(f.operator)) ? filterIdentityVersion : 0;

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
        .select('id, label, field_type, options, custom_config')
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
      const allFilters = [...filters, ...runtimeFilters, ...requiredFilters];
      const typedFilters = allFilters.filter(isTypedCondition);
      const hasTypedFilters = typedFilters.length > 0;

      // Single query with exact count - eliminates N+1 round trip
      const buildQuery = () => {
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
        return query;
      };

      const offset = (currentPage - 1) * pageSize;
      let submissions: FormSubmission[] | null;
      let count: number | null;
      if (hasTypedFilters) {
        // Read every candidate so pagination happens after applying typed filters.
        submissions = [];
        const batchSize = 500;
        for (let start = 0; ; start += batchSize) {
          const result = await buildQuery().order('id').range(start, start + batchSize - 1);
          if (result.error) throw result.error;
          const batch = (result.data || []) as FormSubmission[];
          submissions.push(...batch);
          if (batch.length < batchSize) break;
        }
        count = submissions.length;
      } else {
        const result = await buildQuery().range(offset, offset + pageSize - 1);
        if (result.error) throw result.error;
        submissions = result.data as FormSubmission[] | null;
        count = result.count;
      }

      if (typedFilters.some(f => f.filterScope === 'record')) await prepareRecordFilters(typedFilters);
      const formConditionFilters = typedFilters.filter(f => f.filterScope !== 'record');
      await prepareRecordFilters(allFilters.filter(f => f.filterScope === 'record' || !isTypedCondition(f)));
      const typedEvaluation: TypedEvaluation = {
        submissions: new WeakMap(),
        sourceData: currentFormData,
        identity: formConditionFilters.length > 0
          ? await loadFormConditionIdentity(formConditionFilters, user?.id || userProfile?.id, currentSubmissionId)
          : {},
      };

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

        typedEvaluation.submissions.set(rowData, submission);
        return rowData;
      });

      // Apply configured filters, then the filters chosen while selecting records.
      let filteredData = processedData;
      if (filters.length > 0 || runtimeFilters.length > 0 || requiredFilters.length > 0) {
        filteredData = processedData.filter(row => (
          matchesFilterGroup(row, filters, filterLogic, typedEvaluation) &&
          matchesFilterGroup(row, requiredFilters, undefined, typedEvaluation) &&
          matchesFilterGroup(row, runtimeFilters, runtimeFilterLogic, typedEvaluation)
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

      if (hasTypedFilters) {
        setData(filteredData.slice(offset, offset + pageSize));
        setTotalRecords(filteredData.length);
      } else {
        setData(filteredData);
        setTotalRecords(count || 0);
      }

    } catch (error) {
      if (seq !== fetchSeq.current) return;
      console.error('Error fetching submission data:', error);
      setError(error instanceof Error ? error.message : 'Failed to fetch data');
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  };

  // Stable hash keys to avoid JSON.stringify on every render
  const filtersKey = useMemo(() => {
    const typed = [...filters, ...runtimeFilters, ...requiredFilters].filter(isTypedCondition);
    const sourceValues = typed.flatMap(f => [
      f.compareToField, f.compareToFieldTo,
      ...(f.valueType === 'current' ? [f.parentField, f.parentFieldTo] : []),
    ])
      .filter(Boolean)
      .map(id => [id, currentFormData?.[id!]]);
    return JSON.stringify({
      filters, filterLogic, runtimeFilters, runtimeFilterLogic, requiredFilters,
      ...(typed.length ? { sourceValues, currentSubmissionId, userId: user?.id || userProfile?.id } : {}),
    });
  }, [filters, filterLogic, runtimeFilters, runtimeFilterLogic, requiredFilters, currentFormData, currentSubmissionId, user?.id, userProfile?.id]);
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
  }, [targetFormId, currentPage, searchTerm, filtersKey, sortKey, columnsKey, identityDependency]);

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
