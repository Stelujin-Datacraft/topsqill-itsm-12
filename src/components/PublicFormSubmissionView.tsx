import { useFormCalculations } from '@/hooks/useFormCalculations';
import React, { useState, useEffect } from 'react';
import { FormFieldsRenderer } from './FormFieldsRenderer';
import { Form } from '@/types/form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowRight, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import { UserRoleAssignmentService } from '@/services/userRoleAssignmentService';
import { useUniqueFieldValidation } from '@/hooks/useUniqueFieldValidation';
import { validateFieldValue } from '@/utils/fieldValidation';

interface PublicFormSubmissionViewProps {
  form: Form;
  onSubmit: (formData: Record<string, any>) => Promise<void>;
  initialData?: Record<string, any>;
  isEditing?: boolean;
}

export function PublicFormSubmissionView({ form, onSubmit, initialData = {}, isEditing = false }: PublicFormSubmissionViewProps) {
  // Initialize with draft from localStorage if available, otherwise use initialData
  const [formData, setFormData] = useState<Record<string, any>>(() => {
    // If editing with initial data, use that
    if (Object.keys(initialData).length > 0) {
      return initialData;
    }
    // Otherwise, try to load draft from localStorage
    try {
      const savedDraft = localStorage.getItem(`form-draft-${form.id}`);
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        console.log('📂 Loaded draft from localStorage for public form');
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
  const [fieldStates, setFieldStates] = useState<Record<string, any>>({});

  // Initialize field states and form data
  useEffect(() => {
    const initialStates: Record<string, any> = {};
    const initialFormData: Record<string, any> = {};
    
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
      
      // Initialize with default values
      const booleanFieldTypes = ['checkbox', 'toggle-switch', 'toggle', 'yes-no', 'boolean'];
      if (booleanFieldTypes.includes(field.type?.toLowerCase() || '')) {
        initialFormData[field.id] = field.defaultValue !== undefined ? field.defaultValue : false;
      } else if (field.defaultValue !== undefined && field.defaultValue !== '') {
        initialFormData[field.id] = field.defaultValue;
      }
    });
    
    setFieldStates(initialStates);
    
    // Merge initial form data with provided initialData (initialData takes precedence)
    if (Object.keys(initialData).length > 0) {
      setFormData({ ...initialFormData, ...initialData });
    } else if (Object.keys(initialFormData).length > 0) {
      setFormData(prev => ({ ...initialFormData, ...prev }));
    }
  }, [form.fields, initialData]);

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

  const handleSave = async (formDataToSave: Record<string, any>) => {
    try {
      // Save form data to local storage for draft saving
      localStorage.setItem(`form-draft-${form.id}`, JSON.stringify(formDataToSave));
      toast.success('Form saved as draft');
    } catch (error) {
      console.error('Error saving form:', error);
      toast.error('Failed to save form');
    }
  };

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    form.fields.forEach(field => {
      const value = formData[field.id];
      const fieldState = fieldStates[field.id];

      // Skip validation if field is not visible or not enabled
      if (!fieldState?.isVisible || !fieldState?.isEnabled) {
        return;
      }

      // Required field validation
      if (field.required && (!value || value === '')) {
        newErrors[field.id] = `${field.label} is required`;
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
    return Object.keys(newErrors).length === 0;
  };

  const { validateUniqueFields, isValidating } = useUniqueFieldValidation();

  const handleFormSubmit = async (submissionData: Record<string, any>) => {
    if (isSubmitting || isValidating) return;
    if (calculations) submissionData = await calculations.beforeSave(submissionData);

    if (!validateForm()) {
      return;
    }

    // Validate unique fields
    const uniqueValidationResults = await validateUniqueFields(
      form.id,
      form.fields,
      submissionData,
      undefined
    );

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
      toast.error('Please fix the duplicate value errors before submitting.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit(submissionData);
      
      await UserRoleAssignmentService.processFormSubmissionRoleAssignments(
        form.id, 
        submissionData, 
        'current-user-id'
      );
      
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

  if (isSubmitted) {
    return (
      <div className="min-h-screen bg-gray-50 py-12 px-4">
        <div className="max-w-2xl mx-auto">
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

  return (
    <div className="min-h-screen bg-gray-50 py-12 px-4">
      <div className="max-w-4xl mx-auto">
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">
              {isEditing ? `Edit Submission - ${form.name}` : form.name}
            </CardTitle>
            {form.description && (
              <p className="text-muted-foreground">{form.description}</p>
            )}
          </CardHeader>
          <CardContent>
            <FormFieldsRenderer
              fields={form.fields}
              formData={formData}
              errors={errors}
              fieldStates={fieldStates}
              columns={(form.layout?.columns as 1 | 2 | 3) || 1}
              onFieldChange={handleFieldChange}
              calculations={calculations}
              onSubmit={handleFormSubmit}
              formId={form.id}
              formFields={form.fields}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
