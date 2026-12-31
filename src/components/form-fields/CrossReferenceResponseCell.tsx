import { useEffect, useRef, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { backend as supabase } from '@/services/api';
import { notifyRecordsWritten } from '@/lib/calculations/runtime';
import { WorkflowExecutionService } from '@/services/workflowExecution';
import { FormRuleWorkflowTrigger } from '@/services/formRuleWorkflowTrigger';
import { useAuth } from '@/contexts/AuthContext';
import { loadQuestionnaireScoring } from '@/lib/questionnaireChoiceWeightLoad';
import { scoreAnswer } from '@/lib/questionnaireScore';
import type { CrossReferenceResponseEditor } from '@/lib/crossReferenceResponse';

const EMPTY = '__empty__';

function optionChoices(raw: unknown): Array<{ label: string; value: string }> {
  const parsed = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return []; } })() : raw;
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item) => {
    if (typeof item === 'string') return { label: item, value: item };
    const label = String(item?.label || item?.value || '');
    const value = String(item?.value || item?.label || '');
    return { label, value };
  }).filter((item) => item.label);
}

function storedChoiceLabel(raw: unknown, stored: string): string {
  const match = optionChoices(raw).find((item) => item.label === stored || item.value === stored);
  return match?.label || stored;
}

export function CrossReferenceResponseCell({
  recordId,
  formId,
  fieldId,
  value,
  control,
  options,
  label,
  disabled,
  onSaved,
  scoreEditor,
  flushRef,
  allowEmpty = true,
}: {
  recordId: string;
  formId: string;
  fieldId: string;
  value: string;
  control: 'text' | 'select' | 'multi';
  options: unknown;
  label: string;
  disabled?: boolean;
  onSaved: (id: string, values: Record<string, unknown>) => void;
  scoreEditor?: CrossReferenceResponseEditor;
  flushRef?: { current: (() => Promise<void>) | null };
  allowEmpty?: boolean;
}) {
  const { userProfile } = useAuth();
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const queuedRef = useRef<string | null>(null);
  const savedRef = useRef(value);
  const draftRef = useRef(value);

  useEffect(() => { setDraft(value); savedRef.current = value; draftRef.current = value; }, [value, recordId, fieldId]);
  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = async () => { await save(draftRef.current); };
    return () => { flushRef.current = null; };
  });

  const save = async (next: string) => {
    if (disabled || next === savedRef.current) return;
    if (savingRef.current) {
      queuedRef.current = next;
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const { data: current, error: readError } = await supabase
        .from('form_submissions')
        .select('id, form_id, submission_ref_id, submitted_at, approval_status, submission_data')
        .eq('id', recordId)
        .eq('form_id', formId)
        .single();
      if (readError || !current) throw new Error(readError?.message || 'Answer not found');
      const previous = (current.submission_data || {}) as Record<string, unknown>;
      const prepared = { ...previous, [fieldId]: next };
      if (scoreEditor?.answerScoreFieldId || scoreEditor?.weightedScoreFieldId) {
        const scoring = await loadQuestionnaireScoring(formId, prepared);
        if (scoreEditor.questionWeightFieldId) prepared[scoreEditor.questionWeightFieldId] = scoring.questionWeight;
        const scored = scoreAnswer(prepared, {
          responseType: scoreEditor.responseTypeFieldId,
          yesNo: scoreEditor.answerFieldIds['Yes or No'],
          rating: scoreEditor.answerFieldIds['Rating 1 to 5'],
          text: scoreEditor.answerFieldIds.Text,
          custom: scoreEditor.answerFieldIds['Custom Values'],
          questionWeight: scoreEditor.questionWeightFieldId,
          choiceWeights: scoring.choiceWeights,
        });
        if (scoreEditor.answerScoreFieldId) prepared[scoreEditor.answerScoreFieldId] = scored.score ?? '';
        if (scoreEditor.weightedScoreFieldId) prepared[scoreEditor.weightedScoreFieldId] = scored.weighted ?? '';
      }
      const { data: saved, error: saveError } = await supabase
        .from('form_submissions')
        .update({ submission_data: prepared })
        .eq('id', recordId)
        .eq('form_id', formId)
        .select('id')
        .single();
      if (saveError || !saved) throw new Error(saveError?.message || 'The answer could not be saved');
      notifyRecordsWritten({
        id: current.id,
        form_id: current.form_id,
        submission_ref_id: current.submission_ref_id,
        submitted_at: current.submitted_at,
        approval_status: current.approval_status,
        submission_data: prepared,
      });
      if (userProfile?.id) {
        const enhanced = {
          ...prepared,
          submittedBy: userProfile.id,
          submissionRefId: current.submission_ref_id,
          isResubmission: true,
        };
        Promise.all([
          WorkflowExecutionService.triggerWorkflowsForFormSubmission(formId, enhanced, recordId, userProfile.id),
          FormRuleWorkflowTrigger.evaluateAndTriggerWorkflows(formId, enhanced, recordId, userProfile.id),
        ]).catch((err) => console.error('Inline answer workflow trigger error:', err));
      }
      savedRef.current = next;
      onSaved(recordId, prepared);
    } catch (err) {
      queuedRef.current = null;
      setDraft(savedRef.current);
      setError(err instanceof Error ? err.message : 'The answer could not be saved');
    } finally {
      savingRef.current = false;
      setSaving(false);
      const queued = queuedRef.current;
      queuedRef.current = null;
      if (queued != null && queued !== savedRef.current) void save(queued);
    }
  };

  if (control === 'multi') {
    const choices = optionChoices(options).map((item) => item.label);
    const selected = new Set(draft.split('\n').map((item) => item.trim()).filter(Boolean));
    return (
      <div className="min-w-0 space-y-1">
        {choices.map((choice) => (
          <label key={choice} className="flex items-center gap-2 text-sm">
            <Checkbox
              aria-label={`${label}: ${choice}`}
              checked={selected.has(choice)}
              disabled={disabled}
              onCheckedChange={(checked) => {
                const next = new Set(draftRef.current.split('\n').map((item) => item.trim()).filter(Boolean));
                if (checked) next.add(choice);
                else next.delete(choice);
                const valueNext = choices.filter((item) => next.has(item)).join('\n');
                draftRef.current = valueNext;
                setDraft(valueNext);
                void save(valueNext);
              }}
            />
            <span>{choice}</span>
          </label>
        ))}
        {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  if (control === 'select') {
    const choices = optionChoices(options).map((item) => item.label);
    return (
      <div className="min-w-0">
        <Select
          value={storedChoiceLabel(options, draft) || (allowEmpty ? EMPTY : undefined)}
          disabled={disabled || saving}
          onValueChange={(next) => {
            const valueNext = next === EMPTY ? '' : next;
            setDraft(valueNext);
            void save(valueNext);
          }}
        >
          <SelectTrigger aria-label={label} className="h-8 bg-background text-sm">
            <SelectValue placeholder="Select" />
          </SelectTrigger>
          <SelectContent>
            {allowEmpty && <SelectItem value={EMPTY}>Select</SelectItem>}
            {choices.map((choice) => <SelectItem key={choice} value={choice}>{choice}</SelectItem>)}
          </SelectContent>
        </Select>
        {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <Textarea
        aria-label={label}
        value={draft}
        disabled={disabled || saving}
        placeholder={label.startsWith('Comment') || label.startsWith('Notes') ? 'Comment' : 'Enter answer'}
        className="min-h-[3.25rem] w-full resize-y bg-background text-sm"
        onChange={(event) => {
          draftRef.current = event.target.value;
          setDraft(event.target.value);
        }}
        onBlur={() => { void save(draftRef.current); }}
      />
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}
