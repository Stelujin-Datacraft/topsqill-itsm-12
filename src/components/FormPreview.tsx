import { useFormCalculations } from '@/hooks/useFormCalculations';

import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { RuleProcessor, RuleProcessingContext } from '@/utils/ruleProcessor';
import { useFormConditionIdentity } from './form-fields/FormConditionContext';
import { Button } from '@/components/ui/button';
import { Form, FormField } from '@/types/form';
import { FormFieldsRenderer } from './FormFieldsRenderer';
import { calculationShownOnTarget, queryFieldSpansFormColumns } from '@/lib/calculationFieldDisplay';
import { FormPagination } from './FormPagination';
import { FormNavigationPanel } from './FormNavigationPanel';
import { AIAutoFillInput } from './form-fields/AIAutoFillInput';
import { Separator } from '@/components/ui/separator';
import { validateFieldValue } from '@/utils/fieldValidation';
import { LifecycleStatusBar } from './LifecycleStatusBar';
import { useLifecycleFields } from '@/hooks/useLifecycleFields';
import { fieldSpansFormColumns } from '@/lib/crossReferenceLayout';

interface FormPreviewProps {
  form: Form;
  showNavigation?: boolean;
}

export function FormPreview({ form, showNavigation = false }: FormPreviewProps) {
  const [formData, setFormData] = useState<Record<string, any>>({});
  const calculations = useFormCalculations({ form, formData, setFormData });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [currentPageId, setCurrentPageId] = useState<string>('');
  const [selectedField, setSelectedField] = useState<FormField | null>(null);
  const [highlightedFieldId, setHighlightedFieldId] = useState<string | null>(null);
  const [navigationVisible, setNavigationVisible] = useState(showNavigation);
  const [fieldStates, setFieldStates] = useState<Record<string, {
    isVisible: boolean;
    isEnabled: boolean;
    label: string;
    options?: any[];
    tooltip?: string;
    errorMessage?: string;
  }>>({});
  const [formLocked, setFormLocked] = useState(false);
  const [submitAllowed, setSubmitAllowed] = useState(true);
  const { version: conditionIdentityVersion } = useFormConditionIdentity(form.fieldRules);

  // Initialize pages and current page with proper array checks
  const formFields = Array.isArray(form.fields) ? form.fields : [];
  const pages = Array.isArray(form.pages) && form.pages.length > 0 
    ? form.pages 
    : [{ id: 'default', name: 'Form', order: 0, fields: formFields.map(f => f.id) }];
  const currentPageIndex = Array.isArray(pages) ? pages.findIndex(p => p.id === currentPageId) : -1;

  const lifecycleFields = useLifecycleFields(form.fields, formData);

  useEffect(() => {
    if (pages.length > 0 && !currentPageId) {
      setCurrentPageId(pages[0].id);
    }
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
        
        // Initialize boolean fields (checkbox, toggle, yes-no) with their default value
        const booleanFieldTypes = ['checkbox', 'toggle-switch', 'toggle', 'yes-no', 'boolean'];
        if (booleanFieldTypes.includes(field.type?.toLowerCase() || '')) {
          // For boolean fields, explicitly check for true/false values
          if (field.defaultValue === true || field.defaultValue === 'true') {
            initialFormData[field.id] = true;
          } else {
            initialFormData[field.id] = false;
          }
        } else if (field.type?.toLowerCase() === 'slider') {
          // Slider uses customConfig for min value as default
          const sliderMin = field.customConfig?.min ?? 0;
          initialFormData[field.id] = field.defaultValue !== undefined && field.defaultValue !== '' 
            ? Number(field.defaultValue) 
            : sliderMin;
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

  // Process field rules when form data changes
  useEffect(() => {
    if (!Array.isArray(form.fieldRules) || form.fieldRules.length === 0) return;

    // Start with fresh field states to ensure all fields maintain their visibility
    const newFieldStates: Record<string, any> = {};
    if (Array.isArray(form.fields)) {
      form.fields.forEach(field => {
        // Check if field is read-only from customConfig
        const isReadOnly = field.customConfig?.readOnly === true;
        
        newFieldStates[field.id] = {
          isVisible: field.isVisible ?? true,
          isEnabled: isReadOnly ? false : (field.isEnabled ?? true),
          label: field.label,
          options: field.options,
          tooltip: field.tooltip,
          errorMessage: field.errorMessage,
        };
      });
    }
    
    form.fieldRules.forEach((rule) => {
      if (!rule.isActive) return;

      // Check user-scoping - in preview mode, apply all rules
      // (user scoping is enforced in live form via ruleProcessor)

      const targetField = Array.isArray(form.fields) ? form.fields.find(f => f.id === rule.targetFieldId) : null;
      if (!targetField) return;

      // Evaluate the rule using the new expression system
      const conditionMet = RuleProcessor.evaluateFieldRuleExpression(
        rule, 
        formData, 
        form.fields.map(f => ({ 
          id: f.id, 
          label: f.label, 
          type: f.type,
          isVisible: f.isVisible,
          isEnabled: f.isEnabled
        }))
      );

      // Apply action if condition is met
      if (conditionMet) {
        switch (rule.action) {
          case 'show':
            newFieldStates[rule.targetFieldId] = {
              ...newFieldStates[rule.targetFieldId],
              isVisible: true
            };
            break;
          case 'hide':
            newFieldStates[rule.targetFieldId] = {
              ...newFieldStates[rule.targetFieldId],
              isVisible: false
            };
            break;
          case 'enable':
            newFieldStates[rule.targetFieldId] = {
              ...newFieldStates[rule.targetFieldId],
              isEnabled: true
            };
            break;
          case 'disable':
            newFieldStates[rule.targetFieldId] = {
              ...newFieldStates[rule.targetFieldId],
              isEnabled: false
            };
            break;
          case 'changeLabel':
            if (rule.actionValue) {
              newFieldStates[rule.targetFieldId] = {
                ...newFieldStates[rule.targetFieldId],
                label: rule.actionValue.toString()
              };
            }
            break;
          case 'changeOptions':
            if (rule.actionValue && Array.isArray(rule.actionValue)) {
              newFieldStates[rule.targetFieldId] = {
                ...newFieldStates[rule.targetFieldId],
                options: rule.actionValue
              };
            }
            break;
          case 'showTooltip':
            if (rule.actionValue) {
              newFieldStates[rule.targetFieldId] = {
                ...newFieldStates[rule.targetFieldId],
                tooltip: rule.actionValue.toString()
              };
            }
            break;
          case 'showError':
            if (rule.actionValue) {
              newFieldStates[rule.targetFieldId] = {
                ...newFieldStates[rule.targetFieldId],
                errorMessage: rule.actionValue.toString()
              };
            }
            break;
          case 'setDefault':
            if (rule.actionValue) {
              setFormData(prev => ({
                ...prev,
                [rule.targetFieldId]: rule.actionValue
              }));
            }
            break;
          case 'clearValue':
            setFormData(prev => ({
              ...prev,
              [rule.targetFieldId]: ''
            }));
            break;
        }
      } else {
        // Reset to original field state if condition is not met
        const originalField = Array.isArray(form.fields) ? form.fields.find(f => f.id === rule.targetFieldId) : null;
        if (originalField) {
          newFieldStates[rule.targetFieldId] = {
            ...newFieldStates[rule.targetFieldId],
            isVisible: originalField.isVisible,
            isEnabled: originalField.isEnabled,
            label: originalField.label,
            options: originalField.options,
            tooltip: originalField.tooltip,
            errorMessage: originalField.errorMessage,
          };
        }
      }
    });

    setFieldStates(newFieldStates);
  }, [formData, form.fieldRules, form.fields, conditionIdentityVersion]);

  const handleFieldChange = (fieldId: string, value: any) => {
    setFormData(prev => ({
      ...prev,
      [fieldId]: value
    }));

    // Real-time validation
    const field = form.fields.find(f => f.id === fieldId);
    if (field) {
      const error = validateFieldValue(field, value);
      setErrors(prev => {
        if (error) {
          return { ...prev, [fieldId]: error };
        }
        const newErrors = { ...prev };
        delete newErrors[fieldId];
        return newErrors;
      });
    }
  };

  const getCurrentPageFields = () => {
    const safeFormFields = Array.isArray(form.fields) ? form.fields : [];
    if (!currentPageId || !Array.isArray(pages) || pages.length === 0) return safeFormFields;
    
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

  const handlePrevious = () => {
    if (Array.isArray(pages) && currentPageIndex > 0) {
      setCurrentPageId(pages[currentPageIndex - 1].id);
    }
  };

  const handleNext = () => {
    if (Array.isArray(pages) && currentPageIndex < pages.length - 1) {
      setCurrentPageId(pages[currentPageIndex + 1].id);
    }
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

  // Handle AI Auto-Fill - applies filled values to form
  const handleAIAutoFill = (filledValues: Record<string, any>) => {
    setFormData(prev => ({ ...prev, ...filledValues }));
  };

  // Enhanced field rendering logic for proper layout handling
  const renderFieldsWithSmartLayout = () => {
    const currentFields = getCurrentPageFields();
    const columns = (form.layout?.columns as 1 | 2 | 3) || 1;
    const renderedElements: React.ReactNode[] = [];
    let standardFieldsBuffer: FormField[] = [];
    let elementIndex = 0;

    // Check if field is full-width based on type or explicit setting
    const isFullWidthField = (field: FormField) => {
      const fullWidthTypes = ['header', 'description', 'section-break', 'horizontal-line', 'rich-text', 'record-table', 'matrix-grid', 
        'cross-reference', 'child-cross-reference', 'approval', 'geo-location', 'query-field', 'workflow-trigger'];
      if (field.type === 'query-field') {
        return queryFieldSpansFormColumns(field, Array.isArray(form.fields) ? form.fields : []) || Boolean(field.isFullWidth) || field.fieldCategory === 'full-width';
      }
      return fieldSpansFormColumns(field, fullWidthTypes);
    };

    // Flush standard fields into a proper grid
    const flushStandardFields = () => {
      if (standardFieldsBuffer.length > 0) {
        // Apply columns directly without responsive breakpoints so they work in narrow containers
        const gridCols = columns === 1 ? 'grid-cols-1' : 
                        columns === 2 ? 'grid-cols-2 print-cols-2' : 
                        'grid-cols-3 print-cols-3';
        
        renderedElements.push(
          <div key={`standard-grid-${elementIndex++}`} className={`grid ${gridCols} gap-6`} data-print-columns={columns}>
            {standardFieldsBuffer.map(field => (
              <div key={field.id} className="space-y-2">
                <FormFieldsRenderer
                  fields={[field]}
                  formData={formData}
                  errors={errors}
                  fieldStates={fieldStates}
                  columns={1}
                  onFieldChange={handleFieldChange}
                  calculations={calculations}
                  onSubmit={() => {}}
                  showButtons={false}
                  formId={form.id}
                  formFields={Array.isArray(form.fields) ? form.fields : []}
                  highlightedFieldId={highlightedFieldId}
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
              onSubmit={() => {}}
              showButtons={false}
              formId={form.id}
              formFields={Array.isArray(form.fields) ? form.fields : []}
              highlightedFieldId={highlightedFieldId}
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

  const columns = (form.layout?.columns as 1 | 2 | 3) || 1;

  if (showNavigation) {
    return (
      <div className={`grid gap-6 h-full ${ navigationVisible ? 'grid-cols-1 lg:grid-cols-4' : 'grid-cols-1' }`}>
        {/* Navigation Panel - independent scroll */}
        <div className={`${navigationVisible ? "lg:col-span-1" : ""} h-full overflow-hidden`}>
          <FormNavigationPanel
            pages={Array.isArray(pages) ? pages : []}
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
        
        {/* Professional Preview Content - independent scroll */}
        <div className={`${navigationVisible ? "lg:col-span-3" : "lg:col-span-4"} h-full overflow-hidden flex flex-col`}>
          <Card className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-gray-950">
            <CardHeader className="pb-4 border-b bg-slate-50/80 dark:bg-gray-900/80">
              <CardTitle className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <CardTitle className="flex flex-col gap-1">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 leading-tight font-['Inter',system-ui,sans-serif]">
                        {form.name}
                      </h1>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <AIAutoFillInput
                        formFields={Array.isArray(form.fields) ? form.fields : []}
                        currentValues={formData}
                        formName={form.name}
                        formDescription={form.description}
                        onAutoFill={handleAIAutoFill}
                      />
                    </div>
                  </div>
                </CardTitle>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 flex-1 overflow-y-auto min-h-0 scrollbar-xs">
              {/* Professional Form Header with Light Lines */}
              <div className="relative">
                <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-slate-200 dark:via-slate-700 to-transparent"></div>
                {/* <div className="px-6 py-12 bg-white dark:bg-gray-950"> */}
                  {/* <div className="w-full text-left space-y-4">
                    <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 leading-tight font-['Inter',system-ui,sans-serif]">
                      {form.name}
                    </h1>
                    {form.description && (
                      <p className="text-lg text-slate-600 dark:text-slate-300 leading-relaxed font-['Inter',system-ui,sans-serif] font-normal">
                        {form.description}
                      </p>
                    )}
                  </div> */}
                {/* </div> */}
                <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-slate-200 dark:via-slate-700 to-transparent"></div>
              </div>
              
              {/* Lifecycle / Status — read-only mirror of Status dropdown */}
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
              
              <div className="relative">
                <div className="px-6 py-4 bg-white dark:bg-gray-950">
                  <div className="w-full space-y-8">
                    {renderFieldsWithSmartLayout()}
                  </div>
                </div>
                <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-slate-200 dark:via-slate-700 to-transparent"></div>
              </div>
            </CardContent>
            
            {/* Sticky Action Buttons */}
            <div className="shrink-0 px-6 py-4 bg-slate-50/80 dark:bg-gray-900/50 border-t border-slate-200 dark:border-slate-700">
              <div className="w-full">
                <div className="flex flex-col sm:flex-row gap-3 justify-end">
                  <Button 
                    variant="outline" 
                    size="default"
                    className="px-6 py-2 text-sm font-medium border-slate-300 dark:border-slate-600 hover:border-slate-400 dark:hover:border-slate-500 bg-white dark:bg-gray-950 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-200"
                    disabled
                  >
                    Save Draft 
                  </Button>
                  <Button 
                    size="default"
                    className="px-6 py-2 text-sm font-medium bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 transition-colors duration-200"
                    disabled
                  >
                    Submit Form
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <Card className="h-full flex flex-col overflow-hidden bg-white dark:bg-gray-950">
      <CardHeader className="pb-4 border-b bg-slate-50/80 dark:bg-gray-900/80 shrink-0">
        <CardTitle className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          Form Preview
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0 flex-1 overflow-y-auto min-h-0">
        {/* Professional Form Header with Light Lines */}
        <div className="relative">
          <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-slate-200 dark:via-slate-700 to-transparent"></div>
          <div className="px-6 py-12 bg-white dark:bg-gray-950">
            <div className="w-full text-left space-y-4">
              <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 leading-tight font-['Inter',system-ui,sans-serif]">
                {form.name}
              </h1>
            </div>
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-slate-200 dark:via-slate-700 to-transparent"></div>
        </div>

        {/* Lifecycle / Status — read-only mirror of Status dropdown */}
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
        
        <div className="relative">
          <div className="px-6 py-4 bg-white dark:bg-gray-950">
            <div className="w-full space-y-8">
              {renderFieldsWithSmartLayout()}
            </div>
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-slate-200 dark:via-slate-700 to-transparent"></div>
        </div>
      </CardContent>
      
      {/* Sticky Action Buttons */}
      <div className="shrink-0 px-6 py-4 bg-slate-50/80 dark:bg-gray-900/50 border-t border-slate-200 dark:border-slate-700">
        <div className="w-full">
          <div className="flex flex-col sm:flex-row gap-3 justify-end">
            <Button 
              variant="outline" 
              size="default"
              className="px-6 py-2 text-sm font-medium border-slate-300 dark:border-slate-600 hover:border-slate-400 dark:hover:border-slate-500 bg-white dark:bg-gray-950 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-200"
            >
              Save Draft
            </Button>
            <Button 
              size="default"
              className="px-6 py-2 text-sm font-medium bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 transition-colors duration-200"
            >
              Submit Form
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
