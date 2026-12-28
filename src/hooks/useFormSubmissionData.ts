import { useState, useEffect, useCallback, useRef } from 'react';
import { backend as supabase } from '@/services/api';
import { patchRows } from '@/hooks/useFreshCalculations';
import { toast } from '@/hooks/use-toast';

interface FormSubmission {
  id: string;
  form_id: string;
  submitted_by: string;
  submitted_at: string;
  submission_data: Record<string, any>;
  submission_ref_id?: string;
  approval_status?: string;
  approved_by?: string;
  approval_timestamp?: string;
  ip_address?: string;
  user_agent?: string;
}

interface DatabaseSubmission {
  id: string;
  form_id: string;
  submitted_by: string;
  submitted_at: string;
  submission_data: any;
  submission_ref_id?: string;
  approval_status?: string;
  approved_by?: string;
  approval_timestamp?: string;
  ip_address?: unknown;
  user_agent?: string;
  approval_notes?: string;
}

export function useFormSubmissionData(formId?: string) {
  const [submissions, setSubmissions] = useState<FormSubmission[]>([]);
  const [loading, setLoading] = useState(false);
  const formIdRef = useRef(formId);
  formIdRef.current = formId;

  const loadSubmissions = useCallback(async (selectedFormId: string, silent = false) => {
    if (!selectedFormId) return;

    try {
      if (!silent) setLoading(true);
      const { data, error } = await supabase
        .from('form_submissions')
        .select('id, form_id, submitted_by, submitted_at, submission_data, submission_ref_id, approval_status, approved_by, approval_timestamp')
        .eq('form_id', selectedFormId)
        .order('submitted_at', { ascending: false });

      if (error) throw error;

      const formattedSubmissions: FormSubmission[] = (data as DatabaseSubmission[])?.map(submission => ({
        id: submission.id,
        form_id: submission.form_id,
        submitted_by: submission.submitted_by,
        submitted_at: submission.submitted_at,
        submission_data: typeof submission.submission_data === 'string' 
          ? JSON.parse(submission.submission_data) 
          : submission.submission_data || {},
        submission_ref_id: submission.submission_ref_id,
        approval_status: submission.approval_status,
        approved_by: submission.approved_by,
        approval_timestamp: submission.approval_timestamp,
        ip_address: submission.ip_address?.toString(),
        user_agent: submission.user_agent,
      })) || [];

      setSubmissions(formattedSubmissions);
    } catch (error) {
      console.error('Error loading submissions:', error);
      toast({
        title: "Error",
        description: "Failed to load form submissions",
        variant: "destructive",
      });
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (formId) {
      loadSubmissions(formId);
    }
  }, [formId, loadSubmissions]);

  // Realtime subscription for instant updates
  useEffect(() => {
    if (!formId) return;

    // One save can change many records, so wait for the last one before reloading.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel(`form-submissions-realtime-${formId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'form_submissions',
          filter: `form_id=eq.${formId}`,
        },
        () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (formIdRef.current) void loadSubmissions(formIdRef.current, true);
          }, 400);
        }
      )
      .subscribe();

    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [formId, loadSubmissions]);

  const applyChanges = useCallback((changes: Record<string, Record<string, any>>) => setSubmissions(prev => patchRows(prev, changes)), []);

  return {
    submissions,
    applyChanges,
    loading,
    loadSubmissions
  };
}