import { notifyRecordChanged } from '@/lib/calculations/runtime';
import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormViewLayoutRenderer } from '@/components/FormViewLayoutRenderer';
import { Form } from '@/types/form';
import { backend as supabase } from '@/services/api';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { useFormLoader } from '@/hooks/useFormLoader';
import { useAuth } from '@/contexts/AuthContext';

interface CreateRecordDialogProps {
  open: boolean;
  onClose: () => void;
  targetForm: Form;
  onRecordCreated?: (record?: { id: string; submission_ref_id?: string; form_id: string }) => void;
}

export function CreateRecordDialog({ 
  open, 
  onClose, 
  targetForm,
  onRecordCreated 
}: CreateRecordDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { user } = useAuth();
  
  // Load the full form with all fields when dialog opens
  const { form: loadedForm, loading: formLoading, error: formError } = useFormLoader(open ? targetForm.id : undefined);

  const handleSubmit = async (formData: Record<string, any>) => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    try {
      // Prepare submission data - let the database trigger auto-generate submission_ref_id
      const submissionData = {
        form_id: targetForm.id,
        submission_data: formData,
        submitted_by: user?.id || null,
        submitted_at: new Date().toISOString(),
      };

      // Insert the submission
      const { data, error } = await supabase
        .from('form_submissions')
        .insert(submissionData)
        .select()
        .single();

      if (error) throw error;

      toast.success('Record created successfully');
      if (data) notifyRecordChanged(data as any);
      
      // Call the callback to refresh the parent table
      if (onRecordCreated) {
        onRecordCreated(data ? {
          id: (data as any).id,
          submission_ref_id: (data as any).submission_ref_id,
          form_id: (data as any).form_id,
        } : undefined);
      }
      
      // Close the dialog
      onClose();
    } catch (error) {
      console.error('Error creating record:', error);
      toast.error('Failed to create record');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Use the loaded form with fields if available, otherwise fall back to targetForm
  const formToRender = loadedForm || targetForm;
  const hasValidForm = formToRender && formToRender.fields && Array.isArray(formToRender.fields) && formToRender.fields.length > 0;

  return (
    <Dialog open={open} onOpenChange={(newOpen) => {
      if (!newOpen && !isSubmitting) {
        onClose();
      }
    }}>
      <DialogContent className="max-w-[95vw] w-full max-h-[95vh] h-[95vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
          <DialogTitle className="text-lg">Create & Link — {targetForm.name}</DialogTitle>
        </DialogHeader>
        
        {formLoading || (open && !loadedForm && !formError) ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <span className="ml-3 text-muted-foreground">Loading form...</span>
          </div>
        ) : !hasValidForm ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            Unable to load form fields. Please try again.
          </div>
        ) : isSubmitting ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <span className="ml-3 text-muted-foreground">Creating record...</span>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-4">
            <FormViewLayoutRenderer 
              form={formToRender}
              onSubmit={handleSubmit}
              showNavigation={true}
              showPublicHeader={false}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
