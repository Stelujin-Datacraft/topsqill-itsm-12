import React, { createContext, useState, useContext, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Form } from '@/types/form';
import { isGrcFoundationReference } from '@/lib/grc/foundationCatalog';
import { isRegulatoryRegisterReference } from '@/lib/regulatory/regulatoryFormAccess';
import { backend as supabase } from '@/services/api';
import { useProject } from './ProjectContext';
import { logFormAuditEvent } from '@/utils/formAuditLogger';
import { ensureSystemStatusField } from '@/lib/systemStatusField';
import { formatFormDeleteError } from '@/lib/formDeleteCleanup';
import { parseShareSettings } from '@/lib/formShareSettings';
import { sortBySavedOrder } from '@/lib/savedOrder';

interface FormContextType {
  forms: Form[];
  currentForm: Form | null;
  setCurrentForm: (form: Form | null) => void;
  createForm: (formData: Partial<Form>) => Promise<Form | null>;
  updateForm: (formId: string, updates: Partial<Form>) => Promise<void>;
  deleteForm: (formId: string) => Promise<void>;
  duplicateForm: (formId: string) => Promise<Form | null>;
  getFormById: (formId: string) => Form | null;
  refreshForms: () => Promise<void>;
  loading: boolean;
  error: string | null;
}

const FormContext = createContext<FormContextType | undefined>(undefined);

interface FormProviderProps {
  children: React.ReactNode;
}

const transformDatabaseFormToAppForm = (dbForm: any): Form => {
  return {
    id: dbForm.id,
    name: dbForm.name,
    description: dbForm.description || '',
    organizationId: dbForm.organization_id || '',
    projectId: dbForm.project_id,
    status: dbForm.status,
    createdAt: dbForm.created_at,
    updatedAt: dbForm.updated_at,
    createdBy: dbForm.created_by,
    isPublic: dbForm.is_public || false,
    fields: [],
    permissions: typeof dbForm.permissions === 'string' 
      ? JSON.parse(dbForm.permissions || '{"view":[],"submit":[],"edit":[]}')
      : (dbForm.permissions || {
          view: [],
          submit: [],
          edit: [],
        }),
    fieldRules: dbForm.field_rules || [],
    formRules: dbForm.form_rules || [],
    shareSettings: parseShareSettings(dbForm.share_settings),
    layout: dbForm.layout || {
      columns: 1,
    },
    pages: dbForm.pages || [],
    reference_id: dbForm.reference_id || undefined,
    submissionPrefix: dbForm.submission_prefix || undefined,
    sortOrder: dbForm.sort_order ?? null,
  };
};

const sortLoadedForms = (forms: Form[]) =>
  sortBySavedOrder(forms, (left, right) =>
    new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime(),
  );

const transformAppFormToDatabaseForm = (appForm: Partial<Form>) => {
  return {
    name: appForm.name,
    description: appForm.description,
    organization_id: appForm.organizationId,
    project_id: appForm.projectId,
    status: appForm.status,
    created_by: appForm.createdBy,
    is_public: appForm.isPublic,
    permissions: JSON.stringify(appForm.permissions),
    field_rules: JSON.stringify(appForm.fieldRules),
    form_rules: JSON.stringify(appForm.formRules),
    share_settings: appForm.shareSettings === undefined
      ? undefined
      : JSON.stringify(parseShareSettings(appForm.shareSettings)),
    layout: JSON.stringify(appForm.layout),
    pages: JSON.stringify(appForm.pages),
    ...(appForm.submissionPrefix !== undefined ? { submission_prefix: appForm.submissionPrefix } : {}),
  };
};

export const FormProvider: React.FC<FormProviderProps> = ({ children }) => {
  const [forms, setForms] = useState<Form[]>([]);
  const [currentForm, setCurrentForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const { currentProject } = useProject();

  useEffect(() => {
    // Clear stale forms immediately on project switch so a previous
    // project's (potentially different organization's) forms never leak
    // into selectors before the refetch completes.
    setForms([]);
    if (currentProject) {
      fetchForms();
    }
  }, [currentProject?.id]);

  const fetchForms = async () => {
    setLoading(true);
    try {
      if (!currentProject) {
        setForms([]);
        return;
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setForms([]);
        return;
      }

      const [projectUserResult, userProfileResult] = await Promise.all([
        supabase
          .from('project_users')
          .select('role')
          .eq('project_id', currentProject.id)
          .eq('user_id', user.id)
          .maybeSingle(),
        supabase
          .from('user_profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle()
      ]);

      const isProjectAdmin = projectUserResult.data?.role === 'admin';
      const isOrgAdmin = userProfileResult.data?.role === 'admin';

      if (isProjectAdmin || isOrgAdmin) {
        const { data, error } = await supabase
          .from('forms')
          .select('*')
          .eq('project_id', currentProject.id)
          .eq('organization_id', currentProject.organization_id)
          .order('updated_at', { ascending: false });

        if (error) {
          setError(error.message);
        } else {
          setForms(sortLoadedForms((data || []).map(transformDatabaseFormToAppForm)));
        }
        return;
      }

      const [assetPermsResult, formAccessResult, formsResult, roleAssignmentsResult] = await Promise.all([
        supabase
          .from('asset_permissions')
          .select('asset_id')
          .eq('project_id', currentProject.id)
          .eq('user_id', user.id)
          .eq('asset_type', 'form'),
        supabase
          .from('form_user_access')
          .select('form_id')
          .eq('user_id', user.id)
          .eq('status', 'active'),
        supabase
          .from('forms')
          .select('*')
          .eq('project_id', currentProject.id)
          .eq('organization_id', currentProject.organization_id)
          .order('updated_at', { ascending: false }),
        supabase
          .from('user_role_assignments')
          .select('role_id')
          .eq('user_id', user.id)
      ]);

      if (formsResult.error) {
        setError(formsResult.error.message);
        return;
      }

      const accessibleIds = new Set<string>();
      assetPermsResult.data?.forEach(p => accessibleIds.add(p.asset_id));
      formAccessResult.data?.forEach(f => accessibleIds.add(f.form_id));

      // Fetch role-based form permissions
      const roleFormIds = new Set<string>();
      const hasRoleAssignments = (roleAssignmentsResult.data?.length ?? 0) > 0;
      if (hasRoleAssignments) {
        const roleIds = roleAssignmentsResult.data!.map((a: any) => a.role_id);
        const { data: rolePerms } = await supabase
          .from('role_permissions')
          .select('resource_id, permission_type')
          .in('role_id', roleIds)
          .eq('resource_type', 'form')
          .eq('permission_type', 'read');
        rolePerms?.forEach((p: any) => {
          if (p.resource_id) roleFormIds.add(p.resource_id);
        });
      }

      // Is this user a "pure role-based" user (no explicit asset/form_user_access entries)?
      // For such users we restrict visibility strictly to forms granted via role permissions.
      const isProjectMember = !!projectUserResult.data;
      const hasAnyExplicitAccess = accessibleIds.size > 0;

      const filteredForms = (formsResult.data || []).filter(form => {
        if (isRegulatoryRegisterReference(form.reference_id) || isGrcFoundationReference(form.reference_id)) return true;
        if (form.created_by === user.id) return true;
        if (form.created_by === user.email) return true;
        if (form.is_public) return true;
        if (accessibleIds.has(form.id)) return true;
        if (roleFormIds.has(form.id)) return true;
        // Fallback to project-member visibility ONLY when the user has no
        // role assignments (preserves legacy behavior for normal members).
        if (isProjectMember && !hasRoleAssignments && !hasAnyExplicitAccess) return true;
        if (isProjectMember && !hasRoleAssignments) return true;
        return false;
      });

      setForms(sortLoadedForms(filteredForms.map(transformDatabaseFormToAppForm)));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const createForm = async (formData: Partial<Form>): Promise<Form | null> => {
    setLoading(true);
    setError(null);
    try {
      if (!currentProject) {
        throw new Error('No project selected');
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        throw new Error('No authenticated user');
      }

      const newFormData = {
        name: formData.name || 'Untitled Form',
        description: formData.description || '',
        organization_id: currentProject.organization_id || '',
        project_id: currentProject.id,
        status: 'draft' as const,
        created_by: user.id,
        is_public: false,
        permissions: JSON.stringify({
          view: [],
          submit: [],
          edit: [],
        }),
        field_rules: JSON.stringify(formData.fieldRules || []),
        form_rules: JSON.stringify(formData.formRules || []),
        share_settings: JSON.stringify({
          allowPublicAccess: false,
          sharedUsers: [],
        }),
        layout: JSON.stringify({
          columns: 1,
        }),
        pages: JSON.stringify(formData.pages || []),
        ...(formData.submissionPrefix ? { submission_prefix: formData.submissionPrefix } : {}),
      };

      const { data, error } = await supabase
        .from('forms')
        .insert([newFormData])
        .select()
        .single();

      if (error) {
        setError(error.message);
        return null;
      }

      let createdForm = transformDatabaseFormToAppForm(data);
      try {
        const ensured = await ensureSystemStatusField(supabase, data.id);
        createdForm = {
          ...createdForm,
          fields: ensured.field ? [ensured.field] : (createdForm.fields || []),
          pages: ensured.pages,
        };
      } catch (statusError) {
        console.error('FormContext: Failed to create system Status field:', statusError);
      }
      
      // Log audit event for form creation
      console.log('🔵 FormContext: Logging form_created event for:', createdForm.id, createdForm.name);
      await logFormAuditEvent({
        userId: user.id,
        eventType: 'form_created',
        formId: createdForm.id,
        formName: createdForm.name,
        description: `Created form "${createdForm.name}"`,
      });
      
      setForms([...forms, createdForm]);
      setCurrentForm(createdForm);
      return createdForm;
    } catch (err: any) {
      setError(err.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const updateForm = async (formId: string, updates: Partial<Form>): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const normalizedUpdates = updates.shareSettings === undefined
        ? updates
        : { ...updates, shareSettings: parseShareSettings(updates.shareSettings) };
      const dbUpdates = transformAppFormToDatabaseForm(normalizedUpdates);
      
      const { error } = await supabase
        .from('forms')
        .update(dbUpdates)
        .eq('id', formId);

      if (error) {
        setError(error.message);
      } else {
        setForms(forms.map(form => (form.id === formId ? { ...form, ...normalizedUpdates } : form)));
        setCurrentForm(prevForm => prevForm?.id === formId ? { ...prevForm, ...normalizedUpdates } : prevForm);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const deleteForm = async (formId: string): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const { data, error } = await supabase.rpc('delete_form_authorized', {
        _form_id: formId,
      });

      if (error) {
        setError(formatFormDeleteError(error));
        return;
      }

      if (!data) {
        setError(
          formatFormDeleteError({
            message:
              'No rows were deleted. The record may be missing, already removed, or blocked by row-level security.',
          }),
        );
        return;
      }

      setForms(forms.filter(form => form.id !== formId));
      setCurrentForm(prevForm => prevForm?.id === formId ? null : prevForm);
    } catch (err: any) {
      setError(formatFormDeleteError(err));
    } finally {
      setLoading(false);
    }
  };

  const duplicateForm = async (formId: string): Promise<Form | null> => {
    setLoading(true);
    setError(null);
    try {
      const originalForm = forms.find(form => form.id === formId);
      if (!originalForm) {
        throw new Error('Form not found');
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        throw new Error('No authenticated user');
      }

      const duplicateData = {
        ...transformAppFormToDatabaseForm(originalForm),
        name: `${originalForm.name} Copy`,
        created_by: user.id,
      };

      const { data, error } = await supabase
        .from('forms')
        .insert([duplicateData])
        .select()
        .single();

      if (error) {
        setError(error.message);
        return null;
      }

      const duplicatedForm = transformDatabaseFormToAppForm(data);
      setForms([...forms, duplicatedForm]);
      return duplicatedForm;
    } catch (error: any) {
      setError(error.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const getFormById = (formId: string): Form | null => {
    return forms.find(form => form.id === formId) || null;
  };

  const value: FormContextType = {
    forms,
    currentForm,
    setCurrentForm,
    createForm,
    updateForm,
    deleteForm,
    duplicateForm,
    getFormById,
    refreshForms: fetchForms,
    loading,
    error,
  };

  return (
    <FormContext.Provider value={value}>
      {children}
    </FormContext.Provider>
  );
};

export const useForm = () => {
  const context = useContext(FormContext);
  if (context === undefined) {
    throw new Error('useForm must be used within a FormProvider');
  }
  return context;
};
