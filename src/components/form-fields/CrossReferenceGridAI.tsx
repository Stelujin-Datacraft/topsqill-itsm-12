import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useFormAI } from '@/hooks/useFormAI';
import { useAuth } from '@/contexts/AuthContext';
import { backend as supabase } from '@/services/api';
import { notifyRecordsWritten } from '@/lib/calculations/runtime';
import { WorkflowExecutionService } from '@/services/workflowExecution';
import { FormRuleWorkflowTrigger } from '@/services/formRuleWorkflowTrigger';
import { loadQuestionnaireScoring } from '@/lib/questionnaireChoiceWeightLoad';
import { scoreAnswer } from '@/lib/questionnaireScore';
import { getCrossReferenceResponse, type CrossReferenceResponseEditor } from '@/lib/crossReferenceResponse';
import { toast } from 'sonner';

function scalar(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = (value as { value: unknown }).value;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function summaryText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'text' in value && typeof (value as { text: unknown }).text === 'string') {
    return (value as { text: string }).text;
  }
  return value == null ? '' : JSON.stringify(value);
}

function matchingAnswer(raw: unknown, choices: string[], multiple: boolean): string {
  const parts = (Array.isArray(raw) ? raw : String(raw ?? '').split(/\n|,/))
    .map((item) => String(item).trim())
    .filter(Boolean);
  if (choices.length === 0) return multiple ? parts.join('\n') : parts.join(', ');
  const matched = parts
    .map((part) => choices.find((choice) => choice.toLowerCase() === part.toLowerCase()))
    .filter((choice): choice is string => Boolean(choice));
  const unique = [...new Set(matched)];
  return multiple ? unique.join('\n') : unique[0] || '';
}

export function CrossReferenceGridAI({
  formName,
  rows,
  responseEditor,
  targetFormId,
  showSummary,
  showAutofill,
  canEdit,
  onSaved,
}: {
  formName: string;
  rows: Array<Record<string, unknown> & { id: string; submission_ref_id?: string }>;
  responseEditor?: CrossReferenceResponseEditor;
  targetFormId: string;
  showSummary: boolean;
  showAutofill: boolean;
  canEdit: boolean;
  onSaved?: (id: string, values: Record<string, unknown>) => void;
}) {
  const { generateSummary, autoFillForm, isLoading } = useFormAI();
  const { userProfile } = useAuth();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summary, setSummary] = useState('');
  const [autofillOpen, setAutofillOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [saving, setSaving] = useState(false);

  const questionRows = rows.map((row) => {
    const response = responseEditor ? getCrossReferenceResponse(responseEditor, row) : null;
    return {
      id: row.id,
      ref: row.submission_ref_id || '',
      question: responseEditor ? scalar(row[responseEditor.questionFieldId]) : '',
      notes: responseEditor?.guidanceFieldId ? scalar(row[responseEditor.guidanceFieldId]) : '',
      answer: response?.value || '',
      choices: response?.choices || [],
      multiple: response?.control === 'multi',
      fieldId: response?.fieldId || '',
      row,
    };
  });

  const runSummary = async () => {
    const payload = responseEditor
      ? {
          questions: questionRows.map((row) => ({
            question: row.question,
            notes: row.notes,
            answer: row.answer || 'Not answered',
          })),
        }
      : {
          records: rows.map((row) => Object.fromEntries(
            Object.entries(row).filter(([, value]) => typeof value === 'string' || typeof value === 'number'),
          )),
        };
    const text = summaryText(await generateSummary(formName, payload));
    if (!text) return;
    setSummary(text);
    setSummaryOpen(true);
  };

  const runAutofill = async () => {
    if (!responseEditor || !prompt.trim()) return;
    const fields = questionRows.filter((row) => row.fieldId).map((row) => ({
      id: row.id,
      type: row.choices.length ? (row.multiple ? 'multi-select' : 'select') : 'textarea',
      label: row.notes ? `${row.question} Notes: ${row.notes}` : row.question,
      options: row.choices.map((choice) => ({ label: choice, value: choice })),
      required: false,
    }));
    const currentValues = Object.fromEntries(questionRows.map((row) => [row.id, row.answer]));
    const result = await autoFillForm(fields as never, currentValues, prompt, formName, 'Fill each questionnaire answer from the question, the template notes, and the allowed choices.');
    if (!result || typeof result !== 'object') return;
    setSaving(true);
    let filled = 0;
    try {
      for (const row of questionRows) {
        const raw = (result as Record<string, unknown>)[row.id];
        if (raw === undefined || raw === null || raw === '') continue;
        const next = matchingAnswer(raw, row.choices, row.multiple);
        if (!next || next === row.answer) continue;
        const { data: current, error: readError } = await supabase
          .from('form_submissions')
          .select('id, form_id, submission_ref_id, submitted_at, approval_status, submission_data')
          .eq('id', row.id)
          .eq('form_id', targetFormId)
          .single();
        if (readError || !current) throw new Error(readError?.message || 'Answer not found');
        const previous = (current.submission_data || {}) as Record<string, unknown>;
        const prepared = { ...previous, [row.fieldId]: next };
        if (responseEditor.answerScoreFieldId || responseEditor.weightedScoreFieldId) {
          const rawType = responseEditor.responseTypeFieldId ? prepared[responseEditor.responseTypeFieldId] : '';
          const responseType = rawType && typeof rawType === 'object' && 'value' in rawType ? String((rawType as { value: unknown }).value ?? '') : String(rawType ?? '');
          const scoring = await loadQuestionnaireScoring(targetFormId, prepared, responseType);
          if (responseEditor.questionWeightFieldId) prepared[responseEditor.questionWeightFieldId] = scoring.questionWeight;
          const scored = scoreAnswer(prepared, {
            responseType: responseEditor.responseTypeFieldId,
            yesNo: responseEditor.answerFieldIds['Yes or No'],
            rating: responseEditor.answerFieldIds['Rating 1 to 5'],
            text: responseEditor.answerFieldIds.Text,
            custom: responseEditor.answerFieldIds['Custom Values'],
            questionWeight: responseEditor.questionWeightFieldId,
            choiceWeights: scoring.choiceWeights,
          });
          if (responseEditor.answerScoreFieldId) prepared[responseEditor.answerScoreFieldId] = scored.score ?? '';
          if (responseEditor.weightedScoreFieldId) prepared[responseEditor.weightedScoreFieldId] = scored.weighted ?? '';
        }
        const saved = await supabase.from('form_submissions').update({ submission_data: prepared }).eq('id', row.id).eq('form_id', targetFormId).select('id').single();
        if (saved.error || !saved.data) throw new Error(saved.error?.message || 'The answer could not be saved');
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
            WorkflowExecutionService.triggerWorkflowsForFormSubmission(targetFormId, enhanced, row.id, userProfile.id),
            FormRuleWorkflowTrigger.evaluateAndTriggerWorkflows(targetFormId, enhanced, row.id, userProfile.id),
          ]).catch((err) => console.error('Grid autofill workflow trigger error:', err));
        }
        onSaved?.(row.id, prepared);
        filled += 1;
      }
      toast.success(filled ? `AI filled ${filled} answer(s)` : 'No answers could be filled');
      setPrompt('');
      setAutofillOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The answers could not be saved');
    } finally {
      setSaving(false);
    }
  };

  if (!showSummary && !(showAutofill && canEdit && responseEditor)) return null;
  return (
    <>
      {showSummary && (
        <Button type="button" variant="outline" size="sm" onClick={() => { void runSummary(); }} disabled={isLoading || rows.length === 0}>
          {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
          Summary
        </Button>
      )}
      {showAutofill && canEdit && responseEditor && (
        <Popover open={autofillOpen} onOpenChange={setAutofillOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="sm">
              <Sparkles className="mr-2 h-4 w-4" />
              Autofill
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80" align="end">
            <div className="space-y-3">
              <p className="text-sm font-medium">Autofill answers</p>
              <p className="text-xs text-muted-foreground">Describe the entity or the answers. AI fills the questions from the template notes and choices.</p>
              <Input value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="e.g., Core banking with MFA and quarterly reviews" />
              <Button type="button" className="w-full" disabled={isLoading || saving || !prompt.trim()} onClick={() => { void runAutofill(); }}>
                {(isLoading || saving) ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                Fill answers
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      )}
      <Dialog open={summaryOpen} onOpenChange={setSummaryOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Question summary</DialogTitle>
          </DialogHeader>
          <p className="whitespace-pre-wrap text-sm">{summary}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
