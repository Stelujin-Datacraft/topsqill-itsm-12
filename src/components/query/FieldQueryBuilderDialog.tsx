/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { useCallback, useEffect, useState } from 'react';
import { CalculationNotes, reviewCalculations } from './CalculationSequence';
import { canCalculate, fieldCache, toCalcFields } from '@/lib/calculations/runtime';
import { Check, Database, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { backend as supabase } from '@/services/api';
import { executeUserQuery, type QueryResult } from '@/services/sqlParser';
import { useSavedQueries } from '@/hooks/useSavedQueries';
import { extractQueryVariables, replaceQueryVariables } from '@/utils/queryVariables';
import { isCurrentRecordUpdate } from '@/utils/currentRecordQuery';
import { outOfScopeSources, type FieldQueryScope } from '@/lib/field-query-scope';
import type { QueryTab } from '@/types/queries';
import { QueryBuilder } from './QueryBuilder';

interface FieldQueryBuilderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: FieldQueryScope;
  loading?: boolean;
  fieldLabel?: string;
  fieldId?: string;
  formFields?: any[];
  fieldConfig?: Record<string, any>;
  query: string;
  savedQueryId?: string;
  onApply: (query: string, savedQueryId: string) => void;
}

const NO_RECORD = 'none';

export function FieldQueryBuilderDialog({
  open, onOpenChange, scope, loading, fieldLabel, fieldId = 'draft-query-field', formFields, fieldConfig, query, savedQueryId, onApply,
}: FieldQueryBuilderDialogProps) {
  const { savedQueries } = useSavedQueries();
  const [records, setRecords] = useState<Array<{ id: string; label: string }>>([]);
  const [sampleId, setSampleId] = useState(NO_RECORD);
  const formId = scope.currentForm.id;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    supabase
      .from('form_submissions')
      .select('id, submission_ref_id')
      .eq('form_id', formId)
      .order('submitted_at', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        if (cancelled) return;
        const list = (data || []).map(r => ({ id: r.id, label: r.submission_ref_id || r.id }));
        setRecords(list);
        setSampleId(list[0]?.id || NO_RECORD);
      });
    return () => { cancelled = true; };
  }, [open, formId]);

  const scopeError = useCallback((sql: string) => {
    if (sql.trim() === query.trim()) return null;
    const outside = outOfScopeSources(sql, scope);
    return outside.length
      ? `This query uses a source outside ${scope.currentForm.name} and its cross-referenced forms: ${outside.join(', ')}`
      : null;
  }, [query, scope]);

  const execute = useCallback(async (sql: string): Promise<QueryResult> => {
    const error = scopeError(sql);
    if (error) return { columns: [], rows: [], errors: [error] };
    const submissionId = sampleId === NO_RECORD ? undefined : sampleId;
    if (canCalculate(sql)) {
      // Preview only: the sample record is left unchanged.
      if (formFields?.length) fieldCache.set(formId, toCalcFields(formId, formFields));
      return executeUserQuery(sql, undefined, { currentRecord: { formId, submissionId, values: {} }, dryRun: true });
    }
    const processed = extractQueryVariables(sql).length
      ? await replaceQueryVariables(sql, { formId, submissionId })
      : sql;
    const usesSample = /^\s*SELECT\s/i.test(sql) || isCurrentRecordUpdate(sql);
    return executeUserQuery(processed, undefined, {
      currentRecord: usesSample ? { formId, submissionId, values: {} } : undefined,
    });
  }, [scopeError, sampleId, formId, formFields]);

  const reviewFor = useCallback((sql: string) => formFields
    ? reviewCalculations(formId, formFields, { id: fieldId, label: fieldLabel || 'Query', config: { ...fieldConfig, query: sql } })
    : null, [formFields, formId, fieldId, fieldLabel, fieldConfig]);
  const renderNotes = (sql: string) => {
    const review = reviewFor(sql);
    if (!review || (!review.errors.length && !review.warnings.length)) return null;
    return <div className="border-b border-border px-3 py-1.5"><CalculationNotes review={review} /></div>;
  };

  const renderActions = (tab: QueryTab) => {
    const error = scopeError(tab.query);
    const apply = () => {
      const saved = savedQueries.find(q => q.id === tab.savedQueryId);
      const unchanged = saved ? saved.query.trim() === tab.query.trim() : !!tab.savedQueryId && !tab.isDirty;
      onApply(tab.query, unchanged ? tab.savedQueryId! : '');
      onOpenChange(false);
    };
    return (
      <>
        <Select value={sampleId} onValueChange={setSampleId}>
          <SelectTrigger className="h-8 w-[190px] text-xs" aria-label="Sample record">
            <SelectValue placeholder="Sample record" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_RECORD}>No sample record</SelectItem>
            {records.map(r => <SelectItem key={r.id} value={r.id}>Sample: {r.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {error && <span className="text-xs text-destructive max-w-[220px] truncate" title={error}>{error}</span>}
        <Button type="button" size="sm" onClick={apply} disabled={!tab.query.trim() || !!error}>
          <Check className="h-4 w-4 mr-1" />Use this query
        </Button>
      </>
    );
  };

  const options = { scope, loading, initialQuery: query, initialSavedQueryId: savedQueryId, execute, renderActions, renderNotes };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="max-w-[98vw] w-[98vw] h-[96vh] p-0 gap-0 flex flex-col overflow-hidden"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          // Let the editor close its own popups first.
          if ((e.target as HTMLElement)?.closest?.('.cm-editor')) e.preventDefault();
        }}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div>
            <DialogTitle className="flex items-center gap-2">
              <Database className="h-4 w-4 text-module-query" />
              Query Builder{fieldLabel ? ` for ${fieldLabel}` : ''}
            </DialogTitle>
            <DialogDescription className="text-xs mt-1">
              Build a query with {scope.currentForm.name} fields, its cross-references, and the forms they link to.
            </DialogDescription>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)} aria-label="Close Query Builder">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 min-h-0">
          {open && <QueryBuilder field={options} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
