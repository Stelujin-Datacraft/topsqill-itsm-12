import React, { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ArrowLeft, Edit, Save, X, Calendar, Clock, History, MessageSquare, Send, FileEdit } from 'lucide-react';
import { SubmissionRefDisplay } from './SubmissionRefDisplay';
import { FormFieldsRenderer } from './FormFieldsRenderer';
import { FormPagination } from './FormPagination';
import { FormNavigationPanel } from './FormNavigationPanel';
import { SubmissionFormRenderer } from './SubmissionFormRenderer';
import { LifecycleStatusBar } from './LifecycleStatusBar';
import { RecordHistoryDialog } from './RecordHistoryDialog';
import { LifecycleHistoryDialog } from './LifecycleHistoryDialog';
import { useLifecycleHistory } from '@/hooks/useLifecycleHistory';
import { SubmissionCommentBox } from './SubmissionCommentBox';
import { ManualWorkflowTrigger } from './ManualWorkflowTrigger';
import { RecordWorkflowButtons } from './RecordWorkflowButtons';
import { Form, FormField } from '@/types/form';
import { parseShareSettings } from '@/lib/formShareSettings';
import { backend as supabase } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { WorkflowExecutionService } from '@/services/workflowExecution';
import { useFormCalculations } from '@/hooks/useFormCalculations';
import { calculationShownOnTarget } from '@/lib/calculationFieldDisplay';
import { notifyRecordChanged, notifyRecordsWritten } from '@/lib/calculations/runtime';
import { FormRuleWorkflowTrigger } from '@/services/formRuleWorkflowTrigger';
import { useAuth } from '@/contexts/AuthContext';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useDelegation } from '@/contexts/DelegationContext';
import { logRecordFieldChanges, detectRecordChanges } from '@/utils/recordHistoryLogger';
import { useUsersAndGroups } from '@/hooks/useUsersAndGroups';
import { MandatoryFieldsDialog } from './MandatoryFieldsDialog';
import {
  collectMandatoryFieldIssues,
  type MandatoryFieldIssue,
} from '@/lib/formMandatoryValidation';
import { answerLinksToQuestionnaire, collectRequiredAnswerIssues, libraryFieldId } from '@/lib/questionnaireMandatory';
import { loadFormSubmissions } from '@/lib/loadFormSubmissions';
import {
  questionnaireCategoryPage,
  questionnaireFieldCategory,
  questionnaireHasCategoryGrids,
  visibleQuestionnairePages,
  type QuestionnaireCategoryState,
} from '@/lib/questionnaireCategoryPages';
import type { CrossReferenceResponseEditor } from '@/lib/crossReferenceResponse';
import { collectFoundationValueErrors, collectHttpUrlErrors, collectSingleParentReferenceErrors, prepareSubmissionData } from '@/lib/formSubmitChecks';
import { useLifecycleFields } from '@/hooks/useLifecycleFields';
import { useUniqueFieldValidation } from '@/hooks/useUniqueFieldValidation';
import { RuleProcessor } from '@/utils/ruleProcessor';
import { loadFormConditionIdentity } from '@/lib/form-condition-identity';
import { RISK_ASSESSMENT_QUESTION_REFERENCE_ID } from '@/lib/grc/entityManagementCatalog';
import { enrichQuestionLibrarySubmission, syncQuestionLibraryTemplateAnswer } from '@/lib/syncQuestionLibrary';

interface SubmissionFormViewProps {
  submissionId: string;
  onBack?: () => void;
  responseEditor?: {
    formId: string;
    fieldId: string;
    alternativeFieldIds: string[];
    onSaved: (id: string, values: Record<string, unknown>) => void;
  };
}

interface FormSubmission {
  id: string;
  form_id: string;
  submitted_at: string;
  submission_data: Record<string, any>;
  submission_ref_id?: string;
  form_name?: string;
  form_reference_id?: string;
  form_submission_prefix?: string;
  approval_status?: string;
  approved_by?: string;
  approval_timestamp?: string;
}

function StageHistoryWrapper({ field, submissionId, open, onClose }: { field: FormField; submissionId: string; open: boolean; onClose: () => void }) {
  const { history, loading } = useLifecycleHistory(submissionId, field.id);
  return <LifecycleHistoryDialog open={open} onClose={onClose} history={history} loading={loading} fieldLabel={field.label} />;
}

export function SubmissionFormView({ submissionId, onBack, responseEditor }: SubmissionFormViewProps) {
  const { userProfile } = useAuth();
  const { hasPermission, loading: accessLoading, isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl();
  const { actingAs, delegationCoversScope } = useDelegation();
  const { getUserDisplayName, getGroupDisplayName } = useUsersAndGroups();
  const [submission, setSubmission] = useState<FormSubmission | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(Boolean(responseEditor));
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [fieldStates, setFieldStates] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [canManageApproval, setCanManageApproval] = useState(false);
  const [currentPageId, setCurrentPageId] = useState<string>('');
  const [selectedField, setSelectedField] = useState<FormField | null>(null);
  const [navigationVisible, setNavigationVisible] = useState(true);
  const [highlightedFieldId, setHighlightedFieldId] = useState<string | null>(null);
  const [showRecordHistory, setShowRecordHistory] = useState(false);
  const [showCommentBox, setShowCommentBox] = useState(false);
  const [showStageHistory, setShowStageHistory] = useState(false);
  const [mandatoryDialogOpen, setMandatoryDialogOpen] = useState(false);
  const [mandatoryIssues, setMandatoryIssues] = useState<MandatoryFieldIssue[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [questionnaireCategoryState, setQuestionnaireCategoryState] = useState<QuestionnaireCategoryState | 'pending' | null>(null);
  const { validateUniqueFields, isValidating } = useUniqueFieldValidation();

  // Lifecycle/Status fields — visible immediately when the record form opens
  const lifecycleFields = useLifecycleFields(form?.fields, formData, submissionId);
  const calculations = useFormCalculations({
    form,
    formData,
    setFormData,
    enabled: !loading && !!submission && form?.id === submission.form_id,
    persist: !isEditing,
    record: submission ? {
      id: submission.id,
      submission_ref_id: submission.submission_ref_id,
      submitted_at: submission.submitted_at,
      approval_status: submission.approval_status,
    } : undefined,
  });

  useEffect(() => {
    if (!form || !submission) return;
    if (submission.form_reference_id !== 'grc.entity-questionnaire' || !questionnaireHasCategoryGrids(form.fields)) {
      setQuestionnaireCategoryState(null);
      return;
    }
    let active = true;
    setQuestionnaireCategoryState('pending');
    const showEveryCategory = () => {
      const present = form.fields
        .map((field) => questionnaireFieldCategory(field))
        .filter((category): category is string => category !== null);
      setQuestionnaireCategoryState({ present, order: {} });
    };
    const loadCategories = async () => {
      const grid = form.fields.find((field) => questionnaireFieldCategory(field) !== null);
      const answerFormId = grid?.customConfig?.parentFormId;
      const linkFieldId = grid?.customConfig?.parentFieldId;
      if (!answerFormId || !linkFieldId) {
        if (active) showEveryCategory();
        return;
      }
      const [{ data: answerFields, error: fieldError }, answers] = await Promise.all([
        supabase.from('form_fields').select('id, custom_config').eq('form_id', answerFormId),
        loadFormSubmissions(supabase, answerFormId).catch(() => null),
      ]);
      if (!active) return;
      if (fieldError || !answers) {
        showEveryCategory();
        return;
      }
      const categoryFieldId = libraryFieldId(answerFields || [], 'question_category');
      const orderFieldId = libraryFieldId(answerFields || [], 'question_order');
      const present = new Set<string>();
      const order: Record<string, number> = {};
      for (const answer of answers) {
        const data = (answer.submission_data || {}) as Record<string, unknown>;
        if (!answerLinksToQuestionnaire(data[linkFieldId], submission.id, submission.submission_ref_id)) continue;
        const rawCategory = categoryFieldId ? data[categoryFieldId] : '';
        const category = typeof rawCategory === 'string' || typeof rawCategory === 'number' ? String(rawCategory).trim() : '';
        present.add(category);
        const rawOrder = orderFieldId ? Number(data[orderFieldId]) : NaN;
        if (Number.isFinite(rawOrder) && (order[category] === undefined || rawOrder < order[category])) order[category] = rawOrder;
      }
      setQuestionnaireCategoryState({ present: [...present], order });
    };
    void loadCategories();
    return () => {
      active = false;
    };
  }, [form, submission]);

  useEffect(() => {
    if (!form || !currentPageId) return;
    const allPages = form.pages && form.pages.length > 0
      ? form.pages
      : [{ id: 'default', name: 'Form', order: 0, fields: form.fields.map((field) => field.id) }];
    const visible = visibleQuestionnairePages(allPages, form.fields, questionnaireCategoryState);
    if (visible.length > 0 && !visible.some((page) => page.id === currentPageId)) {
      setCurrentPageId(visible[0].id);
    }
  }, [form, questionnaireCategoryState, currentPageId]);

  // Load submission and form data
  const loadSubmissionAndForm = async () => {
    try {
      setLoading(true);
      
      console.log('Loading submission:', submissionId);
      
      // Load submission data with form details
      const { data: submissionData, error: submissionError } = await supabase
        .from('form_submissions')
        .select(`
          *,
          forms!inner(name, reference_id, submission_prefix)
        `)
        .eq('id', submissionId)
        .single();

      if (submissionError) {
        console.error('Error loading submission:', submissionError);
        throw submissionError;
      }
      if (responseEditor && submissionData.form_id !== responseEditor.formId) {
        throw new Error('The answer does not belong to the configured response form.');
      }

      console.log('Loaded submission data:', submissionData);

      const formattedSubmission: FormSubmission = {
        id: submissionData.id,
        form_id: submissionData.form_id,
        submitted_at: submissionData.submitted_at,
        submission_data: submissionData.submission_data as Record<string, any>,
        submission_ref_id: submissionData.submission_ref_id,
        form_name: submissionData.forms?.name,
        form_reference_id: submissionData.forms?.reference_id,
        form_submission_prefix: submissionData.forms?.submission_prefix,
        approval_status: submissionData.approval_status,
        approved_by: submissionData.approved_by,
        approval_timestamp: submissionData.approval_timestamp
      };

      setSubmission(formattedSubmission);
      setFormData(formattedSubmission.submission_data || {});

      // Load form structure (separate queries to avoid RLS timeout on nested joins)
      const [formResult, fieldsResult] = await Promise.all([
        supabase
          .from('forms')
          .select('*')
          .eq('id', submissionData.form_id)
          .single(),
        supabase
          .from('form_fields')
          .select('*')
          .eq('form_id', submissionData.form_id)
      ]);

      if (formResult.error) {
        console.error('Error loading form:', formResult.error);
        throw formResult.error;
      }

      const formData = { ...formResult.data, form_fields: fieldsResult.data || [] };

      console.log('Loaded form data:', formData);

      // Helper function to safely parse JSON
      const safeParseJson = (jsonString: any, fallback: any = null) => {
        if (!jsonString) return fallback;
        if (typeof jsonString === 'object') return jsonString;
        
        try {
          return JSON.parse(jsonString);
        } catch (error) {
          console.warn('Failed to parse JSON:', jsonString, error);
          return fallback;
        }
      };

      // Parse pages first to determine field-to-page mapping
      const parsedPages = safeParseJson(formData.pages, [{ id: 'default', name: 'Page 1', order: 0, fields: [] }]);
      
      // Build a map of fieldId -> pageId
      const fieldToPageMap = new Map<string, string>();
      parsedPages.forEach((page: any) => {
        const pageFields = page.fields || [];
        pageFields.forEach((fieldId: string) => {
          fieldToPageMap.set(fieldId, page.id);
        });
      });

      // Transform form data to match Form type
      const transformedForm: Form = {
        id: formData.id,
        name: formData.name,
        description: formData.description || '',
        organizationId: formData.organization_id,
        projectId: formData.project_id,
        status: formData.status as Form['status'],
        fields: (formData.form_fields || [])
          .sort((a: any, b: any) => (a.field_order || 0) - (b.field_order || 0)) // Sort by field_order
          .map((field: any) => ({
          id: field.id,
          type: field.field_type as any,
          label: field.label,
          placeholder: field.placeholder || undefined,
          required: field.required || false,
          defaultValue: field.default_value || undefined,
          options: field.options ? safeParseJson(field.options, []) : undefined,
          validation: field.validation ? safeParseJson(field.validation, {}) : undefined,
          permissions: field.permissions ? safeParseJson(field.permissions, { read: ['*'], write: ['*'] }) : undefined,
          triggers: field.triggers ? safeParseJson(field.triggers, []) : undefined,
          isVisible: field.is_visible !== false,
          isEnabled: field.is_enabled !== false,
          currentValue: field.current_value || undefined,
          tooltip: field.tooltip || undefined,
          errorMessage: field.error_message || undefined,
          // Assign correct pageId based on which page contains this field
          pageId: fieldToPageMap.get(field.id) || parsedPages[0]?.id || 'default',
          customConfig: field.custom_config ? safeParseJson(field.custom_config, {}) : undefined,
        })),
        permissions: safeParseJson(formData.permissions, { view: [], submit: [], edit: [] }),
        createdAt: formData.created_at,
        updatedAt: formData.updated_at,
        createdBy: formData.created_by,
        isPublic: formData.is_public,
        shareSettings: parseShareSettings(formData.share_settings),
        fieldRules: safeParseJson(formData.field_rules, []),
        formRules: safeParseJson(formData.form_rules, []),
        layout: safeParseJson(formData.layout, { columns: 1 }),
        pages: parsedPages,
      };

      setForm(transformedForm);
      
      // Initialize page navigation
      const pages = transformedForm.pages && transformedForm.pages.length > 0 
        ? transformedForm.pages 
        : [{ id: 'default', name: 'Form', order: 0, fields: transformedForm.fields.map(f => f.id) }];
      
      if (pages.length > 0 && !currentPageId) {
        const answerPage = responseEditor && pages.find(page => page.fields.includes(responseEditor.fieldId));
        setCurrentPageId(answerPage ? answerPage.id : pages[0].id);
      }
      
      console.log('Form loaded successfully');
    } catch (error) {
      console.error('Error loading submission and form:', error);
      toast({
        title: "Error",
        description: "Failed to load submission details",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Form owners, org/project admins, or users with update permission can manage approval.
  useEffect(() => {
    if (!form?.id || accessLoading) {
      if (!form?.id) setCanManageApproval(false);
      return;
    }
    const isOwner = form.createdBy === userProfile?.id;
    setCanManageApproval(
      isOwner || isOrgAdmin || isProjectAdmin || hasPermission('forms', 'update', form.id),
    );
  }, [form?.id, form?.createdBy, userProfile?.id, accessLoading, isOrgAdmin, isProjectAdmin]);

  // Get approval status badge properties
  const getApprovalStatusBadge = (status: string) => {
    switch (status) {
      case 'approved':
        return {
          variant: 'default' as const,
          className: 'bg-green-500 hover:bg-green-600 text-white border-green-400'
        };
      case 'rejected':
        return {
          variant: 'destructive' as const,
          className: 'bg-red-500 hover:bg-red-600 text-white border-red-400'
        };
      case 'pending':
        return {
          variant: 'secondary' as const,
          className: 'bg-amber-500 hover:bg-amber-600 text-white border-amber-400'
        };
      case 'under_review':
        return {
          variant: 'secondary' as const,
          className: 'bg-blue-500 hover:bg-blue-600 text-white border-blue-400'
        };
      default:
        return {
          variant: 'outline' as const,
          className: 'bg-gray-500 hover:bg-gray-600 text-white border-gray-400'
        };
    }
  };

  // Handle approval status change
  const handleApprovalStatusChange = async (newStatus: string) => {
    if (!submission) return;
    if (!canManageApproval) {
      toast({
        title: "Access denied",
        description: "You do not have permission to change this submission's approval status.",
        variant: "destructive",
      });
      return;
    }

    try {
      setSaving(true);
      console.log('Updating approval status to:', newStatus);
      
      const updateData: any = {
        approval_status: newStatus
      };

      // Set approval timestamp and user for approved/rejected statuses
      if (newStatus === 'approved' || newStatus === 'rejected') {
        updateData.approval_timestamp = new Date().toISOString();
        updateData.approved_by = (await supabase.auth.getUser()).data.user?.id;
      } else {
        // Clear approval data for other statuses
        updateData.approval_timestamp = null;
        updateData.approved_by = null;
      }

      const { data: updatedRows, error } = await supabase
        .from('form_submissions')
        .update(updateData)
        .eq('id', submission.id);

      if (error) {
        console.error('Error updating approval status:', error);
        throw error;
      }

      console.log('Approval status updated successfully');
      notifyRecordsWritten(updatedRows);
      
      toast({
        title: "Success",
        description: `Submission ${newStatus === 'approved' ? 'approved' : newStatus === 'rejected' ? 'rejected' : 'status updated'} successfully`,
      });

      // Update local state
      setSubmission(prev => prev ? {
        ...prev,
        approval_status: newStatus,
        approval_timestamp: updateData.approval_timestamp,
        approved_by: updateData.approved_by
      } : null);

    } catch (error) {
      console.error('Error updating approval status:', error);
      toast({
        title: "Error",
        description: "Failed to update approval status. Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  // Initialize field states based on edit mode
  const initializeFieldStates = () => {
    if (!form) return;

    const states: Record<string, any> = {};
    form.fields.forEach(field => {
      const isReadOnly = field.customConfig?.readOnly === true;
      const canSeeAdminFields = isOrgAdmin || isProjectAdmin || userProfile?.role === 'admin';
      states[field.id] = {
        isVisible: field.isVisible !== false && !responseEditor?.alternativeFieldIds.includes(field.id) && !(field.customConfig?.adminOnly && !canSeeAdminFields),
        isEnabled: isEditing && !isReadOnly ? (field.isEnabled !== false) : false, // Read-only fields stay locked while the record is edited
        label: field.label,
        options: field.options,
        tooltip: field.tooltip,
        errorMessage: field.errorMessage,
      };
    });
    setFieldStates(states);
  };

  useEffect(() => {
    if (submissionId) {
      loadSubmissionAndForm();
    }
  }, [submissionId]);

  useEffect(() => {
    if (form) {
      initializeFieldStates();
    }
  }, [form, isEditing, isOrgAdmin, isProjectAdmin, userProfile?.role]);

  const handleFieldChange = (fieldId: string, value: any) => {
    console.log('Field change:', fieldId, value);
    setFormData(prev => ({
      ...prev,
      [fieldId]: value
    }));
    if (errors[fieldId]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[fieldId];
        return next;
      });
    }
  };

  const handleSave = async (statusOverride?: string) => {
    if (!submission) return;

    // Scope enforcement: when acting on behalf, block writes outside the delegation scope
    if (actingAs && form) {
      const projectId = (form as any).projectId ?? (form as any).project_id ?? null;
      if (!delegationCoversScope(form.id, projectId, submission.id)) {
        toast({
          title: 'Outside delegation scope',
          description: `Your delegation from ${actingAs.email} does not cover this form or project. Action blocked.`,
          variant: 'destructive',
        });
        return;
      }
    }

    const fields = form?.fields || [];
    let calculated = calculations ? await calculations.beforeSave(formData) : formData;
    if (form && submission.form_reference_id === RISK_ASSESSMENT_QUESTION_REFERENCE_ID) {
      const projectId = (form as { project_id?: string; projectId?: string }).project_id ?? (form as { projectId?: string }).projectId;
      if (projectId) {
        calculated = await enrichQuestionLibrarySubmission(
          projectId,
          form.id,
          fields.map((field) => ({
            id: field.id,
            options: field.options,
            custom_config: field.customConfig ? JSON.stringify(field.customConfig) : undefined,
          })),
          calculated,
        );
      }
    }
    const prepared = prepareSubmissionData(fields, calculated);
    if (form) {
      const formPages = form.pages && form.pages.length > 0
        ? form.pages
        : [{ id: 'default', name: 'Form', order: 0, fields: fields.map((f) => f.id) }];
      const issues = collectMandatoryFieldIssues({
        fields,
        pages: formPages,
        formData: prepared,
        fieldStates,
      });
      const answersField = fields.find((field) => field.customConfig?.responseEditor && field.customConfig.responseEditor !== false);
      const editor = answersField?.customConfig?.responseEditor;
      if (answersField && editor && answersField.customConfig?.parentFormId && answersField.customConfig.parentFieldId) {
        const answerFormId = answersField.customConfig.parentFormId;
        let answerFields: Array<{ id: string; custom_config?: unknown }> | null = null;
        let answers: Array<Record<string, unknown>> | null = null;
        let answerError: string | null = null;
        try {
          const [fieldResult, loadedAnswers] = await Promise.all([
            supabase.from('form_fields').select('id, custom_config').eq('form_id', answerFormId),
            loadFormSubmissions(supabase, answerFormId),
          ]);
          if (fieldResult.error) answerError = fieldResult.error.message;
          else answerFields = fieldResult.data || [];
          answers = loadedAnswers;
        } catch (error) {
          answerError = error instanceof Error ? error.message : 'The assessment answers could not be loaded.';
        }
        if (answerError || !answerFields || !answers) {
          toast({
            title: 'Could not check required questions',
            description: answerError || 'The assessment answers could not be loaded.',
            variant: 'destructive',
          });
          return;
        }
        const page = formPages.find((item) => item.fields.includes(answersField.id)) || formPages[0];
        issues.push(...collectRequiredAnswerIssues({
          answers: answers.map((answer) => ({
            id: String(answer.id || ''),
            submission_ref_id: answer.submission_ref_id ? String(answer.submission_ref_id) : undefined,
            submission_data: (answer.submission_data || {}) as Record<string, unknown>,
          })),
          questionnaireId: submission.id,
          questionnaireRef: submission.submission_ref_id,
          linkFieldId: answersField.customConfig.parentFieldId,
          editor: editor as CrossReferenceResponseEditor,
          requiredFieldId: libraryFieldId(answerFields || [], 'required_question'),
          questionIdFieldId: libraryFieldId(answerFields || [], 'question_id'),
          questionOrderFieldId: libraryFieldId(answerFields || [], 'question_order'),
          answersFieldId: answersField.id,
          pageId: page?.id || 'default',
          pageName: page?.name || 'Questions',
          categoryFieldId: libraryFieldId(answerFields || [], 'question_category'),
          resolveCategoryPage: (category) => questionnaireCategoryPage(formPages, fields, category),
        }));
      }
      if (issues.length > 0) {
        setMandatoryIssues(issues);
        setMandatoryDialogOpen(true);
        return;
      }

      const urlErrors = {
        ...collectHttpUrlErrors(fields, prepared),
        ...collectSingleParentReferenceErrors(fields, prepared),
        ...collectFoundationValueErrors(fields, prepared),
      };
      const conditionIdentity = await loadFormConditionIdentity(
        (Array.isArray(form.formRules) ? form.formRules : []).filter(r => r?.isActive && r.action === 'preventSubmit'),
        userProfile?.id,
        submissionId,
      );
      const blocks = RuleProcessor.preventSubmitMessages(form.formRules, prepared, fields, conditionIdentity);
      const blockErrors: Record<string, string> = {};
      blocks.forEach((block) => {
        if (block.fieldId) blockErrors[block.fieldId] = block.message;
      });
      const nextErrors = { ...urlErrors, ...blockErrors };
      if (Object.keys(nextErrors).length > 0) {
        setErrors(nextErrors);
        const first = Object.values(nextErrors)[0];
        toast({
          title: 'Cannot save record',
          description: first,
          variant: 'destructive',
        });
        return;
      }

      if (isValidating) return;
      const uniqueResults = await validateUniqueFields(form.id, fields, prepared, submission.id);
      const uniqueErrors: Record<string, string> = {};
      Object.entries(uniqueResults).forEach(([fieldId, result]) => {
        if (!result.isValid && result.error) uniqueErrors[fieldId] = result.error;
      });
      if (Object.keys(uniqueErrors).length > 0) {
        setErrors(uniqueErrors);
        toast({
          title: 'Cannot save record',
          description: Object.values(uniqueErrors)[0],
          variant: 'destructive',
        });
        return;
      }
    }

    setErrors({});
    setFormData(prepared);

    try {
      setSaving(true);
      const updatePayload: any = { submission_data: prepared };
      if (statusOverride) {
        updatePayload.approval_status = statusOverride;
        if (statusOverride === 'pending') {
          updatePayload.approval_timestamp = null;
          updatePayload.approved_by = null;
        }
      }
      console.log('Saving submission with data:', prepared, 'status:', statusOverride);

      const update = supabase
        .from('form_submissions')
        .update(updatePayload)
        .eq('id', submission.id);
      // Row policies can reject a write by updating zero rows without returning an error.
      const { error } = responseEditor
        ? await update.eq('form_id', responseEditor.formId).select('id').single()
        : await update;

      if (error) {
        console.error('Error updating submission:', error);
        throw error;
      }

      console.log('Submission updated successfully');
      if (form && submission.form_reference_id === RISK_ASSESSMENT_QUESTION_REFERENCE_ID) {
        const projectId = (form as { project_id?: string; projectId?: string }).project_id ?? (form as { projectId?: string }).projectId;
        if (projectId) {
          syncQuestionLibraryTemplateAnswer(projectId, submission.id, prepared).catch((error) => {
            console.error('Question Library answer sync failed:', error);
          });
        }
      }
      notifyRecordChanged({
        id: submission.id,
        form_id: submission.form_id,
        submission_ref_id: submission.submission_ref_id,
        submitted_at: submission.submitted_at,
        approval_status: statusOverride || submission.approval_status,
        submission_data: prepared,
      }, submission.submission_data || {});

      // Log field-level changes to history (with on-behalf-of attribution if applicable)
      if (userProfile?.id && form?.fields) {
        try {
          const fieldLabels: Record<string, string> = {};
          form.fields.forEach((f) => { fieldLabels[f.id] = f.label || f.id; });
          const changes = detectRecordChanges(
            submission.submission_data || {},
            prepared,
            fieldLabels,
            form.fields,
            { getUserDisplayName, getGroupDisplayName }
          );
          if (changes.length > 0) {
            const projectIdForScope = (form as any).projectId ?? (form as any).project_id ?? null;
            const onBehalfId = actingAs && delegationCoversScope(form.id, projectIdForScope, submission.id)
              ? actingAs.id
              : null;
            await logRecordFieldChanges({
              submissionId: submission.id,
              changes,
              changedBy: userProfile.id,
              changeType: 'updated',
              onBehalfOfUserId: onBehalfId,
            });
          }
        } catch (histErr) {
          console.error('Record history log failed:', histErr);
        }
      }

      // Re-trigger workflows and form rules on resubmission
      if (form && userProfile?.id) {
        const enhancedFormData = {
          ...prepared,
          userEmail: userProfile.email || (formData as any).email,
          submittedBy: userProfile.id,
          submitterName: `${userProfile.first_name || ''} ${userProfile.last_name || ''}`.trim(),
          submissionRefId: submission.submission_ref_id,
          isResubmission: true,
        };
        Promise.all([
          WorkflowExecutionService.triggerWorkflowsForFormSubmission(
            form.id,
            enhancedFormData,
            submission.id,
            userProfile.id
          ),
          FormRuleWorkflowTrigger.evaluateAndTriggerWorkflows(
            form.id,
            enhancedFormData,
            submission.id,
            userProfile.id
          ),
        ]).catch((err) => console.error('Resubmission workflow trigger error:', err));
      }

      toast({
        title: "Submitted",
        description: "Record updated and workflows re-triggered.",
      });

      // Update local state
      setSubmission(prev => prev ? {
        ...prev,
        submission_data: prepared,
        ...(statusOverride ? { approval_status: statusOverride } : {})
      } : null);

      setIsEditing(false);
      responseEditor?.onSaved(submission.id, prepared);
    } catch (error) {
      console.error('Error updating submission:', error);
      toast({
        title: "Error",
        description: "Failed to update submission. Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (formData: Record<string, any>) => {
    // Handle form submission - for now just log
    console.log('Form submitted with data:', formData);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-muted-foreground">Loading submission...</div>
      </div>
    );
  }

  if (!submission || !form) {
    return (
      <div className="text-center py-12">
        <h2 className="text-2xl font-bold mb-2">Submission Not Found</h2>
        <p className="text-muted-foreground mb-4">The submission you're looking for doesn't exist or you don't have access to it.</p>
        {onBack && (
          <Button onClick={onBack}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back
          </Button>
        )}
      </div>
    );
  }

  // Initialize pages for navigation
  const allPages = form?.pages && form.pages.length > 0 
    ? form.pages 
    : [{ id: 'default', name: 'Form', order: 0, fields: form?.fields.map(f => f.id) || [] }];
  const pages = form ? visibleQuestionnairePages(allPages, form.fields, questionnaireCategoryState) : allPages;
  const currentPageIndex = pages.findIndex(p => p.id === currentPageId);
  const handlePageChange = (pageId: string) => {
    setCurrentPageId(pageId);
  };

  const handleFieldSelect = (field: FormField) => {
    setSelectedField(field);
  };

  const handleFieldHighlight = (fieldId: string) => {
    setHighlightedFieldId(fieldId);
    
    // Scroll to the field
    setTimeout(() => {
      const fieldElement = document.getElementById(`field-${fieldId}`);
      if (fieldElement) {
        fieldElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
    
    // Auto-clear highlight after 5 seconds
    setTimeout(() => {
      setHighlightedFieldId(null);
    }, 5000);
  };

  const navigateToMandatoryField = (issue: MandatoryFieldIssue) => {
    setMandatoryDialogOpen(false);
    if (issue.pageId && issue.pageId !== currentPageId) {
      setCurrentPageId(issue.pageId);
    }
    setTimeout(() => {
      handleFieldHighlight(issue.fieldId);
    }, 100);
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-2">


      {/*Action bar */}
      <div className='bg-card border rounded-lg px-3 py-2 space-y-2 shrink-0'>

        {/* Row 1: Form name/info on left, action buttons on right */}

        <div className='flex items-center justify-between'>
          <div className='flex items-center gap-3'>
            {onBack && (
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onBack}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}
            <div className='flex flex-col'>
              <h2 className='text-lg font-semibold'>{submission.form_name}</h2>
              <div className='flex items-center gap-4 text-sm text-muted-foreground'>
                <SubmissionRefDisplay
                submissionRefId={submission.submission_ref_id}
                submissionId={submission.id}
                formReferenceId={submission.form_reference_id}
                formName={submission.form_name}
                submissionPrefix={submission.form_submission_prefix}
                variant='default'
                />
                <div className='flex items-center gap-1'>
                  <Clock className='h-3 w-3'/>
                  <span>{new Date(submission.submitted_at).toLocaleString()}</span>

                </div>
              </div>

            </div>

          </div>

          {/* Action Buttons */}
          <div className='flex items-center gap-2 shrink-0'>
            {!isEditing && submission && form && (
              <>
                <RecordWorkflowButtons
                  formId={form.id}
                  submissionId={submission.id}
                  submissionData={formData}
                  submissionRefId={submission.submission_ref_id}
                />
                <ManualWorkflowTrigger
                  formId={form.id}
                  submissionId={submission.id}
                  submissionData={formData}
                  submissionRefId={submission.submission_ref_id}
                />
              </>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowCommentBox(true)}
            >
              <MessageSquare className="h-4 w-4 mr-1" />
              Comments
            </Button>

            {lifecycleFields.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowStageHistory(true)}
              >
                <Clock className="h-4 w-4 mr-1" />
                Stage History
              </Button>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowRecordHistory(true)}
            >
              <History className="h-4 w-4 mr-1 text-module-reports" />
              History
            </Button>

            {isEditing ? (
              <Button
                size="sm"
                onClick={() => handleSave(responseEditor ? undefined : 'pending')}
                disabled={saving}
              >
                <Send className="h-4 w-4 mr-1" />
                {responseEditor ? (saving ? 'Saving...' : 'Save Answer') : (saving ? 'Submitting...' : 'Submit')}
              </Button>
            ) : (
              <Button size="sm" onClick={() => setIsEditing(true)}>
                <Edit className="h-4 w-4 mr-1" />
                Edit
              </Button>
            )}

            {onBack && (
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                onClick={onBack}
                disabled={saving}
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>

        </div>
        {/* Row 2: Lifecycle bar spans the full row and resizes stages to the option count */}
       {lifecycleFields.length > 0 && (
  <div className="w-full mt-1">
    {lifecycleFields.map((field) => (
      <div key={field.id} className="w-full"> {/* Use w-full here */}
        <LifecycleStatusBar
          field={field}
          value={formData[field.id] || ''}
          readOnly
          disabled
          isEditing={false}
          submissionId={submission.id}
          formId={form?.id}
          hideHistoryButton
        />
      </div>
    ))}
  </div>
)}
        
  </div>
      

      {/* Action Bar */}
     {/* <div className="flex items-center justify-between bg-card border rounded-lg px-4 py-3 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="flex flex-col">
            <h2 className="text-lg font-semibold">{submission.form_name}</h2>
            <div className="flex items-center gap-4 text-sm text-muted-foreground">
              <SubmissionRefDisplay
                submissionRefId={submission.submission_ref_id}
                submissionId={submission.id}
                formReferenceId={submission.form_reference_id}
                formName={submission.form_name}
                variant="default"
              />
              <div className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                <span>{new Date(submission.submitted_at).toLocaleString()}</span>
              </div>
            </div>
          </div>*/}
          
            {/* Lifecycle Dropdown Fields */}
         {/* <div className="flex items-center gap-4 ml-4">
            {lifecycleFields.map((field) => (
              <LifecycleStatusBar
                key={field.id}
                field={field}
                value={formData[field.id] || ''}
                onChange={(value) => handleFieldChange(field.id, value)}
                disabled={saving}
                isEditing={isEditing}
                submissionId={submission.id}
                formId={form?.id}
              />
            ))}
          </div>
          
        </div>
        
        <div className="flex items-center gap-2">
          {isEditing ? (
            <>
              <Button 
                variant="outline" 
                size="icon"
                className="h-8 w-8"
                onClick={handleCancel}
                disabled={saving}
              >
                <X className="h-4 w-4" />
              </Button>
              <Button 
                size="sm" 
                onClick={handleSave}
                disabled={saving}
              >
                <Save className="h-4 w-4 mr-1" />
                {saving ? 'Saving...' : 'Save'}
              </Button>
            </>
          ) : (
            <>
              {submission && form && (
                <>
                  <RecordWorkflowButtons
                    formId={form.id}
                    submissionId={submission.id}
                    submissionData={formData}
                    submissionRefId={submission.submission_ref_id}
                  />
                  <ManualWorkflowTrigger
                    formId={form.id}
                    submissionId={submission.id}
                    submissionData={formData}
                    submissionRefId={submission.submission_ref_id}
                  />
                </>
              )}
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => setShowRecordHistory(true)}
              >
                <History className="h-4 w-4 mr-1 text-module-reports" />
                History
              </Button>
              <Button size="sm" onClick={() => setIsEditing(true)}>
                <Edit className="h-4 w-4 mr-1" />
                Edit
              </Button>
            </>
          )}
        </div>
      </div>*/}


      {/* Main Content Area with Navigation */}
      <div className={`grid gap-2 flex-1 min-h-0 ${ navigationVisible ? 'grid-cols-1 lg:grid-cols-4' : 'grid-cols-1' }`}>
        {/* Navigation Panel */}
        <div className={`${navigationVisible ? "lg:col-span-1" : ""} overflow-hidden min-h-0`}>
          <FormNavigationPanel
            pages={pages}
            fields={form.fields.filter(field =>
              (fieldStates[field.id]?.isVisible ?? field.isVisible) !== false
              && !calculationShownOnTarget(field, form.fields, fieldStates)
            )}
            currentPageId={currentPageId}
            selectedField={selectedField}
            onPageChange={handlePageChange}
            onFieldSelect={handleFieldSelect}
            onFieldHighlight={handleFieldHighlight}
            onToggleNavigation={() => setNavigationVisible(!navigationVisible)}
            isCollapsed={!navigationVisible}
            hideQuestionnaireGridFields
          />
        </div>

        {/* Form Fields - Professional Content */}
        <Card className={`flex flex-col overflow-hidden bg-card ${navigationVisible ? "lg:col-span-3" : "lg:col-span-4"}`}>
          <CardHeader className="p-0 sm:p-0 border-b bg-muted/50 shrink-0">
            {pages.length > 1 ? (
              <div className="flex items-center overflow-x-auto">
                {pages.map((page, idx) => (
                  <button
                    key={page.id}
                    onClick={() => handlePageChange(page.id)}
                    className={`relative flex-1 px-3 py-1 text-sm font-medium transition-all border-b-2 ${currentPageId === page.id ? 'border-primary text-primary bg-background' : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50'}`}
                  >
                    <span className="flex items-center justify-center gap-1.5">
                      <span className={`flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold ${currentPageId === page.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                        {idx + 1}
                      </span>
                      <span className="truncate">{page.name}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="px-3 py-1">
                <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Submission Data
                </CardTitle>
              </div>
            )}
          </CardHeader>
          <CardContent className="p-0 sm:p-0 flex-1 overflow-auto min-h-0">
            {/* Professional Form Content */}
            <div className="relative">
              <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-border to-transparent"></div>
              <div className="px-3 py-1.5 bg-card min-h-0">
                <div className="w-full space-y-3">
                  <SubmissionFormRenderer
                    form={form}
                    formData={formData}
                    fieldStates={fieldStates}
                    currentPageId={currentPageId}
                    onFieldChange={handleFieldChange}
                    onSubmit={handleSubmit}
                    formId={form.id}
                    currentSubmissionId={submissionId}
                    highlightedFieldId={highlightedFieldId}
                    errors={errors}
                    onRequestEdit={() => setIsEditing(true)}
                    calculations={calculations}
                  />
                </div>
              </div>
              <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-border to-transparent"></div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Record History Dialog */}
      <RecordHistoryDialog
        open={showRecordHistory}
        onOpenChange={setShowRecordHistory}
        submissionId={submissionId}
      />

      {/* Comment Box Dialog */}
      {form && (
        <SubmissionCommentBox
          open={showCommentBox}
          onOpenChange={setShowCommentBox}
          submissionId={submissionId}
          formFields={form.fields}
          formData={formData}
        />
      )}

      {/* Stage History Dialog - show first lifecycle field's history */}
      {lifecycleFields.length > 0 && showStageHistory && (
        <StageHistoryWrapper
          field={lifecycleFields[0]}
          submissionId={submissionId}
          open={showStageHistory}
          onClose={() => setShowStageHistory(false)}
        />
      )}

      <MandatoryFieldsDialog
        open={mandatoryDialogOpen}
        issues={mandatoryIssues}
        onClose={() => setMandatoryDialogOpen(false)}
        onNavigateToField={navigateToMandatoryField}
      />
    </div>
  );
}
