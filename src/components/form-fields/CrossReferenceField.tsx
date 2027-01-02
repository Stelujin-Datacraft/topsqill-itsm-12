
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FormField } from '@/types/form';
import { Button } from '@/components/ui/button';
import { Settings, Plus } from 'lucide-react';
import { FieldConfigurationDialog } from './FieldConfigurationDialog';
import { OptimizedFormDataTable } from './OptimizedFormDataTable';
import { CrossReferenceEmbeddedChart } from './CrossReferenceEmbeddedChart';
import { CreateRecordDialog } from './CreateRecordDialog';
import { useForm } from '@/contexts/FormContext';
import { useCrossReferenceSync } from '@/hooks/useCrossReferenceSync';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useProject } from '@/contexts/ProjectContext';
import { useFormAccess } from '@/components/FormBuilder/FieldPropertiesDialog/hooks/useFormAccess';
import { backend as supabase } from '@/services/api';
import { isCompactCrossReference } from '@/lib/crossReferenceLayout';
import { cn } from '@/lib/utils';

interface CrossReferenceFieldProps {
  field: FormField;
  value?: any;
  onChange?: (value: any) => void;
  onFieldUpdate?: (fieldId: string, updates: Partial<FormField>) => void;
  isPreview?: boolean;
  error?: string;
  disabled?: boolean;
  currentFormId?: string;
  onCrossReferenceSync?: (options: any) => Promise<void>;
  formData?: Record<string, any>;
  isEditing?: boolean; // Whether we're editing an existing submission (vs creating new)
  onRequestEdit?: () => void;
}

export function CrossReferenceField({ field, value, onChange, onFieldUpdate, isPreview, error, disabled, currentFormId, onCrossReferenceSync, formData = {}, isEditing = false, onRequestEdit }: CrossReferenceFieldProps) {
  const navigate = useNavigate();
  const { forms } = useForm();
  const { accessibleForms } = useFormAccess();
  const { syncCrossReferenceField } = useCrossReferenceSync();
  const { currentProject } = useProject();
  const { hasPermission } = useUnifiedAccessControl(currentProject?.id);
  const [configOpen, setConfigOpen] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<'select' | 'create' | null>(null);
  const [targetFormFields, setTargetFormFields] = useState<Array<{ id: string; label: string; field_type: string; options?: any }>>([]);
  
  // Fetch target form fields for embedded chart
  useEffect(() => {
    const fetchTargetFields = async () => {
      const targetFormId = field.customConfig?.targetFormId;
      if (!targetFormId) return;
      
      const { data } = await supabase
        .from('form_fields')
        .select('id, label, field_type, options')
        .eq('form_id', targetFormId)
        .order('field_order');
      
      if (data) setTargetFormFields(data);
    };
    fetchTargetFields();
  }, [field.customConfig?.targetFormId]);
  
  // Use accessible forms for finding target form
  const formsToUse = accessibleForms.length > 0 ? accessibleForms : forms;

  const handleConfigSave = async (config: any) => {
    console.log('Saving cross reference configuration:', config);
    
    const previousTargetFormId = field.customConfig?.targetFormId;
    const newTargetFormId = config.targetFormId;
    
    // Update the field's customConfig first
    if (onFieldUpdate) {
      onFieldUpdate(field.id, {
        customConfig: {
          ...field.customConfig,
          ...config
        }
      });
    }

    // Sync child cross-reference field if target form changed and we have the required data
    if (currentFormId && newTargetFormId && newTargetFormId !== previousTargetFormId) {
      const currentForm = forms.find(f => f.id === currentFormId);
      
      try {
        console.log('Syncing child cross-reference field');
        
        const syncOptions = {
          parentFormId: currentFormId,
          parentFieldId: field.id,
          parentFormName: currentForm?.name || 'Unknown Form',
          targetFormId: newTargetFormId,
          previousTargetFormId: previousTargetFormId
        };

        // Use the provided sync function first, fallback to hook
        if (onCrossReferenceSync) {
          await onCrossReferenceSync(syncOptions);
        } else {
          await syncCrossReferenceField(syncOptions);
        }
        
        console.log('Successfully synced child cross-reference field');
      } catch (error) {
        console.error('Error syncing child cross-reference field:', error);
        // Don't throw error to prevent blocking the config save
      }
    }
  };

  const handleSelectionChange = (selectedRecords: any[]) => {
    console.log('Cross reference selection changed:', selectedRecords);
    // Call onChange with the selected records
    if (onChange) {
      onChange(selectedRecords);
    }
  };

  const targetForm = formsToUse.find(f => f.id === field.customConfig?.targetFormId);
  
  // Check if user has permission to create records in the target form (based on read access)
  // For users with roles, check both top-level AND specific form permission
  // This ensures role-based users can only create records in forms they have explicit access to
  const canCreateRecord = !isPreview && targetForm && hasPermission('forms', 'read', targetForm.id);

  const handleCreateRecord = () => {
    setCreateDialogOpen(true);
  };

  const handleRecordCreated = async (created?: { id: string; submission_ref_id?: string; form_id: string }) => {
    // Auto-link the newly created record to this cross-reference field
    if (created && onChange) {
      const currentValue = Array.isArray(value) ? value : [];
      const alreadyLinked = currentValue.some((v: any) =>
        (v?.id && v.id === created.id) ||
        (v?.submission_ref_id && created.submission_ref_id && v.submission_ref_id === created.submission_ref_id)
      );
      if (!alreadyLinked) {
        onChange([...currentValue, {
          id: created.id,
          submission_ref_id: created.submission_ref_id,
          form_id: created.form_id,
        }]);
      }
    }
    setRefreshTrigger(prev => prev + 1);
  };

  // Create properly typed config object with better defaults
  const tableConfig = field.customConfig?.targetFormId ? {
    targetFormId: field.customConfig.targetFormId,
    targetFormName: field.customConfig.targetFormName || targetForm?.name || 'Unknown Form',
    filters: field.customConfig.filters || [],
    dynamicFieldMappings: field.customConfig.dynamicFieldMappings || [],
    displayColumns: field.customConfig.displayColumns || [],
    tableDisplayFields: field.customConfig.tableDisplayFields || [],
    enableSorting: field.customConfig.enableSorting ?? true,
    enableSearch: field.customConfig.enableSearch ?? true,
    pageSize: field.customConfig.pageSize || 10,
    isParentReference: field.customConfig.isParentReference || false,
    selectionLayout: field.customConfig.selectionLayout || 'single',
    singleDisplayField: field.customConfig.singleDisplayField || '',
    filterLogic: field.customConfig.filterLogic || '',
    showSelectRecords: field.customConfig.showSelectRecords,
    showCreateAndLink: field.customConfig.showCreateAndLink,
    selectRecordsFilters: field.customConfig.selectRecordsFilters || [],
    createAndLinkFilters: field.customConfig.createAndLinkFilters || [],
    selectRecordsFilterLogic: field.customConfig.selectRecordsFilterLogic || '',
    createAndLinkFilterLogic: field.customConfig.createAndLinkFilterLogic || '',
    aiSummary: field.customConfig.aiSummary === true,
    aiAutofill: field.customConfig.aiAutofill === true,
  } : null;

  // If no configuration exists, show configuration prompt
  if (!tableConfig || !tableConfig.displayColumns || tableConfig.displayColumns.length === 0) {
    return (
      <div className="w-full space-y-2">
        
        <div className="w-full p-4 border-2 border-dashed border-muted-foreground/30 rounded-lg text-center">
          <p className="text-muted-foreground mb-2">Cross Reference: {field.label}</p>
          <p className="text-sm text-muted-foreground">
            {isPreview ? 'Configure to create relationships between forms' : 'This field needs to be configured to display related data'}
          </p>
        </div>

        {error && <p className="text-sm text-red-500">{error}</p>}

        {!isPreview && (
          <FieldConfigurationDialog
            field={field}
            open={configOpen}
            onClose={() => setConfigOpen(false)}
            onSave={handleConfigSave}
          />
        )}
      </div>
    );
  }

  // Extract selected ref IDs from value
  const selectedRefIds = Array.isArray(value) 
    ? value.map((v: any) => v.submission_ref_id || v.id).filter(Boolean)
    : [];

  const embeddedChartConfig = (field.customConfig as any)?.embeddedChart;

  const compactLayout = isCompactCrossReference(field);

  // Show the optimized data table for both preview and actual form view
  return (
    <div className={cn('w-full min-w-0', compactLayout ? 'space-y-2' : 'space-y-3')}>
      {/* Embedded Chart for selected records - shown ABOVE the table */}
      {embeddedChartConfig?.enabled && tableConfig?.targetFormId && selectedRefIds.length > 0 && (
        <CrossReferenceEmbeddedChart
          config={embeddedChartConfig}
          targetFormId={tableConfig.targetFormId}
          selectedRefIds={selectedRefIds}
          targetFormFields={targetFormFields}
        />
      )}
      
      <OptimizedFormDataTable
        config={tableConfig}
        fieldType="cross-reference"
        value={value}
        onChange={handleSelectionChange}
        key={refreshTrigger}
        canCreateRecord={canCreateRecord}
        onCreateRecord={handleCreateRecord}
        createRecordLabel="Create & Link"
        createRecordDisabled={disabled}
        currentFormData={formData}
        isEditing={isEditing}
        disabled={disabled}
        onRequestEdit={onRequestEdit ? (action) => {
          setPendingAction(action);
          onRequestEdit();
        } : undefined}
        pendingAction={pendingAction}
        onPendingActionHandled={() => setPendingAction(null)}
      />
      
      {error && <p className="text-sm text-red-500">{error}</p>}

      {!isPreview && (
        <FieldConfigurationDialog
          field={field}
          open={configOpen}
          onClose={() => setConfigOpen(false)}
          onSave={handleConfigSave}
        />
      )}

      {targetForm && (
        <CreateRecordDialog
          open={createDialogOpen}
          onClose={() => setCreateDialogOpen(false)}
          targetForm={targetForm as any}
          onRecordCreated={handleRecordCreated}
        />
      )}
    </div>
  );
}
