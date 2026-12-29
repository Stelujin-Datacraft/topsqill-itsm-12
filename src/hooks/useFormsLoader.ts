import { useState, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { backend as supabase } from '@/services/api';
import { Form, FormField } from '@/types/form';
import { toast } from '@/hooks/use-toast';
import { useCachedUserPermissions } from './useCachedUserPermissions';
import { provisionStandardLibraryIfMissing } from '@/lib/regulatory/provisionStandardLibrary';
import { STANDARD_LIBRARY_REFERENCE_ID } from '@/lib/regulatory/standardLibraryForm';
import { provisionRegulatoryRegistersIfMissing } from '@/lib/regulatory/provisionRegulatoryRegisters';
import { provisionGrcFoundationIfMissing } from '@/lib/grc/provisionGrcFoundation';
import { provisionEntityManagementIfMissing } from '@/lib/grc/provisionEntityManagement';
import { fetchRolePermissions } from '@/lib/roles/fetchRolePermissions';
import { canSeeLoadedForm } from '@/lib/regulatory/regulatoryFormAccess';
import { createRunOncePerKey } from '@/lib/runOncePerKey';
import { parseShareSettings } from '@/lib/formShareSettings';
import { sortBySavedOrder } from '@/lib/savedOrder';

type LoadedForm = Record<string, unknown>;

// Every screen using forms data reloads them; provisioning checks cost dozens of
// API calls, so they run once per project per page load.
const provisionProjectOnce = createRunOncePerKey<LoadedForm[]>();

function provisionStorageKey(organizationId: string, projectId: string) {
  return `topsqill-form-provision:${organizationId}:${projectId}`;
}

function provisionAlreadyChecked(organizationId: string, projectId: string) {
  try {
    return sessionStorage.getItem(provisionStorageKey(organizationId, projectId)) === 'done';
  } catch {
    return false;
  }
}

function rememberProvisionCheck(organizationId: string, projectId: string) {
  try {
    sessionStorage.setItem(provisionStorageKey(organizationId, projectId), 'done');
  } catch {
    // Private mode can reject session storage; the in-memory guard still applies.
  }
}

async function provisionProjectForms(input: {
  organizationId: string;
  projectId: string;
  userId: string;
  loadedForms: LoadedForm[];
}): Promise<{ value: LoadedForm[]; retry: boolean }> {
  const { organizationId, projectId, userId, loadedForms } = input;
  if (provisionAlreadyChecked(organizationId, projectId)) {
    return { value: [], retry: false };
  }
  const created: LoadedForm[] = [];
  let retry = false;
  try {
    const provisioned = await provisionStandardLibraryIfMissing(supabase, {
      organizationId,
      projectId,
      createdBy: userId,
      alreadyPresent: loadedForms.some((form) => form.reference_id === STANDARD_LIBRARY_REFERENCE_ID),
    });
    if (provisioned.created && provisioned.form) created.push(provisioned.form);
  } catch (provisionError) {
    retry = true;
    console.error('Failed to provision Regulatory Standard Library:', provisionError);
  }
  try {
    const registers = await provisionRegulatoryRegistersIfMissing(supabase, {
      organizationId,
      projectId,
      createdBy: userId,
    });
    if (registers.blockedReason) {
      retry = true;
      console.error(registers.blockedReason);
    }
    created.push(...[registers.clauseForm, registers.requirementForm].filter(Boolean));
  } catch (registerError) {
    retry = true;
    console.error('Failed to provision regulatory clause and requirement registers:', registerError);
  }
  try {
    const foundation = await provisionGrcFoundationIfMissing(supabase, {
      organizationId,
      projectId,
      createdBy: userId,
    });
    created.push(...foundation.forms.filter((form) => foundation.createdReferenceIds.includes(String(form.reference_id))));
  } catch (foundationError) {
    retry = true;
    console.error('Failed to provision control objective and asset foundation forms:', foundationError);
  }
  try {
    const entityManagement = await provisionEntityManagementIfMissing(supabase, {
      organizationId,
      projectId,
      createdBy: userId,
    });
    created.push(...entityManagement.forms.filter((form) => entityManagement.createdReferenceIds.includes(String(form.reference_id))));
  } catch (entityError) {
    retry = true;
    console.error('Failed to provision Entity Management:', entityError);
  }
  if (!retry) rememberProvisionCheck(organizationId, projectId);
  return { value: created, retry };
}

function formFromProvisionedRow(form: LoadedForm, organizationId: string, projectId: string): Form {
  return {
    id: String(form.id),
    name: String(form.name || 'Untitled Form'),
    description: String(form.description || ''),
    organizationId: String(form.organization_id || organizationId),
    projectId: String(form.project_id || projectId),
    status: (form.status as Form['status']) || 'draft',
    createdAt: String(form.created_at || new Date().toISOString()),
    updatedAt: form.updated_at ? String(form.updated_at) : undefined,
    createdBy: form.created_by ? String(form.created_by) : undefined,
    isPublic: Boolean(form.is_public),
    fields: [],
    permissions: { view: ['*'], submit: ['*'], edit: ['admin'] },
    fieldRules: [],
    formRules: [],
    shareSettings: { allowPublicAccess: false, sharedUsers: [] },
    layout: { columns: 1 },
    pages: [{ id: 'default', name: 'Page 1', order: 0, fields: [] }],
    reference_id: form.reference_id ? String(form.reference_id) : undefined,
    submissionPrefix: form.submission_prefix ? String(form.submission_prefix) : undefined,
  };
}

function mergeProvisionedForms(current: Form[], createdForms: LoadedForm[], organizationId: string, projectId: string) {
  const seen = new Set(current.map((form) => form.id));
  const additions = createdForms
    .filter((form) => form.id && !seen.has(String(form.id)))
    .map((form) => formFromProvisionedRow(form, organizationId, projectId));
  return additions.length ? [...additions, ...current] : current;
}

export function useFormsLoader() {
  const [forms, setForms] = useState<Form[]>([]);
  const [loading, setLoading] = useState(true);
 
  const safeParseJson = useCallback((jsonString: any, fallback: any = null) => {
    if (!jsonString) return fallback;
    if (typeof jsonString === 'object') return jsonString;
    
    try {
      return JSON.parse(jsonString);
    } catch {
      return fallback;
    }
  }, []);

  const loadForms = useCallback(async (
    organizationId: string, 
    projectId?: string,
    cachedPermissions?: {
      userId: string;
      isAnyAdmin: boolean;
      formPermissions: Map<string, Set<string>>;
      isProjectMember: boolean;
      hasRoleAssignments?: boolean;
    },
    silent = false,
  ) => {
    try {
      if (!silent) setLoading(true);

      if (!projectId) {
        setForms([]);
        return;
      }

      // Use cached permissions if available, otherwise fetch fresh
      let userId: string;
      let isAnyAdmin: boolean;
      let canProvisionRegulatory = false;
      let formPermissions: Map<string, Set<string>>;
      let isProjectMember: boolean;
      let hasRoleAssignments = false;
 
      if (cachedPermissions) {
        userId = cachedPermissions.userId;
        isAnyAdmin = cachedPermissions.isAnyAdmin;
        canProvisionRegulatory = cachedPermissions.isAnyAdmin;
        formPermissions = cachedPermissions.formPermissions;
        isProjectMember = cachedPermissions.isProjectMember;
        hasRoleAssignments = cachedPermissions.hasRoleAssignments ?? false;
      } else {
        // Fallback: fetch user directly (for cases where cached permissions aren't available)
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          setForms([]);
          return;
        }
        userId = user.id;
        
        // Fetch permissions in parallel
        const [profileResult, projectUserResult, projectResult] = await Promise.all([
          supabase.from('user_profiles').select('role').eq('id', userId).single(),
          supabase.from('project_users').select('role').eq('project_id', projectId).eq('user_id', userId).maybeSingle(),
          supabase.from('projects').select('created_by').eq('id', projectId).single()
        ]);
        
        const isOrgAdmin = profileResult.data?.role === 'admin';
        const isProjectAdmin = projectUserResult.data?.role === 'admin';
        const isProjectEditor = projectUserResult.data?.role === 'editor';
        const isProjectCreator = projectResult.data?.created_by === userId;
        isAnyAdmin = isOrgAdmin || isProjectAdmin || isProjectCreator;
        canProvisionRegulatory = isAnyAdmin || isProjectEditor;
        isProjectMember = !!projectUserResult.data;
        formPermissions = new Map();
        
        // Only fetch role permissions if not admin
        if (!isAnyAdmin) {
          const { data: roleAssignments } = await supabase
            .from('user_role_assignments')
            .select('role_id')
            .eq('user_id', userId);
          
          if (roleAssignments && roleAssignments.length > 0) {
            hasRoleAssignments = true;
            const roleIds = roleAssignments.map(a => a.role_id);
            const perms = await fetchRolePermissions(roleIds, 'form');
            
            perms?.forEach(perm => {
              if (perm.resource_id) {
                if (!formPermissions.has(perm.resource_id)) {
                  formPermissions.set(perm.resource_id, new Set());
                }
                formPermissions.get(perm.resource_id)!.add(perm.permission_type);
              }
            });
          }
        }
      }
 
      // Check project access. Users with role-based form permissions
      // should also be able to load forms even if they are not yet
      // listed in project_users.
      const hasAnyRoleFormPermission = formPermissions.size > 0;
      if (!isAnyAdmin && !isProjectMember && !hasAnyRoleFormPermission) {
        setForms([]);
        return;
      }
 
      // Fetch all forms for the project
      const { data: allForms, error: formsError } = await supabase
        .from('forms')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('project_id', projectId)
        .order('updated_at', { ascending: false });
 
      if (formsError) throw formsError;
 
      // Filter forms based on permissions
      let formsData = allForms || [];
      const loadedForms = formsData;
      const readableFormIds = {
        has: (id: string) => formPermissions.get(id)?.has('read') ?? false,
      };
      if (!isAnyAdmin) {
        formsData = formsData.filter(form => canSeeLoadedForm(form, {
          userId,
          readableFormIds,
          isProjectMember,
          hasRoleAssignments,
        }));
      }
      // OPTIMIZATION: Batch fetch all fields for all forms in a single query
      const formIds = formsData.map(form => form.id);
      let allFieldsData: any[] = [];
      
      if (formIds.length > 0) {
        const { data: fieldsData, error: fieldsError } = await supabase
          .from('form_fields')
          .select('*')
          .in('form_id', formIds)
          .order('field_order', { ascending: true });
        
        if (!fieldsError) {
          allFieldsData = fieldsData || [];
        }
      }
 
      // Group fields by form_id for O(1) lookup
      const fieldsByFormId = new Map<string, any[]>();
      allFieldsData.forEach(field => {
        const formId = field.form_id;
        if (!fieldsByFormId.has(formId)) {
          fieldsByFormId.set(formId, []);
        }
        fieldsByFormId.get(formId)!.push(field);
      });
 
      // Process forms synchronously
      const formsWithFields = formsData.map((form) => {
        const fieldsData = fieldsByFormId.get(form.id) || [];
        const parsedPages = safeParseJson(form.pages, [{ id: 'default', name: 'Page 1', order: 0, fields: [] }]);
        
        const allFieldIds = fieldsData.map(field => field.id);
        const updatedPages = parsedPages;
 
        const assignedFieldIds = updatedPages.flatMap((page: any) => page.fields || []);
        const unassignedFields = allFieldIds.filter((fieldId: string) => !assignedFieldIds.includes(fieldId));
        
        if (unassignedFields.length > 0 && updatedPages[0]) {
          updatedPages[0].fields = [...(updatedPages[0].fields || []), ...unassignedFields];
        }
 
        return {
          id: form.id,
          name: form.name,
          description: form.description || '',
          organizationId: form.organization_id || '',
          projectId: form.project_id || '',
          status: form.status as 'draft' | 'published',
          createdAt: form.created_at || new Date().toISOString(),
          updatedAt: form.updated_at,
          createdBy: form.created_by,
          isPublic: form.is_public || false,
          fields: fieldsData.map(field => {
            let assignedPageId = 'default';
            for (const page of updatedPages) {
              if (page.fields?.includes(field.id)) {
                assignedPageId = page.id;
                break;
              }
            }
            
            return {
              id: field.id,
              type: field.field_type as FormField['type'],
              label: field.label,
              placeholder: field.placeholder || '',
              required: field.required || false,
              defaultValue: field.default_value || '',
              options: safeParseJson(field.options, []),
              validation: safeParseJson(field.validation, {}),
              permissions: safeParseJson(field.permissions, { read: ['*'], write: ['*'] }),
              triggers: safeParseJson(field.triggers, []),
              isVisible: field.is_visible !== false,
              isEnabled: field.is_enabled !== false,
              currentValue: field.current_value || '',
              tooltip: field.tooltip || '',
              errorMessage: field.error_message || '',
              pageId: assignedPageId,
              customConfig: safeParseJson(field.custom_config, {}),
              isFullWidth: Boolean(safeParseJson(field.custom_config, {})?.isFullWidth),
            };
          }),
          permissions: safeParseJson(form.permissions, { view: ['*'], submit: ['*'], edit: ['admin'] }),
          fieldRules: safeParseJson(form.field_rules, []),
          formRules: safeParseJson(form.form_rules, []),
          shareSettings: parseShareSettings(form.share_settings),
          layout: safeParseJson(form.layout, { columns: 1 }),
          pages: updatedPages,
          reference_id: form.reference_id || undefined,
          submissionPrefix: form.submission_prefix || undefined,
          sortOrder: form.sort_order ?? null,
        } as Form;
      });
 
      setForms(sortBySavedOrder(formsWithFields, (left, right) =>
        new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime(),
      ));
      // Repair checks re-read foundation fields many times. Let the list render first.
      if (canProvisionRegulatory) {
        void provisionProjectOnce(`${organizationId}:${projectId}`, () =>
          provisionProjectForms({ organizationId, projectId, userId, loadedForms }),
        ).then((createdForms) => {
          if (!createdForms.length) return;
          setForms((prev) => mergeProvisionedForms(prev, createdForms, organizationId, projectId));
        }).catch((provisionError) => {
          console.error('Background form provisioning failed:', provisionError);
        });
      }
    } catch (error) {
      toast({
        title: "Error loading forms",
        description: "Failed to load your forms from the database.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [safeParseJson]);

  return {
    forms,
    setForms,
    loading,
    loadForms,
  };
}
