import { FormConditionContext } from './form-fields/FormConditionContext';

import React, { useState, useEffect } from 'react';
import { FormField } from '@/types/form';
import { urlProtocolError } from '@/lib/urlFieldValidation';
import { fieldSpansFormColumns } from '@/lib/crossReferenceLayout';
import { calculationShownOnTarget, calculationTooltipForField, calculationsWritingField, queryFieldSpansFormColumns } from '@/lib/calculationFieldDisplay';
import { questionnaireFieldCategory } from '@/lib/questionnaireCategoryPages';
import { selectOptionValue } from '@/lib/selectOptionValue';
import { CalculationFieldError, CalculationRefreshButton } from '@/components/form-fields/CalculationRefreshButton';

/**
 * Auto-vanishing validation hint that shows both min and max limits in one message.
 */
function ValidationHint({ field, value, type }: { field: FormField; value: any; type: 'text' | 'number' }) {
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (value === undefined || value === null || value === '') {
      setVisible(false);
      return;
    }

    const parts: string[] = [];

    if (type === 'text') {
      const len = String(value).length;
      if (field.validation?.minLength !== undefined) {
        parts.push(`Min length: ${field.validation.minLength}`);
      }
      if (field.validation?.maxLength !== undefined) {
        parts.push(`Max length: ${field.validation.maxLength}`);
      }
      // Only show if user is typing and has constraints
      if (parts.length === 0) { setVisible(false); return; }
    } else if (type === 'number') {
      if (field.validation?.min !== undefined) {
        parts.push(`Min value: ${field.validation.min}`);
      }
      if (field.validation?.max !== undefined) {
        parts.push(`Max value: ${field.validation.max}`);
      }
      if (field.validation?.maxLength !== undefined) {
        parts.push(`Max digits: ${field.validation.maxLength}`);
      }
      if (parts.length === 0) { setVisible(false); return; }
    }

    setMessage(parts.join(' | '));
    setVisible(true);

    const timer = setTimeout(() => setVisible(false), 3000);
    return () => clearTimeout(timer);
  }, [value, field.validation, type]);

  if (!visible || !message) return null;

  return (
    <p className="text-xs text-amber-600 dark:text-amber-400 animate-in fade-in duration-200">
      {message}
    </p>
  );
}
import { ParsedFieldReference } from '@/utils/fieldReferenceParser';
import { RecordTableField } from './form-fields/RecordTableField';
import { CrossReferenceField } from './form-fields/CrossReferenceField';
import { ChildCrossReferenceField } from './form-fields/ChildCrossReferenceField';
import { AIAutoFillInput } from './form-fields/AIAutoFillInput';

import { RatingField } from './form-fields/RatingField';
import { QuestionnaireCustomAnswerField, QuestionnaireCustomValuesField, QuestionnaireLabelSelectField, QuestionnaireRatingAnswerField, QuestionnaireRatingChoicesField, QuestionnaireReadonlyChoicesField, QuestionnaireValueWeightsField } from './form-fields/QuestionnaireDropdownFields';
import { UserPickerField } from './form-fields/UserPickerField';
import { GroupPickerField } from './form-fields/GroupPickerField';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { FieldTypeLabel } from '@/components/FieldTypeLabel';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { HelpTooltip } from '@/components/ui/help-tooltip';
import { 
  HeaderField, 
  DescriptionField, 
  SectionBreakField, 
  HorizontalLineField, 
  AddressField,
  RichTextField,
  FullWidthContainerField,
  TagsField,
  PasswordField,
  ColorField,
  FileField,
  MatrixGridField
} from './form-fields/enhanced';
import { QueryField } from './form-fields/QueryField';
import type { CalculationCoordinator } from '@/lib/calculations/coordinator';
import { BarcodeField } from './form-fields/BarcodeField';
import { ApprovalField } from './form-fields/ApprovalField';
import { DynamicDropdownField } from './form-fields/DynamicDropdownField';
import { CalculatedField } from './form-fields/CalculatedField';
import { ConditionalSectionField } from './form-fields/ConditionalSectionField';
import { GeoLocationField } from './form-fields/GeoLocationField';
import { MultiSelectField } from './form-fields/MultiSelectField';
import { SignatureField } from './form-fields/SignatureField';
import { CurrencyField } from './form-fields/CurrencyField';
import { CountryField } from './form-fields/CountryField';
import { PhoneField } from './form-fields/PhoneField';
import { SubmissionAccessField } from './form-fields/SubmissionAccessField';
import { SelectFieldWithSearch } from './form-fields/SelectFieldWithSearch';
import { RadioFieldWithSearch } from './form-fields/RadioFieldWithSearch';

// datetime-local inputs reject values with seconds or a zone, which calculated
// timestamps (NOW()) carry, so those are shown in local time to the minute.
function toDateTimeLocalValue(value: any): string {
  if (typeof value !== 'string' || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return value || '';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

interface FormFieldsRendererProps {
  fields: FormField[];
  formData: Record<string, any>;
  errors: Record<string, string>;
  fieldStates: Record<string, {
    isVisible: boolean;
    isEnabled: boolean;
    isRequired?: boolean;
    label: string;
    options?: any[];
    tooltip?: string;
    errorMessage?: string;
  }>;
  columns: number;
  onFieldChange: (fieldId: string, value: any) => void;
  onSubmit: (formData: Record<string, any>) => void;
  onSave?: (formData: Record<string, any>) => void;
  showButtons?: boolean;
  allFormFields?: ParsedFieldReference[];
  /** Full form field list, used when `fields` is only the current page or one field. */
  formFields?: FormField[];
  highlightedFieldId?: string | null;
  formId?: string;
  currentSubmissionId?: string;
  calculations?: CalculationCoordinator | null;
  formName?: string;
  formDescription?: string;
  showAIAutoFill?: boolean;
  onRequestEdit?: () => void;
}

function FormFieldsRendererContent({
  fields,
  formData,
  errors,
  fieldStates,
  columns,
  onFieldChange,
  onSubmit,
  onSave,
  showButtons = true,
  allFormFields = [],
  formFields,
  highlightedFieldId,
  formId,
  currentSubmissionId,
  calculations,
  formName,
  formDescription,
  showAIAutoFill = true,
  onRequestEdit,
}: FormFieldsRendererProps) {
  // Defensive: ensure fields is always an array
  const safeFields = Array.isArray(fields) ? fields : [];
  const knownFields = formFields && formFields.length > 0
    ? formFields
    : (allFormFields.map((item) => item?.originalField).filter(Boolean) as FormField[]);
  const displayFields = knownFields.length > 0 ? knownFields : safeFields;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Execute all Query Fields configured for "on submit"
    const submitTriggers = safeFields
      .filter(f => f.type === 'query-field' && f.customConfig?.executeOn === 'submit')
      .map(f => (window as any)[`queryField_${f.id}_submit`])
      .filter(Boolean);
    
    if (submitTriggers.length > 0) {
      console.log(`🚀 Executing ${submitTriggers.length} Query Fields on submit`);
      await Promise.all(submitTriggers.map((fn: () => Promise<void>) => fn()));
      // Small delay to ensure state updates are processed
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    onSubmit(formData);
  };

  const handleSave = () => {
    if (onSave) {
      onSave(formData);
    }
  };

  const renderField = (field: FormField) => {
    const fieldState = fieldStates[field.id];
    if (!fieldState?.isVisible) return null;

    // Check if field is required (from field definition or rule)
    const isRequired = field.required || fieldState.isRequired;
    const libraryKey = field.customConfig?.libraryKey;
    if (libraryKey === 'custom_values' || libraryKey === 'rating_choices' || libraryKey === 'value_weights' || libraryKey === 'answer_custom' || libraryKey === 'answer_yes_no' || libraryKey === 'answer_rating') {
      return (
        <div className="space-y-2">
          <div className="flex items-center">
            <FieldTypeLabel htmlFor={field.id} type={libraryKey === 'custom_values' ? 'multi-select' : libraryKey === 'rating_choices' || libraryKey === 'value_weights' ? 'textarea' : 'select'} label={fieldState.label} required={isRequired} />
            <HelpTooltip content={field.tooltip || fieldState.tooltip} />
          </div>
          {libraryKey === 'custom_values' && (
            <QuestionnaireCustomValuesField
              field={field}
              value={formData[field.id]}
              disabled={!fieldState.isEnabled}
              onChange={(value) => onFieldChange(field.id, value)}
            />
          )}
          {libraryKey === 'rating_choices' && (
            <QuestionnaireRatingChoicesField fields={displayFields} formData={formData} />
          )}
          {libraryKey === 'value_weights' && (
            <QuestionnaireValueWeightsField fields={displayFields} formData={formData} formId={formId} />
          )}
          {libraryKey === 'answer_custom' && (
            <QuestionnaireCustomAnswerField
              field={field}
              fields={displayFields}
              formData={formData}
              value={formData[field.id]}
              disabled={!fieldState.isEnabled}
              onChange={(value) => onFieldChange(field.id, value)}
            />
          )}
          {libraryKey === 'answer_yes_no' && (
            <QuestionnaireLabelSelectField
              field={field}
              value={formData[field.id]}
              disabled={!fieldState.isEnabled}
              onChange={(value) => onFieldChange(field.id, value)}
            />
          )}
          {libraryKey === 'answer_rating' && (
            <QuestionnaireRatingAnswerField
              field={field}
              fields={displayFields}
              formData={formData}
              value={formData[field.id]}
              disabled={!fieldState.isEnabled}
              onChange={(value) => onFieldChange(field.id, value)}
            />
          )}
          {errors[field.id] && <p className="text-sm text-red-500">{errors[field.id]}</p>}
        </div>
      );
    }

    const commonProps = {
      field: {
        ...field,
        label: fieldState.label || field.label,
        options: fieldState.options !== undefined ? fieldState.options : field.options,
        tooltip: fieldState.tooltip || calculationTooltipForField(field, displayFields) || field.tooltip,
        errorMessage: fieldState.errorMessage || field.errorMessage,
      },
      value: formData[field.id],
      onChange: (value: any) => onFieldChange(field.id, value),
      error: errors[field.id],
      disabled: !fieldState.isEnabled,
    };

    switch (field.type as any) {
      // Enhanced Layout Fields
      case 'header':
        return <HeaderField {...commonProps} />;
      
      case 'description':
        return <DescriptionField {...commonProps} />;
      
      case 'section-break':
        return <SectionBreakField {...commonProps} />;
      
      case 'horizontal-line':
        return <HorizontalLineField {...commonProps} />;

      case 'rich-text':
        return <RichTextField {...commonProps} />;

      case 'full-width-container':
        return <FullWidthContainerField {...commonProps} />;

      // Enhanced Geographic Fields
      case 'address':
        return (
          <div className="space-y-2">
            <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
            <AddressField {...commonProps} />
          </div>
        );

      // Enhanced Input Fields
      case 'password':
        return <PasswordField {...commonProps} />;

      case 'tags':
        return <TagsField {...commonProps} />;

      case 'user-picker':
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <UserPickerField
              field={field}
              value={formData[field.id] || (field.customConfig?.allowMultiple ? [] : '')}
              onChange={(value) => onFieldChange(field.id, value)}
              error={errors[field.id]}
              disabled={!fieldState.isEnabled}
            />
          </div>
        );

      case 'group-picker':
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <GroupPickerField
              field={field}
              value={formData[field.id] || ''}
              onChange={(value) => onFieldChange(field.id, value)}
              disabled={!fieldState.isEnabled}
            />
          </div>
        );

      // Enhanced Media Fields
      case 'color':
        return <ColorField {...commonProps} />;

      case 'file':
        return <FileField {...commonProps} />;

case 'multi-select':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <MultiSelectField
        field={field}
        value={Array.isArray(formData[field.id]) ? formData[field.id] : []}
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
        fieldState={fieldState}
      />
    </div>
  );

case 'signature':
  return (
    <>
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <SignatureField
        field={field}
        value={formData[field.id] || ''}
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
      />
    </>
  );

case 'currency':
  return (
    <div className="space-y">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <CurrencyField
        field={field}
        value={
          formData[field.id] || {
            amount: 0,
            currency: field.customConfig?.defaultCurrency || 'USD',
          }
        }
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
      />
    </div>
  );

case 'country':
  return (
   <div className="space-y"> 
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <CountryField
        field={field}
        value={formData[field.id] || ''}
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
      />
    </div>
  );

case 'phone':
  return (
    <>
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <PhoneField
        field={field}
        value={formData[field.id] || ''}
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
      />
    </>
  );

case 'submission-access':
  return (
    <>
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <SubmissionAccessField
        field={field}
        value={
          formData[field.id] ||
          (field.customConfig?.allowMultiple ? [] : '')
        }
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
      />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </>
  );

      // Enhanced Email with validation
      case 'email':
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <Input
              id={field.id}
              type="email"
              value={formData[field.id] || ''}
              onChange={(e) => {
                onFieldChange(field.id, e.target.value);
                // Real-time validation if enabled
                const config = field.customConfig || {};
                if ((config as any).realTimeValidation !== false && e.target.value) {
                  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                  if (!emailRegex.test(e.target.value)) {
                    // Set error state instead of just logging
                    onFieldChange(field.id + '_error', (config as any).validationMessage || 'Invalid email format');
                  } else {
                    onFieldChange(field.id + '_error', '');
                  }
                }
              }}
              placeholder={field.placeholder}
              disabled={!fieldState.isEnabled}
            />
            {(errors[field.id] || formData[field.id + '_error']) && (
              <p className="text-sm text-red-500">
                {(field.customConfig as any)?.validationMessage || errors[field.id] || formData[field.id + '_error']}
              </p>
            )}
          </div>
        );

      // Enhanced URL with validation
      case 'url':
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <Input
              id={field.id}
              type="url"
              value={formData[field.id] || ''}
              onChange={(e) => {
                onFieldChange(field.id, e.target.value);
                const config = field.customConfig || {};
                if ((config as any).realTimeValidation === false) return;
                if (!e.target.value) {
                  onFieldChange(field.id + '_error', '');
                  return;
                }
                const protocol = (config as any).protocolRestriction;
                if (protocol === 'http-or-https') {
                  onFieldChange(
                    field.id + '_error',
                    urlProtocolError(e.target.value, protocol, (config as any).validationMessage),
                  );
                  return;
                }
                try {
                  const url = new URL(e.target.value);
                  if (protocol && protocol !== 'any' && !url.protocol.startsWith(protocol)) {
                    onFieldChange(field.id + '_error', `Invalid protocol, expected ${protocol}`);
                  } else {
                    onFieldChange(field.id + '_error', '');
                  }
                } catch {
                  onFieldChange(field.id + '_error', (config as any).validationMessage || 'Invalid URL format');
                }
              }}
              placeholder={field.placeholder || 'https://example.com'}
              disabled={!fieldState.isEnabled}
            />
            {(errors[field.id] || formData[field.id + '_error']) && (
              <p className="text-sm text-red-500">
                {(field.customConfig as any)?.validationMessage || errors[field.id] || formData[field.id + '_error']}
              </p>
            )}
          </div>
        );

      // Enhanced IP Address field
      case 'ip-address':
        return (
          <div className="space-y-2">
            <div className="flex items-center">
 <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <Input
              id={field.id}
              type="text"
              value={formData[field.id] || ''}
              onChange={(e) => {
                onFieldChange(field.id, e.target.value);
                // Real-time validation if enabled
                const config = field.customConfig || {};
                if (config.realTimeValidation !== false && e.target.value) {
                  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
                  const ipv6Regex = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;
                  if (!ipv4Regex.test(e.target.value) && !ipv6Regex.test(e.target.value)) {
                    console.log('Invalid IP address format');
                  }
                }
              }}
              placeholder={field.placeholder || '192.168.0.1'}
              disabled={!fieldState.isEnabled}
            />
            {errors[field.id] && (
              <p className="text-sm text-red-500">
                {field.customConfig?.validationMessage || errors[field.id]}
              </p>
            )}
          </div>
        );

      // Enhanced Date with auto-fill and format display
      case 'date':
        const dateConfig = field.customConfig || {};
        const dateValue = dateConfig.autoPopulate && !formData[field.id] 
          ? new Date().toISOString().split('T')[0] 
          : formData[field.id] || '';
        
        // Format display based on configuration
        const getFormattedDateDisplay = (value: string) => {
          if (!value) return '';
          const date = new Date(value);
          const format = dateConfig.format || 'default';
          
          switch (format) {
            case 'MM/dd/yyyy': return date.toLocaleDateString('en-US');
            case 'dd/MM/yyyy': return date.toLocaleDateString('en-GB');
            case 'yyyy-MM-dd': return date.toISOString().split('T')[0];
            case 'dd MMM yyyy': return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
            case 'MMM dd, yyyy': return date.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
            case 'ISO': return date.toISOString().split('T')[0];
            case 'Long Date': return date.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
            default: return date.toLocaleDateString();
          }
        };
        
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <Input
              id={field.id}
              type="date"
              value={dateValue}
              onChange={(e) => onFieldChange(field.id, e.target.value)}
              placeholder={field.placeholder}
              disabled={!fieldState.isEnabled}
              min={dateConfig.minDate}
              max={dateConfig.maxDate}
            />
            {/* Show formatted preview if different from input format */}
            {dateValue && dateConfig.format && dateConfig.format !== 'YYYY-MM-DD' && (
              <p className="text-xs text-muted-foreground">
                Preview: {getFormattedDateDisplay(dateValue)}
              </p>
            )}
            {errors[field.id] && (
              <p className="text-sm text-red-500">{errors[field.id]}</p>
            )}
          </div>
        );

      // Enhanced Time with auto-fill
      case 'time':
        const timeConfig = field.customConfig || {};
        const timeFormat = timeConfig.format || '24';
        const timeValue = timeConfig.autoPopulate && !formData[field.id] 
          ? new Date().toTimeString().split(' ')[0].slice(0, 5)
          : formData[field.id] || '';
        
        // Format time display based on 12/24 hour setting
        const formatTimeDisplay = (value: string) => {
          if (!value) return '';
          if (timeFormat === '12') {
            const [hours, minutes] = value.split(':');
            const hour = parseInt(hours, 10);
            const ampm = hour >= 12 ? 'PM' : 'AM';
            const hour12 = hour % 12 || 12;
            return `${hour12}:${minutes} ${ampm}`;
          }
          // 24-hour format - just return as is (HH:mm)
          return value;
        };
        
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <Input
              id={field.id}
              type="time"
              value={timeValue}
              onChange={(e) => onFieldChange(field.id, e.target.value)}
              placeholder={field.placeholder}
              disabled={!fieldState.isEnabled}
            />
            {/* Show formatted preview below */}
            {timeValue && (
              <p className="text-sm text-muted-foreground">
                Displayed as: {formatTimeDisplay(timeValue)}
              </p>
            )}
            {errors[field.id] && (
              <p className="text-sm text-red-500">{errors[field.id]}</p>
            )}
          </div>
        );

      // Enhanced DateTime with auto-fill
      case 'datetime':
        const datetimeConfig = field.customConfig || {};
        const datetimeValue = datetimeConfig.autoPopulate && !formData[field.id] 
          ? new Date().toISOString().slice(0, 16)
          : toDateTimeLocalValue(formData[field.id]);
        
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <Input
              id={field.id}
              type="datetime-local"
              value={datetimeValue}
              onChange={(e) => onFieldChange(field.id, e.target.value)}
              placeholder={field.placeholder}
              disabled={!fieldState.isEnabled}
            />
            {errors[field.id] && (
              <p className="text-sm text-red-500">{errors[field.id]}</p>
            )}
          </div>
        );

      // Keep all existing field types
case 'text':
  const textPattern = field.validation?.pattern;
  const textValue = formData[field.id] ?? '';
  const patternValid = !textPattern || !textValue || new RegExp(textPattern).test(textValue);
  
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
        <HelpTooltip content={field.tooltip || fieldState.tooltip} />
      </div>
      <Input
        id={field.id}
        type="text"
        value={textValue}
        placeholder={field.placeholder}
        disabled={!fieldState.isEnabled}
        maxLength={field.validation?.maxLength}
        pattern={textPattern}
        onChange={(e) => onFieldChange(field.id, e.target.value)}
      />

      {/* Combined validation hint - shows on focus/type, auto-vanishes */}
      <ValidationHint field={field} value={formData[field.id]} type="text" />

      {/* Pattern validation error */}
      {textPattern && textValue && !patternValid && (
        <p className="text-sm text-red-500">
          {field.validation?.message || 'Value does not match the required pattern'}
        </p>
      )}

      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );


case 'textarea':
  const textareaPattern = field.validation?.pattern;
  const textareaValue = formData[field.id] ?? '';
  const textareaPatternValid = !textareaPattern || !textareaValue || new RegExp(textareaPattern).test(textareaValue);
  const textareaRows = Math.max(1, Number(field.customConfig?.rows) || 1);
  
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
        <HelpTooltip content={field.tooltip || fieldState.tooltip} />
      </div>
      <Textarea
        id={field.id}
        value={textareaValue}
        placeholder={field.placeholder}
        disabled={!fieldState.isEnabled}
        maxLength={field.validation?.maxLength}
        rows={textareaRows}
        onChange={(e) => onFieldChange(field.id, e.target.value)}
        className={textareaRows <= 1 ? 'min-h-10 resize-y py-2 leading-normal' : 'resize-y'}
      />

      {/* Combined validation hint - shows on focus/type, auto-vanishes */}
      <ValidationHint field={field} value={formData[field.id]} type="text" />

      {/* Pattern validation error */}
      {textareaPattern && textareaValue && !textareaPatternValid && (
        <p className="text-sm text-red-500">
          {field.validation?.message || 'Value does not match the required pattern'}
        </p>
      )}

      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

      case 'number':
        const handleNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
          const value = e.target.value;
          const maxLength = field.validation?.maxLength;
          
          // Restrict input to maxLength if specified
          if (maxLength && value.length > maxLength) {
            return; // Don't allow typing beyond max length
          }
          
          onFieldChange(field.id, value);
        };
        
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <Input
              id={field.id}
              type="number"
              value={formData[field.id] ?? ''}
              onChange={handleNumberChange}
              placeholder={field.placeholder}
              disabled={!fieldState.isEnabled}
              min={field.validation?.min}
              max={field.validation?.max}
              step={field.customConfig?.step || 1}
            />
            {/* Combined validation hint - shows on type, auto-vanishes */}
            <ValidationHint field={field} value={formData[field.id]} type="number" />
            {errors[field.id] && (
              <p className="text-sm text-red-500">{errors[field.id]}</p>
            )}
          </div>
        );
        
      case 'select':
  // Use fieldState.options if available (from rules), otherwise use field.options
  const selectOptions = fieldState.options !== undefined ? fieldState.options : field.options;
  const selectedValue = selectOptionValue(selectOptions, formData[field.id]);
  const selectedOption = selectOptions?.find(opt => opt.value === selectedValue);
  const selectConfig = field.customConfig || {};
  const isSearchable = selectConfig.searchable;
  
  if (isSearchable) {
    return (
      <SelectFieldWithSearch
        field={field}
        value={selectedValue}
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
        required={isRequired}
        fieldState={fieldState}
      />
    );
  }

  return (
    <div className="space-y-2">
      {/* Field Label */}
      <div className="flex items-center">
        <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
        <HelpTooltip content={field.tooltip || fieldState.tooltip} />
      </div>

      {/* Select Input */}
      <Select
        value={selectedValue}
        onValueChange={(value) => onFieldChange(field.id, value)}
        disabled={!fieldState.isEnabled}
      >
        <SelectTrigger>
          <SelectValue placeholder={field.placeholder}>
            {selectedOption && (
              <div className="flex items-center gap-2">
                {/* Image if present */}
                {selectedOption.image && (
                  <img
                    src={selectedOption.image}
                    alt={selectedOption.label || 'Option image'}
                    className="w-6 h-6 object-cover rounded border border-border flex-shrink-0"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                )}

                {/* Label if present */}
                {selectedOption.label && <span>{selectedOption.label}</span>}

                {/* Color fallback */}
                {!selectedOption.image && !selectedOption.label && selectedOption.color && (
                  <div
                    className="w-3 h-3 rounded-full border border-gray-300 flex-shrink-0"
                    style={{ backgroundColor: selectedOption.color }}
                  />
                )}
              </div>
            )}
          </SelectValue>
        </SelectTrigger>

        <SelectContent>
          {selectOptions?.filter(option => option.value && option.value.trim() !== '').map((option) => (
            <SelectItem key={option.id} value={option.value}>
              <div className="flex items-center gap-2">
                {/* Image if present */}
                {option.image && (
                  <img
                    src={option.image}
                    alt={option.label || 'Option image'}
                    className="w-6 h-6 object-cover rounded border border-border flex-shrink-0"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                )}

                {/* Label if present */}
                {option.label && <span>{option.label}</span>}

                {/* Color fallback */}
                {!option.image && !option.label && option.color && (
                  <div
                    className="w-3 h-3 rounded-full border border-gray-300 flex-shrink-0"
                    style={{ backgroundColor: option.color }}
                  />
                )}
              </div>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Error Message */}
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'radio':
  const radioConfig = field.customConfig || {};
  const radioOrientation = radioConfig.orientation || 'vertical';
  const isRadioSearchable = radioConfig.searchable;
  
  if (isRadioSearchable) {
    return (
      <RadioFieldWithSearch
        field={field}
        value={formData[field.id] || ''}
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
        required={isRequired}
        fieldState={fieldState}
      />
    );
  }
  
  // Use fieldState.options if available (from rules), otherwise use field.options
  const radioOptions = fieldState.options !== undefined ? fieldState.options : field.options;
  const hasScrollbar = radioOptions && radioOptions.length > 7;

  return (
    <div className="space-y-2">
      {/* Field Label */}
      <div className="flex items-center justify-between">
        <div className="flex items-center">
          <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
          <HelpTooltip content={field.tooltip || fieldState.tooltip} />
        </div>
        {radioConfig.clearable !== false && formData[field.id] && fieldState.isEnabled && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onFieldChange(field.id, '')}
            className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            Clear
          </Button>
        )}
      </div>

      {/* Radio Options */}
      <div className={hasScrollbar ? 'max-h-64 overflow-y-auto border rounded-lg p-3 bg-background' : ''}>
        <RadioGroup
          value={formData[field.id] || ''}
          onValueChange={(value) => onFieldChange(field.id, value)}
          disabled={!fieldState.isEnabled}
          className={radioOrientation === 'horizontal' ? 'flex flex-wrap gap-4' : 'space-y-3'}
        >
          {radioOptions?.map((option) => (
            <div key={option.id} className="flex items-center space-x-2">
              {/* Radio Button */}
              <RadioGroupItem value={option.value} id={option.id} />

              {/* Label + Image + Color */}
              <Label htmlFor={option.id} className="flex items-center gap-2 cursor-pointer">
                
                {/* Image if present */}
                {option.image && (
                  <img
                    src={option.image}
                    alt={option.label || 'Option image'}
                    className="w-8 h-8 object-cover rounded border border-border flex-shrink-0"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                )}

                {/* Label if present */}
                {option.label && <span>{option.label}</span>}

                {/* Color fallback when no image and no label */}
                {!option.image && !option.label && option.color && (
                  <div
                    className="w-3 h-3 rounded-full border border-gray-300 flex-shrink-0"
                    style={{ backgroundColor: option.color }}
                  />
                )}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </div>

      {/* Error Message */}
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

        case 'checkbox':
        return (
          <div className="space-y-2">
            <div className="flex items-center space-x-2">
              <Checkbox
                id={field.id}
                checked={formData[field.id] || false}
                onCheckedChange={(checked) => onFieldChange(field.id, checked)}
                disabled={!fieldState.isEnabled}
              />
 <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            {errors[field.id] && (
              <p className="text-sm text-red-500">{errors[field.id]}</p>
            )}
          </div>
        );
      case 'toggle-switch':
        return (
          <div className="space-y-3">
            <div className="flex items-center">
 <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <Switch
              id={field.id}
              checked={formData[field.id] || false}
              onCheckedChange={(checked) => onFieldChange(field.id, checked)}
              disabled={!fieldState.isEnabled}
            />
            {errors[field.id] && (
              <p className="text-sm text-red-500">{errors[field.id]}</p>
            )}
          </div>
        );
      case 'slider':
        const sliderMin = field.customConfig?.min ?? field.validation?.min ?? 0;
        const sliderMax = field.customConfig?.max ?? field.validation?.max ?? 100;
        const sliderStep = field.customConfig?.step ?? 1;
        const sliderValue = formData[field.id] !== undefined ? formData[field.id] : sliderMin;
        return (
          <div className="space-y-2">
            <div className="flex items-center">
              <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
              <HelpTooltip content={field.tooltip || fieldState.tooltip} />
            </div>
            <div className="flex items-center gap-4">
              <Slider
                value={[sliderValue]}
                onValueChange={(value) => onFieldChange(field.id, value[0])}
                max={sliderMax}
                min={sliderMin}
                step={sliderStep}
                disabled={!fieldState.isEnabled}
                className="flex-1"
              />
              {field.customConfig?.showValue !== false && (
                <span className="text-sm font-medium min-w-[3rem] text-right">{sliderValue}</span>
              )}
            </div>
            {field.customConfig?.showLabels && (
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{sliderMin}</span>
                <span>{sliderMax}</span>
              </div>
            )}
            {errors[field.id] && (
              <p className="text-sm text-red-500">{errors[field.id]}</p>
            )}
          </div>
        );
case 'rating':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <RatingField {...commonProps} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'record-table':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <RecordTableField {...commonProps} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'matrix-grid':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <MatrixGridField {...commonProps} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'cross-reference':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <CrossReferenceField {...commonProps} formData={formData} isEditing={!!currentSubmissionId} onRequestEdit={onRequestEdit} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

// New Field Types
case 'barcode':
  return (
    <div className="space-y">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <BarcodeField {...commonProps} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'approval':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <ApprovalField 
        {...commonProps} 
        formData={formData} 
        allFields={fields} 
      />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'dynamic-dropdown':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <DynamicDropdownField {...commonProps} formData={formData} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'calculated':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <CalculatedField {...commonProps} formData={formData} allFormFields={allFormFields} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'conditional-section':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <ConditionalSectionField {...commonProps} formData={formData} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'geo-location':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <GeoLocationField {...commonProps} />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'child-cross-reference':
  return (
    <div className="space-y-2">
      {questionnaireFieldCategory(field) === null ? (
        <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      ) : null}
      <ChildCrossReferenceField
        {...commonProps}
        currentFormId={formId}
        currentSubmissionId={currentSubmissionId}
        formData={formData}
        onRequestEdit={onRequestEdit}
      />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

case 'query-field':
  return (
    <div className="space-y-2">
      <FieldTypeLabel htmlFor={field.id} type={field.type} label={fieldState.label} required={isRequired} />
      <QueryField
        field={field}
        value={formData[field.id]}
        onChange={(value) => onFieldChange(field.id, value)}
        error={errors[field.id]}
        disabled={!fieldState.isEnabled}
        formData={formData}
        onFieldChange={onFieldChange}
        currentFormId={formId}
        currentSubmissionId={currentSubmissionId}
        calculations={calculations}
      />
      {errors[field.id] && (
        <p className="text-sm text-red-500">{errors[field.id]}</p>
      )}
    </div>
  );

      default:
        return (
          <div className="p-4 border border-dashed border-gray-300 rounded-lg">
            <p className="text-sm text-gray-500">
              Field type "{field.type}" is not yet implemented
            </p>
          </div>
        );
    }
  };

  const handleAIAutoFill = (values: Record<string, any>) => {
    Object.entries(values).forEach(([fieldId, value]) => {
      onFieldChange(fieldId, value);
    });
  };

  const fieldsBody = (
    <>
      {showAIAutoFill && safeFields.length > 0 && (
        <div className="flex items-center gap-2 pb-2 border-b">
          <AIAutoFillInput
            formFields={safeFields}
            currentValues={formData}
            formName={formName}
            formDescription={formDescription}
            onAutoFill={handleAIAutoFill}
          />
          <span className="text-xs text-muted-foreground">
            Describe your request and AI will fill relevant fields
          </span>
        </div>
      )}
      
      <div className={`grid items-start gap-6 ${ columns === 1 ? 'grid-cols-1' : columns === 2 ? 'grid-cols-2' : 'grid-cols-3' }`}>
        {safeFields.map((field) => {
          if (calculationShownOnTarget(field, displayFields, fieldStates)) return null;
          const fullWidthTypes = ['header', 'description', 'section-break', 'horizontal-line', 'rich-text', 'record-table', 'cross-reference', 'matrix-grid', 'child-cross-reference', 'approval', 'geo-location', 'query-field', 'workflow-trigger', 'full-width-container'];
          const spanFull = columns > 1 && (field.type === 'query-field'
            ? queryFieldSpansFormColumns(field, displayFields) || Boolean(field.isFullWidth) || field.fieldCategory === 'full-width'
            : fieldSpansFormColumns(field, fullWidthTypes));
          const writers = calculationsWritingField(field.id, displayFields);
          const shownField = writers.length > 0
            ? { ...field, tooltip: calculationTooltipForField(field, displayFields) || field.tooltip }
            : field;
          return (
          <div 
            key={field.id} 
            id={`field-${field.id}`}
            className={`min-w-0 w-full space-y-2 transition-all duration-300 ${spanFull ? 'col-span-full' : ''} ${ highlightedFieldId === field.id ? 'ring-2 ring-blue-500 bg-blue-50 dark:bg-blue-950/20 dark:ring-blue-400 rounded-lg p-3 animate-pulse' : '' }`}
          >
            {writers.length > 0 ? (
              <div className="relative pr-8">
                {renderField(shownField)}
                <div className="absolute right-0 top-0">
                  <CalculationRefreshButton fieldId={field.id} formFields={displayFields} calculations={calculations} />
                </div>
                <CalculationFieldError fieldId={field.id} formFields={displayFields} calculations={calculations} />
              </div>
            ) : renderField(field)}
          </div>
          );
        })}
      </div>
    </>
  );

  if (!showButtons) {
    return fieldsBody;
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {fieldsBody}
      <div className="flex justify-end space-x-3">
        {onSave && (
          <Button type="button" variant="outline" onClick={handleSave}>
            Save Draft
          </Button>
        )}
        <Button type="submit">
          Submit Form
        </Button>
      </div>
    </form>
  );
}

export function FormFieldsRenderer(props: FormFieldsRendererProps) {
  const parent = React.useContext(FormConditionContext);
  const fields = Array.isArray(props.fields) ? props.fields : [];
  const all = (props.allFormFields || []).map(f => f?.originalField).filter(Boolean) as FormField[];
  const merged = [...all.filter(f => f && f.id && !fields.some(x => x.id === f.id)), ...fields];
  const value = {
    fields: merged,
    formData: props.formData,
    submissionId: props.currentSubmissionId || (props.formId ? undefined : parent.submissionId),
  };
  return (
    <FormConditionContext.Provider value={value}>
      <FormFieldsRendererContent {...props} />
    </FormConditionContext.Provider>
  );
}
