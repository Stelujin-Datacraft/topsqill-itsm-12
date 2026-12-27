
import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { backend as supabase } from '@/services/api';
import { FormOption, FormFieldOption } from '@/types/conditions';
import { useProject } from '@/contexts/ProjectContext';
import { STATIC_LAYOUT_FIELD_TYPES, WORKFLOW_VALUE_FIELD_EXCLUSIONS } from '@/utils/workflowFieldFiltering';

export function useConditionFormData() {
  const { currentProject } = useProject();
  
  const { data: forms, isLoading } = useQuery({
    queryKey: ['condition-forms', currentProject?.id],
    queryFn: async () => {
      if (!currentProject?.id) {
        console.log('🔍 No project selected, skipping form fetch');
        return [];
      }
      
      console.log('🔍 Fetching published forms for project:', currentProject.id);
      const { data: formsData, error: formsError } = await supabase
        .from('forms')
        .select(`
          id,
          name,
          status
        `)
        .eq('project_id', currentProject.id)
        .in('status', ['published', 'active']);

      if (formsError) {
        console.error('❌ Error fetching forms:', formsError);
        throw formsError;
      }

      console.log('✅ Fetched published forms:', formsData?.length || 0);

      // Batch fetch all fields for all forms in a single query (N+1 optimization)
      const formIds = formsData.map(f => f.id);
      const { data: allFieldsData, error: fieldsError } = await supabase
        .from('form_fields')
        .select('*')
        .in('form_id', formIds)
        .order('field_order');

      if (fieldsError) {
        console.error('❌ Error fetching form fields:', fieldsError);
        throw fieldsError;
      }

      // Group fields by form_id for efficient lookup
      const fieldsByFormId = new Map<string, typeof allFieldsData>();
      for (const field of allFieldsData || []) {
        const formId = field.form_id;
        if (!fieldsByFormId.has(formId)) {
          fieldsByFormId.set(formId, []);
        }
        fieldsByFormId.get(formId)!.push(field);
      }

      // Process forms with their pre-fetched fields
      const formsWithFields = formsData.map((form) => {
        const fieldsData = fieldsByFormId.get(form.id) || [];

        // Filter out static/layout fields AND non-input value fields
        // (e.g. signature, barcode, file) — not useful in condition comparisons
        const dataFields = fieldsData.filter(
          field => !WORKFLOW_VALUE_FIELD_EXCLUSIONS.includes(field.field_type as any)
        );

        const fields: FormFieldOption[] = dataFields.map(field => {
          let processedOptions: Array<{ id: string; value: string; label: string }> = [];
          
          // Handle options - could be array, JSON string, or null
          let rawOptions = field.options;
          
          if (typeof rawOptions === 'string') {
            try {
              rawOptions = JSON.parse(rawOptions);
            } catch (e) {
              rawOptions = [];
            }
          }
          
          if (rawOptions && Array.isArray(rawOptions) && rawOptions.length > 0) {
            processedOptions = rawOptions.map((opt: any) => ({
              id: String(opt.id || opt.value || opt.label || opt),
              value: String(opt.value || opt.id || opt.label || opt),
              label: String(opt.label || opt.value || opt.id || opt)
            }));
          }

          // Parse custom_config if it's a string or non-object
          let customConfig: Record<string, any> = {};
          if (field.custom_config) {
            if (typeof field.custom_config === 'string') {
              try {
                customConfig = JSON.parse(field.custom_config);
              } catch (e) {
                customConfig = {};
              }
            } else if (typeof field.custom_config === 'object' && !Array.isArray(field.custom_config)) {
              customConfig = field.custom_config as Record<string, any>;
            }
          }

          // Parse validation if needed
          let validation: Record<string, any> = {};
          if (field.validation) {
            if (typeof field.validation === 'string') {
              try {
                validation = JSON.parse(field.validation);
              } catch (e) {
                validation = {};
              }
            } else if (typeof field.validation === 'object' && !Array.isArray(field.validation)) {
              validation = field.validation as Record<string, any>;
            }
          }

          return {
            id: field.id,
            label: field.label,
            type: field.field_type,
            options: processedOptions,
            required: field.required || false,
            custom_config: customConfig,
            validation: validation
          };
        });

        return {
          id: form.id,
          name: form.name,
          fields
        };
      });

      return formsWithFields as FormOption[];
    },
    enabled: !!currentProject?.id
  });

  return {
    forms: forms || [],
    isLoading
  };
}

export function useFormFields(formId: string | undefined, includeAllConditionFields = false) {
  const [fields, setFields] = useState<FormFieldOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!formId) {
      setFields([]);
      return;
    }

    const fetchFields = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('form_fields')
          .select('*')
          .eq('form_id', formId)
          .order('field_order');

        if (error) throw error;

        // Conditions may reference file/image/attachment (empty / not-empty checks).
        // Still exclude static layout + non-comparable complex types.
        const conditionExclusions = [
          ...STATIC_LAYOUT_FIELD_TYPES,
          'signature',
          'barcode',
          'geo-location',
          'matrix-grid',
          'record-table',
          'cross-reference',
          'query',
          'calculated',
        ] as const;

        const dataFields = data.filter(
          field => includeAllConditionFields
            ? !STATIC_LAYOUT_FIELD_TYPES.includes(field.field_type as any)
              && !['conditional-section', 'horizontal-line', 'password'].includes(field.field_type)
            : !conditionExclusions.includes(field.field_type as any)
        );

        const formattedFields: FormFieldOption[] = dataFields.map(field => {
          let processedOptions: Array<{ id: string; value: string; label: string }> = [];
          
          // Handle options - could be array, JSON string, or null
          let rawOptions = field.options;
          
          // If options is a string, try to parse it as JSON
          if (typeof rawOptions === 'string') {
            try {
              rawOptions = JSON.parse(rawOptions);
            } catch (e) {
              rawOptions = [];
            }
          }
          
          // Now process the options array
          if (rawOptions && Array.isArray(rawOptions) && rawOptions.length > 0) {
            processedOptions = rawOptions.map((opt: any) => ({
              id: String(opt.id || opt.value || opt.label || opt),
              value: String(opt.value || opt.id || opt.label || opt),
              label: String(opt.label || opt.value || opt.id || opt)
            }));
          }

          // Parse custom_config if it's a string or non-object
          let customConfig: Record<string, any> = {};
          if (field.custom_config) {
            if (typeof field.custom_config === 'string') {
              try {
                customConfig = JSON.parse(field.custom_config);
              } catch (e) {
                customConfig = {};
              }
            } else if (typeof field.custom_config === 'object' && !Array.isArray(field.custom_config)) {
              customConfig = field.custom_config as Record<string, any>;
            }
          }

          // Parse validation if needed
          let validation: Record<string, any> = {};
          if (field.validation) {
            if (typeof field.validation === 'string') {
              try {
                validation = JSON.parse(field.validation);
              } catch (e) {
                validation = {};
              }
            } else if (typeof field.validation === 'object' && !Array.isArray(field.validation)) {
              validation = field.validation as Record<string, any>;
            }
          }

          return {
            id: field.id,
            label: field.label,
            type: field.field_type,
            options: processedOptions,
            required: field.required || false,
            custom_config: customConfig,
            validation: validation
          };
        });

        console.log('✅ Fetched fields:', formattedFields.length);
        setFields(formattedFields);
      } catch (error) {
        console.error('❌ Error fetching form fields:', error);
        setFields([]);
      } finally {
        setLoading(false);
      }
    };

    fetchFields();
  }, [formId, includeAllConditionFields]);

  return { fields, loading };
}
