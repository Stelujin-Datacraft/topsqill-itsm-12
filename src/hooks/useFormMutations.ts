import { backend as supabase } from '@/services/api';
import { Form } from '@/types/form';
import { toast } from '@/hooks/use-toast';
import { logFormAuditEvent, describeFormChanges } from '@/utils/formAuditLogger';
import { ensureSystemStatusField } from '@/lib/systemStatusField';
import { formatFormDeleteError } from '@/lib/formDeleteCleanup';
import { parseShareSettings } from '@/lib/formShareSettings';

export function useFormMutations() {
  const createForm = async (formData: Omit<Form, 'id' | 'createdAt' | 'updatedAt' | 'fields'>, userProfile: any) => {
    if (!userProfile?.organization_id || !userProfile?.id) {
      console.error('useFormMutations: No organization or user ID for creating form');
      toast({
        title: "Authentication required",
        description: "Please log in to create forms.",
        variant: "destructive",
      });
      return null;
    }

    try {
      const insertData = {
        name: formData.name,
        description: formData.description,
        organization_id: userProfile.organization_id,
        project_id: formData.projectId,
        status: formData.status,
        permissions: JSON.stringify(formData.permissions),
        created_by: userProfile.id,
        is_public: formData.isPublic || false,
        share_settings: JSON.stringify(formData.shareSettings || { allowPublicAccess: false, sharedUsers: [] }),
        field_rules: JSON.stringify(formData.fieldRules || []),
        form_rules: JSON.stringify(formData.formRules || []),
        layout: JSON.stringify(formData.layout || { columns: 1 }),
        pages: JSON.stringify(formData.pages || []),
        ...(formData.submissionPrefix ? { submission_prefix: formData.submissionPrefix } : {}),
      };

      const { data, error } = await supabase
        .from('forms')
        .insert(insertData)
        .select()
        .single();

      if (error) {
        console.error('useFormMutations: Error creating form:', error);
        
        if (error.message?.includes('permission denied')) {
          toast({
            title: "Permission denied",
            description: "You don't have permission to create forms.",
            variant: "destructive",
          });
        } else if (error.message?.includes('row-level security') || error.message?.includes('No rows were inserted')) {
          toast({
            title: "Security policy violation",
            description: "Form creation blocked by security policy. On Dev, confirm RLS helpers/policies from docs/dev-schema-repair are applied.",
            variant: "destructive",
          });
        } else {
          toast({
            title: "Error creating form",
            description: `Failed to create the form: ${error.message}`,
            variant: "destructive",
          });
        }
        return null;
      }

      let statusField = null as Awaited<ReturnType<typeof ensureSystemStatusField>>['field'] | null;
      let pages = JSON.parse(data.pages as string);
      try {
        const ensured = await ensureSystemStatusField(supabase, data.id);
        statusField = ensured.field;
        pages = ensured.pages;
      } catch (statusError) {
        console.error('useFormMutations: Failed to create system Status field:', statusError);
      }

      const newForm: Form = {
        id: data.id,
        name: data.name,
        description: data.description || '',
        organizationId: data.organization_id || '',
        projectId: data.project_id || '',
        status: data.status as Form['status'],
        createdAt: data.created_at,
        updatedAt: data.updated_at,
        createdBy: data.created_by,
        isPublic: data.is_public || false,
        fields: statusField ? [statusField] : [],
        permissions: JSON.parse(data.permissions as string),
        shareSettings: JSON.parse(data.share_settings as string),
        fieldRules: JSON.parse(data.field_rules as string),
        formRules: JSON.parse(data.form_rules as string),
        layout: JSON.parse(data.layout as string),
        pages,
        reference_id: data.reference_id || undefined,
        submissionPrefix: data.submission_prefix || undefined,
      };

      // Log audit event for form creation - MUST happen before returning
      console.log('🔵 About to log form_created event for:', newForm.id, newForm.name);
      const logResult = await logFormAuditEvent({
        userId: userProfile.id,
        eventType: 'form_created',
        formId: newForm.id,
        formName: newForm.name,
        description: `Created form "${newForm.name}"`,
      });
      console.log('🔵 form_created log result:', logResult);

      return newForm;
    } catch (error) {
      console.error('useFormMutations: Unexpected error creating form:', error);
      toast({
        title: "Unexpected error",
        description: "An unexpected error occurred while creating the form.",
        variant: "destructive",
      });
      return null;
    }
  };

  const updateForm = async (id: string, updates: Partial<Form>, userProfile?: any, formName?: string, skipAuditLog?: boolean) => {
    try {
      const updateData: any = {};
      if (updates.name) updateData.name = updates.name;
      if (updates.description !== undefined) updateData.description = updates.description;
      if (updates.status) updateData.status = updates.status;
      if (updates.permissions) updateData.permissions = JSON.stringify(updates.permissions);
      if (updates.isPublic !== undefined) updateData.is_public = updates.isPublic;
      if (updates.shareSettings) updateData.share_settings = JSON.stringify(parseShareSettings(updates.shareSettings));
      if (updates.fieldRules) updateData.field_rules = JSON.stringify(updates.fieldRules);
      if (updates.formRules) updateData.form_rules = JSON.stringify(updates.formRules);
      if (updates.layout) updateData.layout = JSON.stringify(updates.layout);
      if (updates.pages) updateData.pages = JSON.stringify(updates.pages);
      if (updates.projectId) updateData.project_id = updates.projectId;
      if (updates.submissionPrefix !== undefined) updateData.submission_prefix = updates.submissionPrefix;

      const { error } = await supabase
        .from('forms')
        .update(updateData)
        .eq('id', id);

      if (error) {
        console.error('useFormMutations: Error updating form:', error);
        throw error;
      }

      // Log audit event if user profile is available and not skipped
      if (userProfile?.id && !skipAuditLog) {
        // Check if this form was just created (within last 5 seconds) - skip update log if so
        const { data: recentCreated } = await supabase
          .from('form_audit_logs')
          .select('id, created_at')
          .eq('form_id', id)
          .eq('event_type', 'form_created')
          .gte('created_at', new Date(Date.now() - 5000).toISOString())
          .limit(1);

        if (recentCreated && recentCreated.length > 0) {
          console.log('🟡 Skipping form_updated log - form was just created:', id);
          return;
        }

        console.log('🟡 About to log form_updated event for:', id, formName);
        const logResult = await logFormAuditEvent({
          userId: userProfile.id,
          eventType: 'form_updated',
          formId: id,
          formName: formName || updates.name,
          description: `Updated form "${formName || updates.name || id}"`,
          changes: updates as Record<string, unknown>,
        });
        console.log('🟡 form_updated log result:', logResult);
      }
    } catch (error) {
      console.error('useFormMutations: Error updating form:', error);
      toast({
        title: "Error updating form",
        description: "Failed to update the form. Please try again.",
        variant: "destructive",
      });
      throw error;
    }
  };

  const deleteForm = async (id: string, userProfile?: any, formName?: string) => {
    // Log audit event BEFORE deleting the form (so the form_id reference still exists)
    if (userProfile?.id) {
      console.log('🔴 About to log form_deleted event for:', id, formName);
      const logResult = await logFormAuditEvent({
        userId: userProfile.id,
        eventType: 'form_deleted',
        formId: id,
        formName: formName,
        description: `Deleted form "${formName || id}"`,
      });
      console.log('🔴 form_deleted log result:', logResult);
    } else {
      console.warn('🔴 Cannot log form_deleted - userProfile is missing:', userProfile);
    }

    try {
      // Authorized SECURITY DEFINER RPC (checks can_modify_form, deletes children + form).
      // Avoids empty DELETE...RETURNING under overlapping RLS.
      const { data, error } = await supabase.rpc('delete_form_authorized', {
        _form_id: id,
      });

      if (error) {
        console.error('useFormMutations: Error deleting form:', error);
        throw error;
      }

      if (!data) {
        throw new Error(
          'No rows were deleted. The record may be missing, already removed, or blocked by row-level security.',
        );
      }
    } catch (error) {
      console.error('useFormMutations: Error deleting form:', error);
      toast({
        title: "Error deleting form",
        description: formatFormDeleteError(error),
        variant: "destructive",
      });
      throw error;
    }
  };

  return {
    createForm,
    updateForm,
    deleteForm,
  };
}
