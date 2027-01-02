import React from 'react';
import { FormFieldsRenderer } from './FormFieldsRenderer';
import { Form, FormField } from '@/types/form';
import type { CalculationCoordinator } from '@/lib/calculations/coordinator';
import { fieldSpansFormColumns } from '@/lib/crossReferenceLayout';
import { calculationShownOnTarget, queryFieldSpansFormColumns } from '@/lib/calculationFieldDisplay';

interface SubmissionFormRendererProps {
  form: Form;
  formData: Record<string, any>;
  fieldStates: Record<string, any>;
  currentPageId: string;
  onFieldChange: (fieldId: string, value: any) => void;
  onSubmit: (formData: Record<string, any>) => void;
  formId?: string;
  currentSubmissionId?: string;
  highlightedFieldId?: string | null;
  errors?: Record<string, string>;
  onRequestEdit?: () => void;
  calculations?: CalculationCoordinator | null;
}

export function SubmissionFormRenderer({
  form,
  formData,
  fieldStates,
  currentPageId,
  onFieldChange,
  onSubmit,
  formId,
  currentSubmissionId,
  highlightedFieldId,
  errors = {},
  onRequestEdit,
  calculations,
}: SubmissionFormRendererProps) {
  // Get fields for current page, maintaining their original order
  const pages = form.pages && form.pages.length > 0 
    ? form.pages 
    : [{ id: 'default', name: 'Form', order: 0, fields: form.fields.map(f => f.id) }];
  
  const currentPage = pages.find(p => p.id === currentPageId);
  
  // A page with an empty field list stays empty. Pages that list ids show those fields.
  let pageFields = form.fields;
  
  if (currentPage && Array.isArray(currentPage.fields)) {
    if (currentPage.fields.length === 0) {
      pageFields = [];
    } else {
      const matchedFields = form.fields.filter(f => currentPage.fields.includes(f.id));
      if (matchedFields.length > 0) {
        pageFields = matchedFields.sort((a, b) => {
          const aIndex = currentPage.fields.indexOf(a.id);
          const bIndex = currentPage.fields.indexOf(b.id);
          return aIndex - bIndex;
        });
      } else {
        pageFields = form.fields;
      }
    }
  }

  // Define full-width field types
  const fullWidthTypes = ['header', 'description', 'section-break', 'horizontal-line', 'full-width-container', 
    'cross-reference', 'child-cross-reference', 'approval', 'geo-location', 'query-field', 'workflow-trigger'];
  
  // Smart field rendering that preserves order and handles layouts correctly
  const renderFieldsWithSmartLayout = () => {
    const renderedElements: JSX.Element[] = [];
    let standardFieldsBuffer: FormField[] = [];
    
    const flushStandardFields = () => {
      if (standardFieldsBuffer.length > 0) {
        const columns = (form.layout?.columns as 1 | 2 | 3) || 1;
        // Apply columns directly without responsive breakpoints for consistent layout
        renderedElements.push(
          <div key={`grid-${renderedElements.length}`} className={`grid items-start gap-6 ${ columns === 1 ? 'grid-cols-1' : columns === 2 ? 'grid-cols-2' : 'grid-cols-3' }`}>
            {standardFieldsBuffer.map((field) => (
              <div 
                key={field.id} 
                id={`field-${field.id}`} 
                data-field-id={field.id} 
                className={`min-w-0 w-full space-y-2 transition-all duration-300 ${ highlightedFieldId === field.id ? 'ring-2 ring-blue-500 bg-blue-50 dark:bg-blue-950/20 dark:ring-blue-400 rounded-lg p-3 animate-pulse' : '' }`}
              >
                <FormFieldsRenderer
                  fields={[field]}
                  formData={formData}
                  errors={errors}
                  fieldStates={fieldStates}
                  columns={1}
                  onFieldChange={onFieldChange}
                  onSubmit={onSubmit}
                  showButtons={false}
                  formId={formId}
                  currentSubmissionId={currentSubmissionId}
                  showAIAutoFill={false}
                  onRequestEdit={onRequestEdit}
                  calculations={calculations}
                  formFields={form.fields}
                />
              </div>
            ))}
          </div>
        );
        standardFieldsBuffer = [];
      }
    };

    // Process fields in their original order
    pageFields.forEach((field) => {
      if (calculationShownOnTarget(field, form.fields, fieldStates)) return;
      const spansForm = field.type === 'query-field'
        ? queryFieldSpansFormColumns(field, form.fields) || Boolean(field.isFullWidth) || field.fieldCategory === 'full-width'
        : fieldSpansFormColumns(field, fullWidthTypes);
      if (spansForm) {
        // Flush any accumulated standard fields first
        flushStandardFields();
        
        // Render full-width field immediately
        renderedElements.push(
          <div 
            key={field.id} 
            id={`field-${field.id}`} 
            data-field-id={field.id} 
            className={`w-full transition-all duration-300 ${ highlightedFieldId === field.id ? 'ring-2 ring-blue-500 bg-blue-50 dark:bg-blue-950/20 dark:ring-blue-400 rounded-lg p-3 animate-pulse' : '' }`}
          >
            <FormFieldsRenderer
              fields={[field]}
              formData={formData}
              errors={errors}
              fieldStates={fieldStates}
              columns={1}
              onFieldChange={onFieldChange}
              onSubmit={onSubmit}
              showButtons={false}
              formId={formId}
              currentSubmissionId={currentSubmissionId}
              showAIAutoFill={false}
              onRequestEdit={onRequestEdit}
              calculations={calculations}
              formFields={form.fields}
            />
          </div>
        );
      } else {
        // Accumulate standard fields for grid rendering
        standardFieldsBuffer.push(field);
      }
    });

    // Flush any remaining standard fields
    flushStandardFields();

    return renderedElements;
  };

  return (
    <div className="space-y-8">
      {renderFieldsWithSmartLayout()}
    </div>
  );
}