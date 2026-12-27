import React, { useEffect, useState, useMemo } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { backend as supabase } from '@/services/api';
import { FormField } from '@/types/form';
import { Loader2 } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { 
  WORKFLOW_VALUE_FIELD_EXCLUSIONS,
  getCompatibleTypes,
  getTypeCompatibilityLabel 
} from '@/utils/workflowFieldFiltering';

interface DynamicFieldSelectorProps {
  triggerFormId?: string;
  targetFieldType?: string;
  value: string;
  onValueChange: (fieldId: string, fieldName: string, sourceForm: 'trigger', fieldType?: string) => void;
  placeholder?: string;
}

export function DynamicFieldSelector({ 
  triggerFormId, 
  targetFieldType,
  value, 
  onValueChange, 
  placeholder = "Select source field" 
}: DynamicFieldSelectorProps) {
  const [triggerFields, setTriggerFields] = useState<FormField[]>([]);
  const [triggerFormName, setTriggerFormName] = useState<string>('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchFields = async () => {
      // Clear fields if no trigger form ID
      if (!triggerFormId) {
        setTriggerFields([]);
        setTriggerFormName('');
        return;
      }
      
      setLoading(true);
      try {
        // Fetch trigger form fields
        const { data: triggerFieldsData, error: triggerFieldsError } = await supabase
          .from('form_fields')
          .select('*')
          .eq('form_id', triggerFormId)
          .order('field_order', { ascending: true });

        if (!triggerFieldsError && triggerFieldsData) {
          // Use centralized static field filtering
          const dataFields = triggerFieldsData
            .filter(field => !WORKFLOW_VALUE_FIELD_EXCLUSIONS.includes(field.field_type as any))
            .map(field => ({
              id: field.id,
              type: field.field_type,
              label: field.label,
              options: field.options || [],
            } as FormField));
          console.log('📋 DynamicFieldSelector: Found', dataFields.length, 'trigger fields');
          setTriggerFields(dataFields);
        }

        const { data: triggerFormData } = await supabase
          .from('forms')
          .select('name')
          .eq('id', triggerFormId)
          .single();

        if (triggerFormData) {
          setTriggerFormName(triggerFormData.name);
        }

      } catch (error) {
        console.error('Error loading fields:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchFields();
  }, [triggerFormId]);

  // Filter fields from the form that started the workflow
  const compatibleFields = useMemo(() => {
    const compatibleTypes = getCompatibleTypes(targetFieldType || '');
    return triggerFields.filter(field => compatibleTypes.includes(field.type.toLowerCase()));
  }, [triggerFields, targetFieldType]);

  // Show message if no trigger form is configured
  if (!triggerFormId) {
    return (
      <div className="space-y-2">
        <Label>Select Source Field *</Label>
        <div className="p-3 text-sm text-amber-600 bg-amber-50 dark:bg-amber-950/30 dark:text-amber-400 rounded-md border border-amber-200 dark:border-amber-800">
          ⚠️ Please configure a trigger form in the Start node first to enable dynamic field selection.
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading compatible fields...
      </div>
    );
  }

  const hasNoFields = compatibleFields.length === 0;
  const compatibleTypes = getCompatibleTypes(targetFieldType || '');

  return (
    <div className="space-y-2">
      <Label>Select Source Field *</Label>
      <Select 
        value={value} 
        onValueChange={(fieldId) => {
          const selectedField = compatibleFields.find(f => f.id === fieldId);
          if (selectedField) {
            onValueChange(fieldId, selectedField.label, 'trigger', selectedField.type);
          }
        }}
      >
        <SelectTrigger>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent className="bg-background z-50 max-h-[300px]">
          {hasNoFields ? (
            <div className="p-2 text-sm text-muted-foreground">
              No compatible fields found for type "{targetFieldType}"
            </div>
          ) : (
            <>
              <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground bg-muted/50">
                📥 From Trigger Form ({triggerFormName})
              </div>
              {compatibleFields.map((field) => (
                <SelectItem key={`trigger-${field.id}`} value={field.id}>
                  <div className="flex items-center gap-2">
                    <span>{field.label}</span>
                    <span className="text-xs text-muted-foreground">({field.type})</span>
                  </div>
                </SelectItem>
              ))}
            </>
          )}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        Showing fields compatible with <span className="font-medium">{targetFieldType}</span> type
        {compatibleTypes.length > 1 && (
          <span className="block mt-1">
            Compatible types: {compatibleTypes.slice(0, 5).join(', ')}{compatibleTypes.length > 5 ? '...' : ''}
          </span>
        )}
      </p>
    </div>
  );
}
