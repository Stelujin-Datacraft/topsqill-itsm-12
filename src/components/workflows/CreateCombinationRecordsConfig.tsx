import React, { useState, useEffect, useCallback } from 'react';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FormSelector } from './FormSelector';
import { FormFieldSelector } from './FormFieldSelector';
import { FieldMappingConfig } from './FieldMappingConfig';
import { backend as supabase } from '@/services/api';
import { CreateCombinationRecordsConfig as ConfigType, TargetLinkFieldConfig, FieldMapping } from '@/types/workflowConfig';
import { Trash2, Plus, Link } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { resolveCrossRefLinkedForm } from '@/utils/crossRefConfig';

interface CreateCombinationRecordsConfigProps {
  config: Partial<ConfigType>;
  triggerFormId: string;
  triggerFormName?: string;
  projectId?: string;
  onConfigChange: (config: Partial<ConfigType>) => void;
}

export function CreateCombinationRecordsConfig({
  config,
  triggerFormId,
  triggerFormName,
  projectId,
  onConfigChange
}: CreateCombinationRecordsConfigProps) {
  const [linkedFormLoading, setLinkedFormLoading] = useState(false);
  const [secondLinkedFormLoading, setSecondLinkedFormLoading] = useState(false);
  const [targetFormCrossRefFields, setTargetFormCrossRefFields] = useState<Array<{ id: string; label: string; targetFormId?: string; targetFormName?: string }>>([]);

  const combinationMode = config.combinationMode || 'single';

  // Fetch linked form info for first source cross-ref field
  useEffect(() => {
    const sourceCrossRefFieldId = config.sourceCrossRefFieldId;
    const sourceLinkedFormId = config.sourceLinkedFormId;
    
    if (!sourceCrossRefFieldId || sourceLinkedFormId) return;
    
    setLinkedFormLoading(true);
    
    const fetchLinkedForm = async () => {
      try {
        const { data, error } = await supabase
          .from('form_fields')
          .select('custom_config, field_type')
          .eq('id', sourceCrossRefFieldId)
          .maybeSingle();
        
        if (error || !data) {
          setLinkedFormLoading(false);
          return;
        }
        
        let customConfig: unknown = data.custom_config;
        if (typeof customConfig === 'string') {
          try { customConfig = JSON.parse(customConfig); } catch { customConfig = null; }
        }
        const linked = resolveCrossRefLinkedForm(customConfig, data.field_type);
        if (linked.targetFormId) {
          onConfigChange({
            ...config,
            sourceLinkedFormId: linked.targetFormId,
            sourceLinkedFormName: linked.targetFormName || 'Unknown Form'
          });
        }
        setLinkedFormLoading(false);
      } catch {
        setLinkedFormLoading(false);
      }
    };
    
    fetchLinkedForm();
  }, [config.sourceCrossRefFieldId, config.sourceLinkedFormId]);

  // Fetch linked form info for second source cross-ref field
  useEffect(() => {
    if (combinationMode !== 'dual') return;
    
    const secondSourceCrossRefFieldId = config.secondSourceCrossRefFieldId;
    const secondSourceLinkedFormId = config.secondSourceLinkedFormId;
    
    if (!secondSourceCrossRefFieldId || secondSourceLinkedFormId) return;
    
    setSecondLinkedFormLoading(true);
    
    const fetchLinkedForm = async () => {
      try {
        const { data, error } = await supabase
          .from('form_fields')
          .select('custom_config, field_type')
          .eq('id', secondSourceCrossRefFieldId)
          .maybeSingle();
        
        if (error || !data) {
          setSecondLinkedFormLoading(false);
          return;
        }
        
        let customConfig: unknown = data.custom_config;
        if (typeof customConfig === 'string') {
          try { customConfig = JSON.parse(customConfig); } catch { customConfig = null; }
        }
        const linked = resolveCrossRefLinkedForm(customConfig, data.field_type);
        if (linked.targetFormId) {
          onConfigChange({
            ...config,
            secondSourceLinkedFormId: linked.targetFormId,
            secondSourceLinkedFormName: linked.targetFormName || 'Unknown Form'
          });
        }
        setSecondLinkedFormLoading(false);
      } catch {
        setSecondLinkedFormLoading(false);
      }
    };
    
    fetchLinkedForm();
  }, [combinationMode, config.secondSourceCrossRefFieldId, config.secondSourceLinkedFormId]);

  // Fetch cross-reference fields from target form for auto-linking
  useEffect(() => {
    if (!config.targetFormId) {
      setTargetFormCrossRefFields([]);
      return;
    }

    const fetchTargetFormFields = async () => {
      const { data, error } = await supabase
        .from('form_fields')
        .select('id, label, field_type, custom_config')
        .eq('form_id', config.targetFormId)
        .in('field_type', ['cross-reference', 'child-cross-reference']);

      if (!error && data) {
        const fields = data.map(f => {
          const linked = resolveCrossRefLinkedForm(f.custom_config, f.field_type);
          return {
            id: f.id,
            label: f.label,
            targetFormId: linked.targetFormId,
            targetFormName: linked.targetFormName,
          };
        });
        setTargetFormCrossRefFields(fields);
      }
    };

    fetchTargetFormFields();
  }, [config.targetFormId]);

  const handleModeChange = (mode: 'single' | 'dual') => {
    onConfigChange({
      ...config,
      combinationMode: mode,
      // Clear second source fields when switching to single
      ...(mode === 'single' ? {
        secondSourceCrossRefFieldId: undefined,
        secondSourceCrossRefFieldName: undefined,
        secondSourceLinkedFormId: undefined,
        secondSourceLinkedFormName: undefined,
        secondLinkedFormFieldMappings: undefined
      } : {})
    });
  };

  const handleAddTargetLinkField = () => {
    const newLinkField: TargetLinkFieldConfig = {
      targetFieldId: '',
      linkTo: 'first_source'
    };
    onConfigChange({
      ...config,
      targetLinkFields: [...(config.targetLinkFields || []), newLinkField]
    });
  };

  const handleRemoveTargetLinkField = (index: number) => {
    const newFields = [...(config.targetLinkFields || [])];
    newFields.splice(index, 1);
    onConfigChange({ ...config, targetLinkFields: newFields });
  };

  const handleTargetLinkFieldChange = (index: number, updates: Partial<TargetLinkFieldConfig>) => {
    const newFields = [...(config.targetLinkFields || [])];
    newFields[index] = { ...newFields[index], ...updates };
    onConfigChange({ ...config, targetLinkFields: newFields });
  };

  if (!triggerFormId) {
    return (
      <div className="text-sm text-amber-600 bg-amber-50 p-3 rounded border border-amber-200">
        Please configure the Start Node with a trigger form first, then <strong>save the workflow</strong>.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="text-xs text-fuchsia-700 bg-fuchsia-50 p-3 rounded border border-fuchsia-200 mb-4">
        <strong>Create Child Records from One or Two Cross-Reference Lookups</strong> reads the records selected in the current record and uses them to create new child records. The current record is the one that started this workflow.
      </div>

      {/* Mode Selection */}
      <div className="space-y-2">
        <Label className="flex items-center gap-2">
          <span className="bg-fuchsia-600 text-white text-xs px-2 py-0.5 rounded">1</span>
          How Many Cross-Reference Lookups Should Be Used? *
        </Label>
        <RadioGroup
          value={combinationMode}
          onValueChange={(v) => handleModeChange(v as 'single' | 'dual')}
          className="flex flex-col gap-2"
        >
          <div className="flex items-start space-x-2 rounded border p-2">
            <RadioGroupItem value="single" id="mode-single" className="mt-0.5" />
            <Label htmlFor="mode-single" className="font-normal text-sm cursor-pointer">
              <span className="block font-medium">One Cross-Reference Lookup</span>
              <span className="block mt-1 text-xs text-muted-foreground">Create one child record for each record in the Cross-Reference Lookup.</span>
            </Label>
          </div>
          <div className="flex items-start space-x-2 rounded border p-2">
            <RadioGroupItem value="dual" id="mode-dual" className="mt-0.5" />
            <Label htmlFor="mode-dual" className="font-normal text-sm cursor-pointer">
              <span className="block font-medium">Two Cross-Reference Lookups</span>
              <span className="block mt-1 text-xs text-muted-foreground">Create one child record for every pair, taking one record from each Cross-Reference Lookup.</span>
            </Label>
          </div>
        </RadioGroup>
        <div className="rounded bg-muted/50 p-2 text-xs text-muted-foreground space-y-1">
          <p className="font-medium text-foreground">Example</p>
          {combinationMode === 'single' ? (
            <>
              <p>Current record's Devices Cross-Reference Lookup: Laptop, Phone.</p>
              <p>Creates 2 child records: Laptop and Phone.</p>
            </>
          ) : (
            <>
              <p>Current record's Users Cross-Reference Lookup: User A, User B.</p>
              <p>The same record's Devices Cross-Reference Lookup: Laptop, Phone.</p>
              <p>Creates 4 child records: User A + Laptop, User A + Phone, User B + Laptop, and User B + Phone.</p>
            </>
          )}
        </div>
      </div>

      {/* First Source Cross-Reference Field */}
      <div className="space-y-2">
        <Label className="flex items-center gap-2">
          <span className="bg-fuchsia-600 text-white text-xs px-2 py-0.5 rounded">2</span>
          {combinationMode === 'dual' ? 'First Cross-Reference Lookup' : 'Cross-Reference Lookup'} *
        </Label>
        <p className="text-xs text-muted-foreground">
          Choose a Cross-Reference Lookup in {triggerFormName || 'the current form'}. This field contains the records selected in the current record.
        </p>
        <FormFieldSelector
          formId={triggerFormId}
          value={config.sourceCrossRefFieldId || ''}
          onValueChange={(fieldId, fieldName, fieldType, fieldOptions, customConfig) => {
            const linked = resolveCrossRefLinkedForm(customConfig, fieldType);
            onConfigChange({
              ...config,
              sourceCrossRefFieldId: fieldId,
              sourceCrossRefFieldName: fieldName,
              sourceLinkedFormId: linked.targetFormId,
              sourceLinkedFormName: linked.targetFormName
            });
          }}
          placeholder="Select a Cross-Reference Lookup"
          filterTypes={['cross-reference', 'child-cross-reference']}
          emptyMessage={`Add a Cross-Reference Lookup to ${triggerFormName || 'the current form'} in Form Builder to select the records used to create child records.`}
        />
        {linkedFormLoading && (
          <p className="text-xs text-blue-600">Loading linked form...</p>
        )}
        {config.sourceLinkedFormId && (
          <p className="text-xs text-green-600">
            ✓ Records come from: {config.sourceLinkedFormName || config.sourceLinkedFormId}
          </p>
        )}
      </div>

      {/* Second Source Cross-Reference Field (Dual Mode Only) */}
      {combinationMode === 'dual' && (
        <div className="space-y-2">
          <Label className="flex items-center gap-2">
            <span className="bg-fuchsia-600 text-white text-xs px-2 py-0.5 rounded">3</span>
            Second Cross-Reference Lookup *
          </Label>
          <p className="text-xs text-muted-foreground">
            Choose another Cross-Reference Lookup in {triggerFormName || 'the current form'}.
          </p>
          <FormFieldSelector
            formId={triggerFormId}
            value={config.secondSourceCrossRefFieldId || ''}
            onValueChange={(fieldId, fieldName, fieldType, fieldOptions, customConfig) => {
              const linked = resolveCrossRefLinkedForm(customConfig, fieldType);
              onConfigChange({
                ...config,
                secondSourceCrossRefFieldId: fieldId,
                secondSourceCrossRefFieldName: fieldName,
                secondSourceLinkedFormId: linked.targetFormId,
                secondSourceLinkedFormName: linked.targetFormName
              });
            }}
            placeholder="Select a second Cross-Reference Lookup"
            filterTypes={['cross-reference', 'child-cross-reference']}
            emptyMessage={`Add a Cross-Reference Lookup to ${triggerFormName || 'the current form'} in Form Builder to select the records used to create child records.`}
          />
          {secondLinkedFormLoading && (
            <p className="text-xs text-blue-600">Loading linked form...</p>
          )}
          {config.secondSourceLinkedFormId && (
            <p className="text-xs text-green-600">
              ✓ Records come from: {config.secondSourceLinkedFormName || config.secondSourceLinkedFormId}
            </p>
          )}
        </div>
      )}

      {/* Target Form */}
      <div className="space-y-2">
        <Label className="flex items-center gap-2">
          <span className="bg-fuchsia-600 text-white text-xs px-2 py-0.5 rounded">{combinationMode === 'dual' ? '4' : '3'}</span>
          Form for New Child Records *
        </Label>
        <p className="text-xs text-muted-foreground">
          Choose where to save the new child records
        </p>
        <FormSelector
          value={config.targetFormId || ''}
          onValueChange={(formId, formName) => {
            onConfigChange({
              ...config,
              targetFormId: formId,
              targetFormName: formName,
              targetLinkFields: [],
              fieldMappings: [],
              linkedFormFieldMappings: [],
              secondLinkedFormFieldMappings: []
            });
          }}
          placeholder="Select child form"
          projectId={projectId}
        />
      </div>

      {config.targetFormId && (
        <>
          {/* Auto-Link Configuration */}
          <div className="space-y-3 border-t pt-4">
            <Label className="flex items-center gap-2">
              <span className="bg-fuchsia-600 text-white text-xs px-2 py-0.5 rounded">{combinationMode === 'dual' ? '5' : '4'}</span>
              <Link className="h-4 w-4" />
              Link Each New Child Record to Its Source Records
            </Label>
            <p className="text-xs text-muted-foreground">
              Choose fields in the child form to store links to the records used to create each child.
            </p>

            {(config.targetLinkFields || []).map((linkField, index) => (
              <div key={index} className="flex gap-2 items-start p-2 bg-muted/30 rounded border">
                <div className="flex-1 space-y-2">
                  <Select
                    value={linkField.targetFieldId}
                    onValueChange={(fieldId) => {
                      const field = targetFormCrossRefFields.find(f => f.id === fieldId);
                      handleTargetLinkFieldChange(index, {
                        targetFieldId: fieldId,
                        targetFieldName: field?.label
                      });
                    }}
                  >
                    <SelectTrigger className="h-8">
                      <SelectValue placeholder="Select child form field" />
                    </SelectTrigger>
                    <SelectContent>
                      {targetFormCrossRefFields.map(field => (
                        <SelectItem key={field.id} value={field.id}>
                          {field.label} {field.targetFormName ? `→ ${field.targetFormName}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={linkField.linkTo}
                    onValueChange={(v) => handleTargetLinkFieldChange(index, { linkTo: v as 'first_source' | 'second_source' })}
                  >
                    <SelectTrigger className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="first_source">
                        Link to: {config.sourceLinkedFormName || 'First Cross-Reference Lookup'}
                      </SelectItem>
                      {combinationMode === 'dual' && (
                        <SelectItem value="second_source">
                          Link to: {config.secondSourceLinkedFormName || 'Second Cross-Reference Lookup'}
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive"
                  onClick={() => handleRemoveTargetLinkField(index)}
                >
                  <Trash2 className="h-4 w-4 text-module-compliance" />
                </Button>
              </div>
            ))}

            <Button
              variant="outline"
              size="sm"
              onClick={handleAddTargetLinkField}
              className="w-full"
            >
              <Plus className="h-4 w-4 mr-2 text-module-forms" />
              Add Link Field
            </Button>

            {targetFormCrossRefFields.length === 0 && (
              <p className="text-xs text-amber-600 bg-amber-50 p-2 rounded border border-amber-200">
                The child form has no Cross-Reference Lookups for linking to source records.
              </p>
            )}
          </div>

          {/* Field Mappings from Trigger Form */}
          {combinationMode === 'single' && (
            <div className="space-y-2 border-t pt-4">
              <Label className="flex items-center gap-2">
                <span className="bg-fuchsia-600 text-white text-xs px-2 py-0.5 rounded">5</span>
                Copy Data from Current Record (Optional)
              </Label>
              <p className="text-xs text-muted-foreground">
                Copy values from {triggerFormName || 'the current form'} to each new child record
              </p>
              <FieldMappingConfig
                triggerFormId={triggerFormId}
                targetFormId={config.targetFormId}
                fieldMappings={config.fieldMappings || []}
                onFieldMappingsChange={(mappings) => onConfigChange({ ...config, fieldMappings: mappings })}
                sourceLabel={`From ${triggerFormName || 'Trigger'}`}
                targetLabel={`To ${config.targetFormName || 'Target'}`}
              />
            </div>
          )}

          {/* Field Mappings from First Linked Form */}
          <div className="space-y-2 border-t pt-4">
            <Label className="flex items-center gap-2">
              <span className="bg-fuchsia-600 text-white text-xs px-2 py-0.5 rounded">{combinationMode === 'dual' ? '6' : '6'}</span>
              Copy Data from First Cross-Reference Lookup{config.sourceLinkedFormName ? ` (${config.sourceLinkedFormName})` : ''} (Optional)
            </Label>
            <p className="text-xs text-muted-foreground">
              Copy values from each record in the first Cross-Reference Lookup to its new child records
            </p>
            {config.sourceLinkedFormId ? (
              <FieldMappingConfig
                triggerFormId={config.sourceLinkedFormId}
                targetFormId={config.targetFormId}
                fieldMappings={config.linkedFormFieldMappings || []}
                onFieldMappingsChange={(mappings) => onConfigChange({ ...config, linkedFormFieldMappings: mappings })}
                sourceLabel={`From ${config.sourceLinkedFormName || 'First Linked'}`}
                targetLabel={`To ${config.targetFormName || 'Target'}`}
              />
            ) : (
              <p className="text-xs text-amber-600 bg-amber-50 p-2 rounded border border-amber-200">
                Select the first Cross-Reference Lookup to copy its data.
              </p>
            )}
          </div>

          {/* Field Mappings from Second Linked Form (Dual Mode) */}
          {combinationMode === 'dual' && (
            <div className="space-y-2 border-t pt-4">
              <Label className="flex items-center gap-2">
                <span className="bg-fuchsia-600 text-white text-xs px-2 py-0.5 rounded">7</span>
                Copy Data from Second Cross-Reference Lookup{config.secondSourceLinkedFormName ? ` (${config.secondSourceLinkedFormName})` : ''} (Optional)
              </Label>
              <p className="text-xs text-muted-foreground">
                Copy values from each record in the second Cross-Reference Lookup to its new child records
              </p>
              {config.secondSourceLinkedFormId ? (
                <FieldMappingConfig
                  triggerFormId={config.secondSourceLinkedFormId}
                  targetFormId={config.targetFormId}
                  fieldMappings={config.secondLinkedFormFieldMappings || []}
                  onFieldMappingsChange={(mappings) => onConfigChange({ ...config, secondLinkedFormFieldMappings: mappings })}
                  sourceLabel={`From ${config.secondSourceLinkedFormName || 'Second Linked'}`}
                  targetLabel={`To ${config.targetFormName || 'Target'}`}
                />
              ) : (
                <p className="text-xs text-amber-600 bg-amber-50 p-2 rounded border border-amber-200">
                  Select the second Cross-Reference Lookup to copy its data.
                </p>
              )}
            </div>
          )}

          {/* Advanced Options */}
          <details className="border-t pt-4">
            <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
              Advanced Options
            </summary>
            <div className="space-y-4 mt-4">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="preventDuplicates"
                  checked={config.preventDuplicates ?? true}
                  onCheckedChange={(checked) => onConfigChange({ ...config, preventDuplicates: !!checked })}
                />
                <Label htmlFor="preventDuplicates" className="text-sm font-normal">
                  Skip child records that already exist
                </Label>
              </div>

              <div>
                <Label>Link New Child Records to Current Record (Optional)</Label>
                <p className="text-xs text-muted-foreground mb-2">
                  Choose a Cross-Reference Lookup in {triggerFormName || 'the current form'} to store links to the new child records
                </p>
                <FormFieldSelector
                  formId={triggerFormId}
                  value={config.updateTriggerCrossRefFieldId || ''}
                  onValueChange={(fieldId, fieldName) => {
                    onConfigChange({
                      ...config,
                      updateTriggerCrossRefFieldId: fieldId,
                      updateTriggerCrossRefFieldName: fieldName
                    });
                  }}
                  placeholder="Select Cross-Reference Lookup (optional)"
                  filterTypes={['cross-reference', 'child-cross-reference']}
                />
              </div>

              {/* Per-User Expansion */}
              <div className="border-t pt-4 space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="perUserExpansion"
                    checked={config.perUserExpansion?.enabled ?? false}
                    onCheckedChange={(checked) => onConfigChange({
                      ...config,
                      perUserExpansion: {
                        ...(config.perUserExpansion || { source: 'first_source', assignTo: 'both' }),
                        enabled: !!checked,
                      } as any
                    })}
                  />
                  <Label htmlFor="perUserExpansion" className="text-sm font-normal">
                    Create one child record per user in a source record's access group
                  </Label>
                </div>

                {config.perUserExpansion?.enabled && (
                  <div className="space-y-3 pl-6 border-l-2 border-fuchsia-200">
                    <p className="text-xs text-muted-foreground">
                      For each source record, read its access-control group (or group-picker field),
                      resolve members, and create one child record per user.
                      Source records without a group will be skipped.
                    </p>

                    <div>
                      <Label className="text-xs">Cross-Reference Lookup to Read User Groups From *</Label>
                      <Select
                        value={config.perUserExpansion?.source || 'first_source'}
                        onValueChange={(v) => onConfigChange({
                          ...config,
                          perUserExpansion: { ...(config.perUserExpansion as any), source: v as any }
                        })}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="first_source">
                            First Cross-Reference Lookup ({config.sourceLinkedFormName || 'first linked form'})
                          </SelectItem>
                          {combinationMode === 'dual' && (
                            <SelectItem value="second_source">
                              Second Cross-Reference Lookup ({config.secondSourceLinkedFormName || 'second linked form'})
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs">
                        Source field holding the group (Optional)
                      </Label>
                      <p className="text-[11px] text-muted-foreground mb-1">
                        Leave blank to auto-detect the first submission-access (or group-picker) field
                      </p>
                      {(() => {
                        const sourceFormId = config.perUserExpansion?.source === 'second_source'
                          ? config.secondSourceLinkedFormId
                          : config.sourceLinkedFormId;
                        return sourceFormId ? (
                          <FormFieldSelector
                            formId={sourceFormId}
                            value={config.perUserExpansion?.sourceAccessFieldId || ''}
                            onValueChange={(fieldId, fieldName) => onConfigChange({
                              ...config,
                              perUserExpansion: {
                                ...(config.perUserExpansion as any),
                                sourceAccessFieldId: fieldId,
                                sourceAccessFieldName: fieldName,
                              }
                            })}
                            placeholder="Auto-detect"
                            filterTypes={['submission-access', 'group-picker']}
                          />
                        ) : (
                          <p className="text-xs text-amber-600">Select the Cross-Reference Lookup first.</p>
                        );
                      })()}
                    </div>

                    <div>
                      <Label className="text-xs">Assign user to *</Label>
                      <Select
                        value={config.perUserExpansion?.assignTo || 'both'}
                        onValueChange={(v) => onConfigChange({
                          ...config,
                          perUserExpansion: { ...(config.perUserExpansion as any), assignTo: v as any }
                        })}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="submitted_by">Submitted By only</SelectItem>
                          <SelectItem value="field">A user-picker field in the child form</SelectItem>
                          <SelectItem value="both">Both (Submitted By + field)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {(config.perUserExpansion?.assignTo === 'field' || config.perUserExpansion?.assignTo === 'both') && (
                      <div>
                        <Label className="text-xs">Child Form User Field *</Label>
                        {config.targetFormId ? (
                          <FormFieldSelector
                            formId={config.targetFormId}
                            value={config.perUserExpansion?.userFieldId || ''}
                            onValueChange={(fieldId, fieldName) => onConfigChange({
                              ...config,
                              perUserExpansion: {
                                ...(config.perUserExpansion as any),
                                userFieldId: fieldId,
                                userFieldName: fieldName,
                              }
                            })}
                            placeholder="Select user field on target form"
                            filterTypes={['user-picker', 'assignee', 'submission-access']}
                          />
                        ) : (
                          <p className="text-xs text-amber-600">Select the child form first.</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </details>

          {/* Summary */}
          <div className="text-xs text-fuchsia-700 bg-fuchsia-50 p-3 rounded border border-fuchsia-200">
            <strong>Summary:</strong>{' '}
            {combinationMode === 'dual' ? (
              <>
                For each pair from "{config.sourceCrossRefFieldName}" ({config.sourceLinkedFormName}) 
                and "{config.secondSourceCrossRefFieldName}" ({config.secondSourceLinkedFormName}), 
                create a child record in "{config.targetFormName}".
              </>
            ) : (
              <>
                For each record in "{config.sourceCrossRefFieldName}" ({config.sourceLinkedFormName}), 
                create a child record in "{config.targetFormName}".
              </>
            )}
            {(config.targetLinkFields?.length || 0) > 0 && ` Auto-link ${config.targetLinkFields?.length} field(s).`}
            {(config.linkedFormFieldMappings?.length || 0) > 0 && ` Map ${config.linkedFormFieldMappings?.length} field(s) from first Cross-Reference Lookup.`}
            {(config.secondLinkedFormFieldMappings?.length || 0) > 0 && ` Map ${config.secondLinkedFormFieldMappings?.length} field(s) from second Cross-Reference Lookup.`}
            {(config.preventDuplicates ?? true) && ' Skip duplicates.'}
          </div>
        </>
      )}
    </div>
  );
}
