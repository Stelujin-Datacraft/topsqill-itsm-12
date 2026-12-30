import { clearCalculationCaches } from '@/lib/calculations/runtime';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useFormsData } from '@/hooks/useFormsData';
import { useFormLoader } from '@/hooks/useFormLoader';
import { useAuth } from '@/contexts/AuthContext';
import { useProject } from '@/contexts/ProjectContext';
import { FormField, FormPage, Form } from '@/types/form';
import { FormPreview } from './FormPreview';
import { FormSharing } from './FormSharing';
import { FormUserAccess } from './FormUserAccess';
import { EnhancedFieldRuleBuilder } from './rules/EnhancedFieldRuleBuilder';
import { EnhancedFormRuleBuilder } from './rules/EnhancedFormRuleBuilder';
import { AIRuleSuggester } from './ai/AIRuleSuggester';
import { FormNavigationPanel } from './FormNavigationPanel';
import { Zap, Users, Settings, Save, ArrowLeft, Undo2, Bookmark } from 'lucide-react';
import { FormRecordMenuPanel } from './FormBuilder/FormRecordMenuPanel';
import { LoadDummyDataButton } from './FormBuilder/LoadDummyDataButton';
import { toast } from '@/hooks/use-toast';
import { schemaCache } from '@/services/schemaCache';

// Import optimized components
import { FormBuilderHeader } from './FormBuilder/FormBuilderHeader';
import { FormDetailsPanel } from './FormBuilder/FormDetailsPanel';
import { isValidSubmissionPrefix, resolveSubmissionPrefix } from '@/lib/submissionRef';
import { FieldTypesPanel } from './FormBuilder/FieldTypesPanel';
import { FieldPropertiesDialog } from './FormBuilder/FieldPropertiesDialog';
import { FieldLayoutRenderer } from './FormBuilder/FieldLayoutRenderer';
import { useFormBuilderState } from './FormBuilder/hooks/useFormBuilderState';
import { useOptimizedFieldOperations } from './FormBuilder/hooks/useOptimizedFieldOperations';
import { FormBuilderProps } from './FormBuilder/types/formBuilder';
import { FormSnapshotProvider, useFormSnapshotContext } from './FormBuilder/contexts/FormSnapshotContext';
import { useCrossReferenceSync } from '@/hooks/useCrossReferenceSync';
import { Button } from '@/components/ui/button';
import { WorkingFormProvider } from '@/hooks/useCurrentFormFields';
import { orderedFieldsForPage } from './FormBuilder/moveFieldBetweenPages';
const FORM_BUILDER_TABS = new Set(['details', 'builder', 'rules', 'preview', 'access', 'share', 'record-menu']);

function FormBuilderContent({
  formId,
  loadedForm,
}: FormBuilderProps & { loadedForm?: Form | null }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const initialTab =
    requestedTab && FORM_BUILDER_TABS.has(requestedTab)
      ? (requestedTab === 'share' ? 'access' : requestedTab)
      : 'builder';
  const {
    createForm,
    updateForm,
    addField,
    deleteField,
    updateField,
    reorderFields,
    loadForms,
    batchSaveFields,
    batchDeleteFields
  } = useFormsData();
  const {
    userProfile
  } = useAuth();
  const {
    currentProject
  } = useProject();

  // Ref to prevent concurrent save operations
  const savingInProgressRef = useRef(false);

  // The page shell already loaded this form. Fetch again only if that load did not finish.
  const { form: fetchedForm, loading: fetchLoading } = useFormLoader(loadedForm ? undefined : formId);
  const currentForm = loadedForm || fetchedForm;
  const loading = loadedForm ? false : fetchLoading;

  // Use snapshot context
  const {
    snapshot,
    initializeSnapshot,
    updateFormDetails,
    updateFieldInSnapshot,
    addPageToSnapshot,
    updatePageInSnapshot,
    deletePageFromSnapshot,
    markAsSaved,
    resetSnapshot
  } = useFormSnapshotContext();

  // State management
  const state = useFormBuilderState(currentForm, formId);

  // Use snapshot data or fallback to current form
  const workingForm = snapshot.form || currentForm;
  const editableSubmissionPrefix = workingForm?.submissionPrefix != null
    ? workingForm.submissionPrefix
    : resolveSubmissionPrefix(
        undefined,
        workingForm?.name || state.formName,
        workingForm?.reference_id,
      );
  const pages: FormPage[] = workingForm?.pages || [{
    id: 'default',
    name: 'Page 1',
    order: 0,
    fields: workingForm?.fields.map(f => f.id) || []
  }];

  // Initialize snapshot when form loads
  useEffect(() => {
    if (currentForm?.id && snapshot.initializedFormId !== currentForm.id) {
      console.log('🚀 Initializing snapshot for form:', currentForm.id);
      initializeSnapshot(currentForm);
    }
  }, [currentForm, snapshot.initializedFormId, initializeSnapshot]);

  // Initialize current page and ensure Page 1 exists for new forms
  useEffect(() => {
    if (state.isCreating && pages.length === 0) {
      // For new forms, create a default page
      state.setCurrentPageId('default');
    } else if (pages.length > 0) {
      // Always default to first page if current page doesn't exist in this form's pages
      const currentPageExists = pages.some(p => p.id === state.currentPageId);
      if (!state.currentPageId || !currentPageExists) {
        console.log('Setting initial page:', pages[0].id);
        state.setCurrentPageId(pages[0].id);
      }
    } else if (!state.isCreating && workingForm && pages.length === 0) {
      // If form exists but has no pages, create Page 1 automatically
      handleAddPage();
    }
  }, [pages, state.currentPageId, state.isCreating, workingForm]);

  // Update selected field when snapshot changes
  useEffect(() => {
    if (state.selectedField && workingForm) {
      const updatedField = workingForm.fields.find(f => f.id === state.selectedField.id);
      if (updatedField) {
        console.log("Field updated in snapshot:", updatedField);
        state.setSelectedField(updatedField);
      }
    }
  }, [workingForm?.fields, state.selectedField?.id]);

  // Get current page fields safely from snapshot - sorted by page field order
  const getCurrentPageFields = () => {
    if (!state.currentPageId || !workingForm) {
      return [];
    }
    const currentPage = pages.find(p => p.id === state.currentPageId);
    return orderedFieldsForPage(workingForm.fields, currentPage);
  };
  const currentPageFields = getCurrentPageFields();

  // Handle form creation for optimized operations
  const handleCreateForm = async (formData: any) => {
    const newForm = await createForm(formData);
    if (newForm) {
      initializeSnapshot(newForm);
      navigate(`/form-builder/${newForm.id}?tab=builder`, {
        replace: true
      });
    }
    return newForm;
  };

  // Field operations with optimized snapshot handling
  const fieldOperations = useOptimizedFieldOperations(state.currentPageId, pages, state.formName, state.formDescription, state.columnLayout, state.setIsCreating, state.setSelectedField, state.setShowFieldProperties, state.setHighlightedFieldId, handleCreateForm, state.setCurrentPageId);

  // Optimized save handler - saves snapshot to database
  const handleSave = async (shouldPublish = false) => {
    // Prevent concurrent save operations using ref (synchronous check)
    if (savingInProgressRef.current) {
      console.log('Save operation already in progress, ignoring duplicate click');
      return;
    }

    if (!snapshot.form) {
      toast({
        title: "No form to save",
        description: "Please create a form first.",
        variant: "destructive"
      });
      return;
    }
    if (!snapshot.form.name.trim()) {
      toast({
        title: "Form name required",
        description: "Please enter a name for your form.",
        variant: "destructive"
      });
      return;
    }
    const submissionPrefix = resolveSubmissionPrefix(
      snapshot.form.submissionPrefix,
      snapshot.form.name,
      snapshot.form.reference_id,
    );
    if (!isValidSubmissionPrefix(submissionPrefix)) {
      toast({
        title: "Record ID prefix required",
        description: "Use 2 to 12 letters or numbers for the record ID prefix.",
        variant: "destructive"
      });
      return;
    }
    try {
      // Set ref lock immediately (synchronous)
      savingInProgressRef.current = true;
      shouldPublish ? state.setIsPublishing(true) : state.setIsSaving(true);
      
      // Only create a new form if there's no formId (truly new form)
      if (!formId) {
        const formData = {
          name: snapshot.form.name,
          description: snapshot.form.description,
          organizationId: userProfile?.organization_id!,
          projectId: currentProject?.id!,
          status: shouldPublish ? 'active' as const : 'draft' as const,
          createdBy: userProfile?.id!,
          layout: snapshot.form.layout,
          pages: snapshot.form.pages,
          fieldRules: snapshot.form.fieldRules || [],
          formRules: snapshot.form.formRules || [],
          permissions: { view: [], submit: [], edit: [] },
          shareSettings: { allowPublicAccess: false, sharedUsers: [] },
          submissionPrefix,
        };
        
        const newForm = await handleCreateForm(formData);
        if (!newForm) {
          throw new Error('Failed to create form');
        }
        
        // Batch save all fields to the new form (single DB call)
        if (snapshot.form.fields.length > 0) {
          await batchSaveFields(newForm.id, snapshot.form.fields, []);
        }
        
        state.setIsCreating(false);
        markAsSaved();
        
        // Invalidate schema cache once after form creation
        schemaCache.invalidateCache();
      clearCalculationCaches();
        
        toast({
          title: shouldPublish ? "Form created and published" : "Form created",
          description: shouldPublish ? "Your form has been created and published successfully." : "Your form has been created successfully."
        });
        return;
      }
      
      // Update existing form with snapshot data
      const formUpdates = {
        name: snapshot.form.name,
        description: snapshot.form.description,
        layout: snapshot.form.layout,
        pages: snapshot.form.pages,
        fieldRules: snapshot.form.fieldRules,
        formRules: snapshot.form.formRules,
        status: shouldPublish ? 'active' as const : snapshot.form.status,
        submissionPrefix,
      };
      
      // Run form metadata update and field upsert in parallel (different tables)
      const existingFields = currentForm?.fields || [];
      const existingFieldIds = existingFields.map(f => f.id);
      await Promise.all([
        updateForm(formId!, formUpdates),
        batchSaveFields(formId!, snapshot.form.fields, existingFieldIds),
      ]);

      // Handle deleted fields - identify which fields to remove
      // IMPORTANT: Only consider a field deleted if it exists in DB but not in snapshot
      // AND the snapshot has been properly initialized with this form's data
      const snapshotFieldIds = new Set(snapshot.form.fields.map(f => f.id));
      const fieldsToDelete: string[] = [];
      const crossRefCleanupPromises: Promise<void>[] = [];

      for (const oldField of existingFields) {
        // Only process deletion if field genuinely doesn't exist in snapshot
        if (!snapshotFieldIds.has(oldField.id)) {
          // Double-check: verify this field was actually in the snapshot at some point
          // by checking if the snapshot was initialized from this same form
          const isValidDeletion = snapshot.initializedFormId === formId;
          
          if (isValidDeletion) {
            // If it's a cross-reference field, clean up child fields first
            if (oldField.type === 'cross-reference' && oldField.customConfig?.targetFormId) {
              crossRefCleanupPromises.push(
                removeChildCrossReferenceField({
                  parentFormId: formId!,
                  parentFieldId: oldField.id,
                  targetFormId: oldField.customConfig.targetFormId
                }).catch(() => {})
              );
            }
            fieldsToDelete.push(oldField.id);
          }
        }
      }

      // Run cross-reference cleanup in parallel, then batch delete fields
      if (crossRefCleanupPromises.length > 0) {
        await Promise.all(crossRefCleanupPromises);
      }
      if (fieldsToDelete.length > 0) {
        await batchDeleteFields(fieldsToDelete);
      }
      markAsSaved();
      
      // Invalidate schema cache once after all operations complete
      schemaCache.invalidateCache();
      clearCalculationCaches();
      
      toast({
        title: shouldPublish ? "Form published" : "Form saved",
        description: shouldPublish ? "Your form has been published successfully and is now live." : "All changes have been saved to the database."
      });
    } catch (error) {
      console.error('Error saving form:', error);
      toast({
        title: "Error saving form",
        description: "There was an error saving your form. Please try again.",
        variant: "destructive"
      });
    } finally {
      state.setIsSaving(false);
      state.setIsPublishing(false);
      // Release ref lock
      savingInProgressRef.current = false;
    }
  };

  // Status change handler for snapshot
  const handleStatusChange = async (newStatus: Form['status']) => {
    if (!snapshot.form) return;
    state.setFormStatus(newStatus);
    updateFormDetails({
      status: newStatus
    });
  };
  const {
    syncCrossReferenceField,
    removeChildCrossReferenceField
  } = useCrossReferenceSync();

  // Optimized field configuration save (instant update)
  const handleSaveFieldConfiguration = async (fieldId: string, updates: Partial<FormField>) => {
    if (!snapshot.form) return;

    // Get the current field to check if it's a cross-reference field
    const currentField = snapshot.form.fields.find(f => f.id === fieldId);

    // Update in snapshot immediately
    updateFieldInSnapshot(fieldId, updates);
    if (state.selectedField && state.selectedField.id === fieldId) {
      state.setSelectedField((prevField: FormField | null) => {
        if (!prevField || prevField.id !== fieldId) return prevField;

        return {
          ...prevField,
          ...updates,
          validation: updates.validation
            ? { ...(prevField.validation || {}), ...updates.validation }
            : prevField.validation,
          customConfig: updates.customConfig
            ? { ...(prevField.customConfig || {}), ...updates.customConfig }
            : prevField.customConfig,
        };
      });
    }

    // Handle cross-reference field sync ONLY when targetFormId actually changes
    // Note: The sync is also triggered from CrossReferenceField.handleConfigSave
    // To prevent duplicates, we only sync here if the target form actually changed
    const previousTargetFormId = currentField?.customConfig?.targetFormId;
    const newTargetFormId = updates.customConfig?.targetFormId;
    
    if (currentField?.type === 'cross-reference' && 
        newTargetFormId && 
        previousTargetFormId !== newTargetFormId) {
      try {
        await syncCrossReferenceField({
          parentFormId: snapshot.form.id,
          parentFieldId: fieldId,
          parentFormName: snapshot.form.name,
          targetFormId: newTargetFormId,
          previousTargetFormId: previousTargetFormId
        });
      } catch (error) {
        console.error('Error syncing cross-reference field:', error);
        toast({
          title: "Warning",
          description: "Field configuration saved but cross-reference sync failed. Please check target form.",
          variant: "destructive"
        });
        return;
      }
    }
    toast({
      title: "Configuration updated",
      description: "Field configuration updated. Save form to persist changes."
    });
  };

  // Optimized add page handler
  const handleAddPage = async () => {
    const newPageId = `page-${Date.now()}`;
    const newPage: FormPage = {
      id: newPageId,
      name: `Page ${pages.length + 1}`,
      order: pages.length,
      fields: []
    };
    addPageToSnapshot(newPage);
    state.setCurrentPageId(newPageId);
    toast({
      title: "Page added",
      description: "New page has been added. Save form to persist changes."
    });
  };

  // Optimized page rename handler
  const handlePageRename = async (pageId: string, newName: string) => {
    updatePageInSnapshot(pageId, {
      name: newName
    });
    toast({
      title: "Page renamed",
      description: "Page has been renamed. Save form to persist changes."
    });
  };

  // Optimized page delete handler
  const handlePageDelete = async (pageId: string) => {
    if (pages.length <= 1) return;
    const pageToDelete = pages.find(p => p.id === pageId);
    if (!pageToDelete) return;
    const firstPage = pages.find(p => p.id !== pageId);
    if (!firstPage) return;
    deletePageFromSnapshot(pageId);
    if (state.currentPageId === pageId) {
      state.setCurrentPageId(firstPage.id);
    }
    toast({
      title: "Page deleted",
      description: `Page "${pageToDelete.name}" has been deleted. Save form to persist changes.`
    });
  };
  if (loading) {
    return <div className="flex-1 flex items-center justify-center">
        <div className="text-muted-foreground">Loading forms...</div>
      </div>;
  }
  return <TooltipProvider>
      <div className="flex-1 min-h-0 flex flex-col bg-white px-[15px] py-[10px] overflow-hidden">
        {/* Main Content with Tabs at Top */}
        <div className="flex-1 bg-white overflow-hidden min-h-0">
          <Tabs defaultValue={initialTab} className="w-full h-full flex flex-col">
            <div className="bg-white border-b border-gray-200 px-4 flex items-center justify-between gap-2">
              <TabsList className="grid grid-cols-6 max-w-3xl">
                <TabsTrigger value="details" className="flex items-center gap-2">
                  <Settings className="h-4 w-4 text-module-overview" />
                  Details
                </TabsTrigger>
                <TabsTrigger value="builder" className="flex items-center gap-2">
                  <Settings className="h-4 w-4 text-module-overview" />
                  Builder
                </TabsTrigger>
                <TabsTrigger value="rules" className="flex items-center gap-2">
                  <Zap className="h-4 w-4" />
                  Rules
                </TabsTrigger>
                <TabsTrigger value="preview">Preview</TabsTrigger>
                <TabsTrigger value="access" className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-module-access" />
                  Access
                </TabsTrigger>
                <TabsTrigger value="record-menu" className="flex items-center gap-2">
                  <Bookmark className="h-4 w-4" />
                  Record Menu
                </TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-2">
                {snapshot.isDirty && <Button variant="outline" size="sm" onClick={resetSnapshot} disabled={state.isSaving || state.isPublishing} className="px-2">
                    <Undo2 className="h-4 w-4" />
                  </Button>}
                <Button size="sm" onClick={() => handleSave(true)} disabled={state.isSaving || state.isPublishing} className="flex items-center gap-1.5">
                  <Save className="h-3.5 w-3.5" />
                  {state.isPublishing ? 'Publishing...' : state.isSaving ? 'Saving...' : state.isCreating ? 'Create & Publish' : 'Save & Publish'}
                </Button>
                <LoadDummyDataButton
                  form={currentForm}
                  disabled={state.isSaving || state.isPublishing || state.isCreating}
                  needsSave={snapshot.isDirty}
                />
                <Button variant="outline" size="sm" onClick={() => navigate('/forms')}>
                  <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                  Back
                </Button>
              </div>
            </div>

            {/* Form Details Tab */}
            <TabsContent value="details" className="p-0 pt-4 flex-1 overflow-y-auto min-h-0 mt-0">
              <FormDetailsPanel formName={workingForm?.name || state.formName} setFormName={name => {
              state.setFormName(name);
              updateFormDetails({
                name
              });
            }} formDescription={workingForm?.description || state.formDescription} setFormDescription={description => {
              state.setFormDescription(description);
              updateFormDetails({
                description
              });
            }} submissionPrefix={editableSubmissionPrefix} setSubmissionPrefix={prefix => {
              updateFormDetails({
                submissionPrefix: prefix
              });
            }} columnLayout={state.columnLayout} setColumnLayout={state.setColumnLayout} pages={pages} currentPageId={state.currentPageId} setCurrentPageId={state.setCurrentPageId} currentForm={workingForm} currentPageFieldsCount={currentPageFields.length} onAddPage={handleAddPage} onPageRename={handlePageRename} onPageDelete={handlePageDelete} currentPageFields={currentPageFields} selectedFieldId={state.selectedField?.id} highlightedFieldId={state.highlightedFieldId} onFieldClick={field => {
              state.setSelectedField(field);
              state.setShowFieldProperties(true);
            }} onFieldDelete={fieldOperations.handleFieldDelete} onDragEnd={fieldOperations.handleDragEnd} showFormDetails={true} setShowFormDetails={() => {}} onCalculationScheduleChange={calculationSchedule => updateFormDetails({ layout: { ...(workingForm?.layout || { columns: 1 }), calculationSchedule } })} />
            </TabsContent>

            <TabsContent value="builder" className="p-0 pt-4 flex-1 overflow-hidden mt-0 min-h-0 data-[state=active]:flex data-[state=active]:flex-col">
              <div className="grid grid-cols-12 flex-1 min-h-0 gap-0">
                {/* Left Panel - Navigation (Fixed) */}
                <div className={`${state.isNavigationCollapsed ? 'col-span-1' : 'col-span-3'} border-r bg-muted/30 overflow-y-auto flex flex-col transition-all duration-200`}>
                  <div className="flex-1 min-h-0 overflow-y-auto">
                     <FormNavigationPanel pages={pages} fields={workingForm?.fields || []} currentPageId={state.currentPageId} selectedField={state.selectedField} onPageChange={state.setCurrentPageId} onFieldSelect={field => {
                     // Navigate to field's page and highlight it
                     const fieldPage = pages.find(page => page.fields.includes(field.id) || field.pageId === page.id);
                     if (fieldPage && fieldPage.id !== state.currentPageId) {
                       state.setCurrentPageId(fieldPage.id);
                     }
                     state.setHighlightedFieldId(field.id);
                     // Clear highlight after 5 seconds
                     setTimeout(() => {
                       state.setHighlightedFieldId(null);
                     }, 5000);
                     // Scroll to field after a short delay
                     setTimeout(() => {
                       const fieldElement = document.querySelector(`[data-field-id="${field.id}"]`);
                       if (fieldElement) {
                         fieldElement.scrollIntoView({
                           behavior: 'smooth',
                           block: 'center'
                         });
                       }
                     }, 100);
                   }} onFieldHighlight={(fieldId: string) => {
                     state.setHighlightedFieldId(fieldId);
                     // Clear highlight after 5 seconds
                     setTimeout(() => {
                       state.setHighlightedFieldId(null);
                     }, 5000);
                   }} onToggleNavigation={() => state.setIsNavigationCollapsed(!state.isNavigationCollapsed)} isCollapsed={state.isNavigationCollapsed} />
                  </div>
                </div>

                {/* Center Panel - Form Layout */}
                <div className={`${state.isNavigationCollapsed ? 'col-span-8' : 'col-span-6'} flex flex-col min-h-0 transition-all duration-200`}>
                  {/* Fixed Page Navigation */}
                  <div className="flex-shrink-0 bg-white border-b border-border">
                    <FormDetailsPanel formName={workingForm?.name || state.formName} setFormName={name => {
                    state.setFormName(name);
                    updateFormDetails({
                      name
                    });
                  }} formDescription={workingForm?.description || state.formDescription} setFormDescription={description => {
                    state.setFormDescription(description);
                    updateFormDetails({
                      description
                    });
                  }} submissionPrefix={editableSubmissionPrefix} setSubmissionPrefix={prefix => {
                    updateFormDetails({
                      submissionPrefix: prefix
                    });
                  }} columnLayout={workingForm?.layout?.columns as (1 | 2 | 3) || state.columnLayout} setColumnLayout={layout => {
                    state.setColumnLayout(layout);
                    updateFormDetails({
                      layout: {
                        ...workingForm?.layout,
                        columns: layout
                      }
                    });
                  }} pages={pages} currentPageId={state.currentPageId} setCurrentPageId={state.setCurrentPageId} currentForm={workingForm} currentPageFieldsCount={currentPageFields.length} onAddPage={handleAddPage} onPageRename={handlePageRename} onPageDelete={handlePageDelete} currentPageFields={currentPageFields} selectedFieldId={state.selectedField?.id} highlightedFieldId={state.highlightedFieldId} onFieldClick={field => {
                    state.setSelectedField(field);
                    state.setShowFieldProperties(true);
                  }} onFieldDelete={fieldOperations.handleFieldDelete} onDragEnd={fieldOperations.handleDragEnd} showFormDetails={state.showFormDetails} setShowFormDetails={state.setShowFormDetails} onCalculationScheduleChange={calculationSchedule => updateFormDetails({ layout: { ...(workingForm?.layout || { columns: 1 }), calculationSchedule } })} />
                  </div>
                  
                  {/* Scrollable Form Fields */}
                  <div className="flex-1 overflow-y-auto p-4">
                    <div className="min-h-full">
                      {currentPageFields.length > 0 ? <FieldLayoutRenderer fields={currentPageFields} formFields={workingForm?.fields || currentPageFields} pages={pages} currentPageId={state.currentPageId} columnLayout={workingForm?.layout?.columns as (1 | 2 | 3) || state.columnLayout} selectedFieldId={state.selectedField?.id} highlightedFieldId={state.highlightedFieldId} onFieldClick={field => {
                      state.setSelectedField(field);
                      state.setShowFieldProperties(true);
                    }} onFieldDelete={fieldOperations.handleFieldDelete} onDragEnd={fieldOperations.handleDragEnd} /> : <div className="text-center py-12 text-muted-foreground">
                          <div className="text-lg font-medium mb-2">No fields on this page yet</div>
                          <div className="text-sm">Add fields from the right panel to get started</div>
                        </div>}
                    </div>
                  </div>
                </div>

                {/* Right Panel - Field Types (Fixed) */}
                <div className="col-span-3 border-l bg-muted/30 flex flex-col overflow-hidden">
                  <div className="flex-1 min-h-0 overflow-y-auto">
                    <FieldTypesPanel fieldTypeSearch={state.fieldTypeSearch} setFieldTypeSearch={state.setFieldTypeSearch} onAddField={fieldOperations.handleAddField} disabled={state.isSaving} />
                  </div>
                </div>
              </div>

              {/* Field Properties Dialog - wrapped with WorkingFormProvider for cross-reference field mapping */}
              <WorkingFormProvider value={{ workingForm }}>
                <FieldPropertiesDialog selectedField={state.selectedField} open={state.showFieldProperties} onClose={() => state.setShowFieldProperties(false)} onSave={handleSaveFieldConfiguration} onDelete={fieldOperations.handleFieldDelete} formId={formId} />
              </WorkingFormProvider>
            </TabsContent>

            <TabsContent value="rules" className="p-0 pt-4 flex-1 overflow-y-auto min-h-0 mt-0">
              <div className="space-y-4 pb-6">
                {workingForm && (
                  <div className="rounded-lg border bg-card px-4 py-3 shadow-sm">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-foreground">AI rule suggestions</h3>
                        <p className="text-sm text-muted-foreground">
                          Generate field and form rules based on your current form structure.
                        </p>
                      </div>
                      <div className="flex justify-start sm:justify-end">
                        <AIRuleSuggester
                          formFields={workingForm.fields}
                          formName={workingForm.name}
                          formDescription={workingForm.description || ''}
                          existingFieldRules={workingForm.fieldRules || []}
                          existingFormRules={workingForm.formRules || []}
                          onApplyFieldRules={(rules) => updateFormDetails({ fieldRules: rules })}
                          onApplyFormRules={(rules) => updateFormDetails({ formRules: rules })}
                        />
                      </div>
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {workingForm ? <>
                    <Card className="bg-card shadow-sm">
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                          <Settings className="h-5 w-5 text-module-overview" />
                          Field Rules
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <EnhancedFieldRuleBuilder fields={workingForm.fields} rules={workingForm.fieldRules || []} onRulesChange={fieldRules => updateFormDetails({
                      fieldRules
                    })} />
                      </CardContent>
                    </Card>

                    <Card className="bg-card shadow-sm">
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                          <Zap className="h-5 w-5" />
                          Form Rules
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <EnhancedFormRuleBuilder fields={workingForm.fields} rules={workingForm.formRules || []} onRulesChange={formRules => updateFormDetails({
                      formRules
                    })} />
                      </CardContent>
                    </Card>
                  </> : <Card className="col-span-2 bg-card shadow-sm">
                    <CardContent className="py-12 text-center">
                      <p className="text-muted-foreground">Save your form first to configure rules</p>
                    </CardContent>
                  </Card>}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="preview" className="p-0 pt-4 flex-1 overflow-hidden min-h-0 mt-0">
              {workingForm ? <div className="h-full overflow-hidden">
                  <FormPreview form={workingForm} showNavigation={true} />
                </div> : <Card className="bg-white shadow-sm">
                  <CardContent className="py-12 text-center">
                    <p className="text-muted-foreground">Create a form first to see the preview</p>
                  </CardContent>
                </Card>}
            </TabsContent>

            <TabsContent value="access" className="p-0 pt-4 flex-1 overflow-y-auto min-h-0 mt-0">
              {currentForm ? <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                  <FormUserAccess form={currentForm} onUpdateForm={updates => updateForm(currentForm.id, updates)} />
                </div> : <Card className="bg-white shadow-sm">
                  <CardContent className="py-12 text-center">
                    <p className="text-muted-foreground">Save your form first to manage user access</p>
                  </CardContent>
                </Card>}
            </TabsContent>

            <TabsContent value="record-menu" className="p-0 pt-4 flex-1 overflow-y-auto min-h-0 mt-0">
              <FormRecordMenuPanel formId={currentForm?.id || formId} />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </TooltipProvider>;
}
export function FormBuilder({
  formId
}: FormBuilderProps) {
  // Load the complete form with all fields using useFormLoader
  // This ensures we have consistent form data with proper field IDs
  const { form: loadedForm, loading: formLoading } = useFormLoader(formId);

  return <FormSnapshotProvider initialForm={loadedForm}>
      {formLoading && !loadedForm ? <div className="flex-1 flex items-center justify-center">
          <div className="text-muted-foreground">Loading forms...</div>
        </div> : <FormBuilderContent formId={formId} loadedForm={loadedForm} />}
    </FormSnapshotProvider>;
}
export default FormBuilder;