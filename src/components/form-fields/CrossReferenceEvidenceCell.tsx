import { useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { backend as supabase } from '@/services/api';
import { notifyRecordChanged } from '@/lib/calculations/runtime';
import { WorkflowExecutionService } from '@/services/workflowExecution';
import { FormRuleWorkflowTrigger } from '@/services/formRuleWorkflowTrigger';
import { useAuth } from '@/contexts/AuthContext';
import type { CrossReferenceEvidenceFile } from '@/lib/crossReferenceResponse';

const MAX_SIZE = 10 * 1024 * 1024;

export function CrossReferenceEvidenceCell({
  recordId,
  formId,
  fieldId,
  value,
  label,
  disabled,
  onSaved,
}: {
  recordId: string;
  formId: string;
  fieldId: string;
  value: CrossReferenceEvidenceFile[];
  label: string;
  disabled?: boolean;
  onSaved: (id: string, values: Record<string, unknown>) => void;
}) {
  const { userProfile } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (next: CrossReferenceEvidenceFile[]) => {
    if (disabled || saving) return;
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
      const { data: saved, error: saveError } = await supabase
        .from('form_submissions')
        .update({ submission_data: prepared })
        .eq('id', recordId)
        .eq('form_id', formId)
        .select('id')
        .single();
      if (saveError || !saved) throw new Error(saveError?.message || 'The evidence could not be saved');
      notifyRecordChanged({
        id: current.id,
        form_id: current.form_id,
        submission_ref_id: current.submission_ref_id,
        submitted_at: current.submitted_at,
        approval_status: current.approval_status,
        submission_data: prepared,
      }, previous);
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
        ]).catch((err) => console.error('Inline evidence workflow trigger error:', err));
      }
      onSaved(recordId, prepared);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The evidence could not be saved');
    } finally {
      setSaving(false);
    }
  };

  const attach = async (file: File | undefined) => {
    if (!file || disabled || saving) return;
    if (file.size > MAX_SIZE) {
      setError(`${file.name} exceeds 10MB`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filePath = `${fieldId}/${Date.now()}_${safeName}`;
      const { data, error: uploadError } = await supabase.storage
        .from('form-attachments')
        .upload(filePath, file, { cacheControl: '3600', upsert: false });
      if (uploadError || !data) throw new Error(uploadError?.message || 'Upload failed');
      const { data: urlData } = supabase.storage.from('form-attachments').getPublicUrl(data.path);
      setSaving(false);
      await save([{ name: file.name, url: urlData.publicUrl, size: file.size, type: file.type }]);
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  return (
    <div className="min-w-[12rem] space-y-1">
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        aria-label={label}
        disabled={disabled || saving}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          void attach(file);
        }}
      />
      {value.map((file) => (
        <div key={file.url} className="flex items-center gap-1 text-sm">
          <a href={file.url} target="_blank" rel="noreferrer" className="truncate text-primary underline">{file.name}</a>
          {!disabled && (
            <button type="button" className="text-muted-foreground hover:text-destructive" aria-label={`Remove ${file.name}`} onClick={() => { void save([]); }}>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          disabled={saving}
          onClick={() => inputRef.current?.click()}
        >
          <Paperclip className="h-3.5 w-3.5" />
          {saving ? 'Saving...' : value.length ? 'Replace evidence' : 'Attach evidence'}
        </button>
      )}
      {disabled && value.length === 0 && <span className="text-sm text-muted-foreground">No evidence</span>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
