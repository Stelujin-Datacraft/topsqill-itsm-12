import { useFormCalculations } from '@/hooks/useFormCalculations';

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Form, FormField } from '@/types/form';
import { FormFieldsRenderer } from './FormFieldsRenderer';
import { calculationShownOnTarget, queryFieldSpansFormColumns } from '@/lib/calculationFieldDisplay';
import { FormPagination } from './FormPagination';
import { FormNavigationPanel } from './FormNavigationPanel';
import { AIAutoFillInput } from './form-fields/AIAutoFillInput';
import { CheckCircle, FileDown, ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { PublicHeader } from './PublicHeader';
import { RuleProcessor, RuleProcessingContext } from '@/utils/ruleProcessor';
import { useFormConditionIdentity } from './form-fields/FormConditionContext';
import { loadFormConditionIdentity } from '@/lib/form-condition-identity';
import { parseFormFields } from '@/utils/fieldReferenceParser';
import { useUniqueFieldValidation } from '@/hooks/useUniqueFieldValidation';
import { fieldSpansFormColumns } from '@/lib/crossReferenceLayout';
import { useEmailTemplates } from '@/hooks/useEmailTemplates';
import { MandatoryFieldsDialog } from './MandatoryFieldsDialog';
import { LifecycleStatusBar } from './LifecycleStatusBar';
import {
  collectMandatoryFieldIssues,
  type MandatoryFieldIssue,
} from '@/lib/formMandatoryValidation';
import { useLifecycleFields } from '@/hooks/useLifecycleFields';
import { collectFoundationValueErrors, collectHttpUrlErrors, collectSingleParentReferenceErrors, prepareSubmissionData } from '@/lib/formSubmitChecks';


interface FormViewLayoutRendererProps {
  form: Form;
  onSubmit: (formData: Record<string, any>) => void;
  showNavigation?: boolean;
  showPublicHeader?: boolean;
  canSubmit?: boolean;
}

export function FormViewLayoutRenderer({ 
  form, 
  onSubmit, 
  showNavigation = true,
  showPublicHeader = false,
  canSubmit = true,
}: FormViewLayoutRendererProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  // Initialize with draft from localStorage if available
  const [formData, setFormData] = useState<Record<string, any>>(() => {
    try {
      const savedDraft = localStorage.getItem(`form-draft-${form.id}`);
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        console.log('📂 Loaded draft from localStorage for form submission');
        return parsed;
      }
    } catch (error) {
      console.error('Error loading draft from localStorage:', error);
    }
    return {};
  });
  const calculations = useFormCalculations({ form, formData, setFormData });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [currentPageId, setCurrentPageId] = useState<string>('');
  const [selectedField, setSelectedField] = useState<FormField | null>(null);
  const [highlightedFieldId, setHighlightedFieldId] = useState<string | null>(null);
  const [navigationVisible, setNavigationVisible] = useState(showNavigation);
  const [fieldStates, setFieldStates] = useState<Record<string, {
    isVisible: boolean;
    isEnabled: boolean;
    isRequired?: boolean;
    label: string;
    options?: any[];
    tooltip?: string;
    errorMessage?: string;
  }>>({});
  const [formLocked, setFormLocked] = useState(false);
  const [submitAllowed, setSubmitAllowed] = useState(true);
  const [mandatoryDialogOpen, setMandatoryDialogOpen] = useState(false);
  const [mandatoryIssues, setMandatoryIssues] = useState<MandatoryFieldIssue[]>([]);
  const { sendTemplateEmail } = useEmailTemplates();
  const { version: conditionIdentityVersion } = useFormConditionIdentity(
    [...(Array.isArray(form.fieldRules) ? form.fieldRules : []), ...(Array.isArray(form.formRules) ? form.formRules : [])],
    user?.id,
  );

  // Initialize pages with proper type checking
  const pages = Array.isArray(form.pages) && form.pages.length > 0 
    ? form.pages 
    : [{ id: 'default', name: 'Page 1', order: 0, fields: form.fields?.map(f => f.id) || [] }];

  const lifecycleFields = useLifecycleFields(form.fields, formData);

  useEffect(() => {
    if (pages.length > 0 && !currentPageId) {
      setCurrentPageId(pages[0].id);
    }


    console.log("---------------------------------------------------------------------------------------------------------------")
    console.log(form)
        console.log("---------------------------------------------------------------------------------------------------------------")

  }, [pages, currentPageId]);

  // Initialize field states and default values for boolean fields
  useEffect(() => {
    const initialStates: Record<string, any> = {};
    const initialFormData: Record<string, any> = {};
    
    if (Array.isArray(form.fields)) {
      form.fields.forEach(field => {
        // Check if field is read-only from customConfig
        const isReadOnly = field.customConfig?.readOnly === true;
        
        initialStates[field.id] = {
          isVisible: field.isVisible ?? true,
          isEnabled: isReadOnly ? false : (field.isEnabled ?? true),
          
          label: field.label,
          options: field.options,
          tooltip: field.tooltip,
          errorMessage: field.errorMessage,
        };
        
        // Initialize boolean fields (checkbox, toggle, yes-no) with false if not already set
        const booleanFieldTypes = ['checkbox', 'toggle-switch', 'toggle', 'yes-no', 'boolean'];
        if (booleanFieldTypes.includes(field.type?.toLowerCase() || '')) {
          initialFormData[field.id] = field.defaultValue !== undefined ? field.defaultValue : false;
        } else if (field.defaultValue !== undefined && field.defaultValue !== '') {
          // Apply default value for other field types
          initialFormData[field.id] = field.defaultValue;
        }
      });
    }
    
    setFieldStates(initialStates);
    // Only set initial form data if formData is empty to avoid overwriting user input
    setFormData(prev => {
      const merged = { ...initialFormData };
      // Preserve any existing values
      Object.keys(prev).forEach(key => {
        if (prev[key] !== undefined) {
          merged[key] = prev[key];
        }
      });
      return merged;
    });
  }, [form.fields]);

  // Process FIELD rules when form data changes (instant/real-time actions)
  // Form rules are now processed ONLY on submit - see FormRuleWorkflowTrigger
  useEffect(() => {
    const fieldRules = Array.isArray(form.fieldRules) ? form.fieldRules : [];
    const formFields = Array.isArray(form.fields) ? form.fields : [];

    // Create rule processing context for field rules (instant actions only)
    const context: RuleProcessingContext = {
      formData,
      formFields,
      setFormData,
      setFieldStates,
      currentUserId: user?.id,
      onFormAction: async (action: string, value?: any) => {
        // Field rules can trigger these instant form-level actions
        switch (action) {
          case 'allowSubmit':
            setSubmitAllowed(true);
            break;
          case 'preventSubmit':
            setSubmitAllowed(false);
            break;
          case 'lockForm':
            setFormLocked(true);
            break;
          case 'unlockForm':
            setFormLocked(false);
            break;
          case 'redirect':
            if (value && typeof value === 'string') {
              window.location.href = value;
            }
            break;
          case 'changeFormHeader':
            console.log('Change form header:', value);
            break;
          case 'sendEmail':
            // Instant email sending for field rules
            try {
              const { templateId, recipients, templateData, emailTemplate } = value;
              
              const recipientEmails = recipients.map((r: any) => 
                typeof r === 'string' ? r : r.value
              );

              const templateDataObj = templateData.reduce((acc: Record<string, any>, item: any) => {
                acc[item.key] = item.value;
                return acc;
              }, {});

              const smtpConfigId = emailTemplate?.custom_params?.smtp_config_id;

              await sendTemplateEmail({
                templateId,
                recipients: recipientEmails,
                templateData: templateDataObj,
                smtpConfigId: smtpConfigId,
                triggerContext: {
                  trigger_type: 'field_rule',
                  form_id: form.id,
                  form_data: formData,
                }
              });
            } catch (error) {
              console.error('Failed to send email via field rule:', error);
            }
            break;
          default:
            console.log('Field rule action:', action, value);
        }
      }
    };

    // Process field rules only (instant/real-time actions)
    if (fieldRules.length > 0) {
      const processedStates = RuleProcessor.processFieldRules(fieldRules, context);
      setFieldStates(processedStates);
    }

    // NOTE: Form rules are NO LONGER processed here - they trigger on submit only
    // See FormRuleWorkflowTrigger.evaluateAndTriggerWorkflows
  }, [formData, form.fieldRules, form.fields, user?.id, conditionIdentityVersion]);

  const handleFieldChange = (fieldId: string, value: any) => {
    setFormData(prev => ({
      ...prev,
      [fieldId]: value
    }));

    // Clear error when user starts typing
    if (errors[fieldId]) {
      setErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[fieldId];
        return newErrors;
      });
    }
  };

  const validateForm = (data: Record<string, any> = formData): { ok: boolean; issues: MandatoryFieldIssue[]; errors: Record<string, string> } => {
    const newErrors: Record<string, string> = {};
    const safeFields = Array.isArray(form.fields) ? form.fields : [];

    const issues = collectMandatoryFieldIssues({
      fields: safeFields,
      pages,
      formData: data,
      fieldStates,
    });

    issues.forEach((issue) => {
      newErrors[issue.fieldId] = `${issue.fieldName} is required`;
    });

    Object.assign(newErrors, collectHttpUrlErrors(safeFields, data));
    Object.assign(newErrors, collectSingleParentReferenceErrors(safeFields, data));
    Object.assign(newErrors, collectFoundationValueErrors(safeFields, data));

    safeFields.forEach(field => {
      const value = data[field.id];
      const fieldState = fieldStates[field.id];

      if (!fieldState?.isVisible || !fieldState?.isEnabled) {
        return;
      }

      // Email validation
      if (field.type === 'email' && value) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(value)) {
          newErrors[field.id] = 'Please enter a valid email address';
        }
      }

      // Number validation
      if (field.type === 'number' && value !== undefined && value !== '') {
        const numValue = Number(value);
        if (isNaN(numValue)) {
          newErrors[field.id] = 'Please enter a valid number';
        } else if (field.validation) {
          if (field.validation.min !== undefined && numValue < field.validation.min) {
            newErrors[field.id] = `Value must be at least ${field.validation.min}`;
          }
          if (field.validation.max !== undefined && numValue > field.validation.max) {
            newErrors[field.id] = `Value must be at most ${field.validation.max}`;
          }
        }
      }
    });

    setErrors(newErrors);
    return { ok: Object.keys(newErrors).length === 0, issues, errors: newErrors };
  };

  const showFirstFieldError = (fieldErrors: Record<string, string>) => {
    const [fieldId, message] = Object.entries(fieldErrors)[0] || [];
    if (!fieldId) return;
    const field = (Array.isArray(form.fields) ? form.fields : []).find((item) => item.id === fieldId);
    const pageId = pages.find((page) => Array.isArray(page.fields) && page.fields.includes(fieldId))?.id;
    const others = Object.keys(fieldErrors).length - 1;
    toast.error(`${field?.label || 'A field'}: ${message}${others > 0 ? ` (and ${others} more)` : ''}`);
    if (pageId && pageId !== currentPageId) setCurrentPageId(pageId);
    setTimeout(() => handleFieldHighlight(fieldId), 100);
  };

  const navigateToMandatoryField = (issue: MandatoryFieldIssue) => {
    setMandatoryDialogOpen(false);
    if (issue.pageId && issue.pageId !== currentPageId) {
      setCurrentPageId(issue.pageId);
    }
    // Allow page render before scrolling
    setTimeout(() => {
      handleFieldHighlight(issue.fieldId);
    }, 100);
  };

  const { validateUniqueFields, isValidating } = useUniqueFieldValidation();

  const handleFormSubmit = async (submissionData: Record<string, any>) => {
    if (isSubmitting || isValidating) return;

    if (formLocked) {
      toast.error('This form is currently locked and cannot be submitted.');
      return;
    }

    if (!submitAllowed) {
      toast.error('Form submission is currently blocked by rules.');
      return;
    }

    const fields = Array.isArray(form.fields) ? form.fields : [];
    const calculated = calculations ? await calculations.beforeSave(submissionData) : submissionData;
    const prepared = prepareSubmissionData(fields, calculated);
    setFormData(prepared);

    const validation = validateForm(prepared);
    if (!validation.ok) {
      if (validation.issues.length > 0) {
        setMandatoryIssues(validation.issues);
        setMandatoryDialogOpen(true);
      } else {
        showFirstFieldError(validation.errors);
      }
      return;
    }

    const conditionIdentity = await loadFormConditionIdentity(
      (Array.isArray(form.formRules) ? form.formRules : []).filter(r => r?.isActive && r.action === 'preventSubmit'),
      user?.id,
    );
    const blocks = RuleProcessor.preventSubmitMessages(form.formRules, prepared, fields,
      conditionIdentity.userId ? conditionIdentity : undefined);
    if (blocks.length > 0) {
      const blockErrors: Record<string, string> = {};
      blocks.forEach((block) => {
        if (block.fieldId) blockErrors[block.fieldId] = block.message;
      });
      setErrors((prev) => ({ ...prev, ...blockErrors }));
      toast.error(blocks[0].message);
      return;
    }

    // Validate unique fields
    const uniqueValidationResults = await validateUniqueFields(
      form.id,
      fields,
      prepared,
      undefined // No submissionId when creating new submission
    );

    // Check if any unique field validation failed
    const uniqueFieldErrors: Record<string, string> = {};
    let hasUniqueFieldErrors = false;

    Object.entries(uniqueValidationResults).forEach(([fieldId, result]) => {
      if (!result.isValid && result.error) {
        uniqueFieldErrors[fieldId] = result.error;
        hasUniqueFieldErrors = true;
      }
    });

    if (hasUniqueFieldErrors) {
      setErrors(prev => ({ ...prev, ...uniqueFieldErrors }));
      showFirstFieldError(uniqueFieldErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit(prepared);
      // Clear draft from localStorage after successful submission
      localStorage.removeItem(`form-draft-${form.id}`);
      console.log('🗑️ Cleared draft from localStorage after successful submission');
      setIsSubmitted(true);
    } catch (error) {
      console.error('Error submitting form:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSave = async (formDataToSave: Record<string, any>) => {
    try {
      localStorage.setItem(`form-draft-${form.id}`, JSON.stringify(formDataToSave));
      toast.success('Form saved as draft');
    } catch (error) {
      console.error('Error saving form:', error);
      toast.error('Failed to save form');
    }
  };

  const getCurrentPageFields = () => {
    const safeFormFields = Array.isArray(form.fields) ? form.fields : [];
    if (!currentPageId || pages.length === 0) return safeFormFields;
    
    const currentPage = pages.find(p => p.id === currentPageId);
    if (!currentPage || !Array.isArray(currentPage.fields)) return safeFormFields;
    
    // Filter fields and sort by the order in pages.fields
    const filteredFields = safeFormFields.filter(field => currentPage.fields.includes(field.id));
    return filteredFields.sort((a, b) => {
      const aIndex = currentPage.fields.indexOf(a.id);
      const bIndex = currentPage.fields.indexOf(b.id);
      return aIndex - bIndex;
    });
  };

  const handlePageChange = (pageId: string) => {
    setCurrentPageId(pageId);
  };

  const currentPageIndex = Array.isArray(pages) ? pages.findIndex(p => p.id === currentPageId) : -1;

  const handlePrevious = () => {
    if (currentPageIndex > 0) {
      setCurrentPageId(pages[currentPageIndex - 1].id);
    }
  };

  const handleNext = () => {
    if (currentPageIndex < pages.length - 1) {
      setCurrentPageId(pages[currentPageIndex + 1].id);
    }
  };

  const handleFieldHighlight = (fieldId: string) => {
    setHighlightedFieldId(fieldId);
    
    // Scroll to the field
    const fieldElement = document.getElementById(`field-${fieldId}`);
    if (fieldElement) {
      fieldElement.scrollIntoView({ 
        behavior: 'smooth', 
        block: 'center',
        inline: 'nearest'
      });
    }
    
    // Auto-clear highlight after 5 seconds
    setTimeout(() => {
      setHighlightedFieldId(null);
    }, 5000);
  };

  const handlePrint = () => {
    window.print();
  };

  // Handle AI Auto-Fill - applies filled values to form
  const handleAIAutoFill = (filledValues: Record<string, any>) => {
    setFormData(prev => ({ ...prev, ...filledValues }));
  };

  // Enhanced field rendering logic for proper layout handling - EXACT COPY from FormPreview
  const renderFieldsWithSmartLayout = () => {
    const currentFields = getCurrentPageFields();
    const columns = (form.layout?.columns as 1 | 2 | 3) || 1;
    const renderedElements: React.ReactNode[] = [];
    let standardFieldsBuffer: FormField[] = [];
    let elementIndex = 0;

    // Create parsed field references for calculated fields
    const allFormFields = Array.isArray(form.fields) 
      ? parseFormFields(form.fields, form.reference_id || form.name || 'form')
      : [];

    // Check if field is full-width based on type or explicit setting
    const isFullWidthField = (field: FormField) => {
      const fullWidthTypes = ['header', 'description', 'section-break', 'horizontal-line', 'rich-text', 'record-table', 
        'cross-reference', 'matrix-grid', 'child-cross-reference', 'approval', 'geo-location', 'query-field', 'workflow-trigger'];
      if (field.type === 'query-field') {
        return queryFieldSpansFormColumns(field, Array.isArray(form.fields) ? form.fields : []) || Boolean(field.isFullWidth) || field.fieldCategory === 'full-width';
      }
      return fieldSpansFormColumns(field, fullWidthTypes);
    };

    // Flush standard fields into a proper grid
    const flushStandardFields = () => {
      if (standardFieldsBuffer.length > 0) {
        // Apply columns directly without responsive breakpoints for consistent layout
        const gridCols = columns === 1 ? 'grid-cols-1' : 
                        columns === 2 ? 'grid-cols-2 print-cols-2' : 
                        'grid-cols-3 print-cols-3';
        
        renderedElements.push(
          <div key={`standard-grid-${elementIndex++}`} className={`grid ${gridCols} items-start gap-6`} data-print-columns={columns}>
            {standardFieldsBuffer.map(field => (
              <div key={field.id} className="min-w-0 w-full space-y-2">
                <FormFieldsRenderer
                  fields={[field]}
                  formData={formData}
                  errors={errors}
                  fieldStates={fieldStates}
                  columns={1}
                  onFieldChange={handleFieldChange}
                  calculations={calculations}
                  onSubmit={handleFormSubmit}
                  onSave={handleSave}
                  showButtons={false}
                  allFormFields={allFormFields}
                  highlightedFieldId={highlightedFieldId}
                  formId={form.id}
                  formFields={Array.isArray(form.fields) ? form.fields : []}
                  showAIAutoFill={false}
                />
              </div>
            ))}
          </div>
        );
        standardFieldsBuffer = [];
      }
    };

    // Process each field with smart layout logic
    currentFields.forEach((field) => {
      const fieldState = fieldStates[field.id];
      const isVisible = fieldState?.isVisible ?? field.isVisible ?? true;

      if (!isVisible) return;
      if (calculationShownOnTarget(field, Array.isArray(form.fields) ? form.fields : [], fieldStates)) return;

      if (isFullWidthField(field)) {
        // Flush any buffered standard fields first
        flushStandardFields();
        
        // Render full-width field in its own container
        renderedElements.push(
          <div key={`fullwidth-${field.id}`} className="w-full">
            <FormFieldsRenderer
              fields={[field]}
              formData={formData}
              errors={errors}
              fieldStates={fieldStates}
              columns={1}
              onFieldChange={handleFieldChange}
              calculations={calculations}
              onSubmit={handleFormSubmit}
              onSave={handleSave}
              showButtons={false}
              allFormFields={allFormFields}
              highlightedFieldId={highlightedFieldId}
              formId={form.id}
              formFields={Array.isArray(form.fields) ? form.fields : []}
              showAIAutoFill={false}
            />
          </div>
        );
      } else {
        // Buffer standard field for grid layout
        standardFieldsBuffer.push(field);
      }
    });

    // Flush any remaining standard fields
    flushStandardFields();

    return renderedElements;
  };

  if (isSubmitted) {
    return (
      <div className="min-h-screen bg-background">
        {showPublicHeader && <PublicHeader />}
        <div className="container mx-auto px-4 py-8">
          <Card>
            <CardContent className="py-12 text-center">
              <CheckCircle className="h-16 w-16 text-green-600 mx-auto mb-4" />
              <h2 className="text-2xl font-bold text-green-600 mb-2">Form Submitted Successfully!</h2>
              <p className="text-muted-foreground mb-6">
                Thank you for your submission. We'll get back to you soon.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const mainContent = (
    <>
    <div className={`grid gap-2 h-full print:block ${ navigationVisible ? 'grid-cols-1 lg:grid-cols-4' : 'grid-cols-1' }`}>
      {/* Navigation Panel - independent scroll */}
      {showNavigation && (
        <div className={`print:hidden ${navigationVisible ? "lg:col-span-1" : ""} h-full overflow-hidden`}>
          <FormNavigationPanel
            pages={pages}
            fields={(Array.isArray(form.fields) ? form.fields : []).filter((field) => !calculationShownOnTarget(field, form.fields || [], fieldStates))}
            currentPageId={currentPageId}
            selectedField={selectedField}
            onPageChange={handlePageChange}
            onFieldSelect={setSelectedField}
            onFieldHighlight={handleFieldHighlight}
            onToggleNavigation={() => setNavigationVisible(!navigationVisible)}
            isCollapsed={!navigationVisible}
            hideQuestionnaireGridFields
          />
        </div>
      )}
      
      {/* Professional Form Content - independent scroll */}
      <div className={`print:col-span-1 ${navigationVisible && showNavigation ? "lg:col-span-3" : "lg:col-span-4"} h-full overflow-hidden flex flex-col`}>
        <Card className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-gray-950">
          <CardHeader className="pb-4 border-b bg-slate-50/80 dark:bg-gray-900/80 shrink-0">
           <CardTitle className="flex flex-col gap-1">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 leading-tight font-['Inter',system-ui,sans-serif]">
                    {form.name}
                  </h1>
                </div>
                <div className="flex items-center gap-2 shrink-0 print:hidden">
                  <Button
                    onClick={() => navigate(-1)}
                    variant="outline"
                    size="sm"
                    className="flex items-center gap-1"
                  >
                    <ArrowLeft className="h-4 w-4 text-module-workflows" />
                    Back
                  </Button>
                  <AIAutoFillInput
                    formFields={Array.isArray(form.fields) ? form.fields : []}
                    currentValues={formData}
                    formName={form.name}
                    formDescription={form.description}
                    onAutoFill={handleAIAutoFill}
                  />
                  <Button
                    onClick={handlePrint}
                    variant="outline"
                    size="sm"
                    className="flex items-center gap-2"
                  >
                    <FileDown className="h-4 w-4 text-module-workflows" />
                    Save as PDF
                  </Button>
                </div>
              </div>
            </CardTitle>

          </CardHeader>
          <CardContent className="p-0 flex-1 overflow-y-auto min-h-0 scrollbar-xs">
            {/* Professional Form Header with Light Lines */}
            <div className="relative">
              <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-slate-200 dark:via-slate-700 to-transparent"></div>
            </div>
            
            {/* Lifecycle / Status — visible immediately; read-only mirror of Status dropdown */}
            {lifecycleFields.length > 0 && (
              <div className="px-6 py-3 bg-white dark:bg-gray-950 border-b border-slate-100 dark:border-slate-800">
                <div className="w-full space-y-3">
                  {lifecycleFields.map((field) => (
                    <LifecycleStatusBar
                      key={field.id}
                      field={field}
                      value={formData[field.id] || field.defaultValue || ''}
                      readOnly
                      disabled
                      isEditing={false}
                      formId={form.id}
                      hideHistoryButton
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Page Navigation Section */}
            {pages.length > 1 && (
              <div className="px-4 py-4 bg-white dark:bg-gray-950 border-b border-slate-100 dark:border-slate-800">
                <div className="w-full">
                  <FormPagination
                    pages={pages}
                    currentPageId={currentPageId}
                    currentPageIndex={currentPageIndex}
                    onPageChange={handlePageChange}
                    onPrevious={handlePrevious}
                    onNext={handleNext}
                    readOnly={true}
                  />
                </div>
              </div>
            )}
            
            {/* Form Fields Section */}
            <div className="relative">
              <div className="px-6 py-4 bg-white dark:bg-gray-950">
                <div className="w-full space-y-8">
                  {renderFieldsWithSmartLayout()}
                </div>
              </div>
            </div>
          </CardContent>
          
          {/* Sticky Action Buttons at Bottom */}
          <div className="shrink-0 px-6 py-4 bg-slate-50/80 dark:bg-gray-900/50 border-t border-slate-200 dark:border-slate-700">
            <div className="w-full">
              {!canSubmit && (
                <div className="mb-3 text-xs text-muted-foreground text-right">
                  You have view-only access to this form.
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-3 justify-end">
                <Button 
                  variant="outline" 
                  size="default"
                  onClick={() => canSubmit && handleSave(formData)}
                  disabled={!canSubmit}
                  className="px-6 py-2 text-sm font-medium border-slate-300 dark:border-slate-600 hover:border-slate-400 dark:hover:border-slate-500 bg-white dark:bg-gray-950 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-200"
                >
                  Save Draft
                </Button>
                <Button 
                  size="default"
                  onClick={() => canSubmit && handleFormSubmit(formData)}
                  disabled={isSubmitting || !canSubmit}
                  className="px-6 py-2 text-sm font-medium bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 transition-colors duration-200"
                >
                  {isSubmitting ? 'Submitting...' : 'Submit Form'}
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>

      <MandatoryFieldsDialog
        open={mandatoryDialogOpen}
        issues={mandatoryIssues}
        onClose={() => setMandatoryDialogOpen(false)}
        onNavigateToField={navigateToMandatoryField}
      />
    </>
  );

  if (showPublicHeader) {
    return (
      <div className="min-h-screen bg-background">
        <PublicHeader />
        <div className="container mx-auto px-4 py-8">
          {mainContent}
        </div>
      </div>
    );
  }

  return <div className="p-2 h-full">{mainContent}</div>;
}