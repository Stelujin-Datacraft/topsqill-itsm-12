
import React, { useState, useEffect } from 'react';
import { FormField } from '@/types/form';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { X, Plus } from 'lucide-react';
import { useForm } from '@/contexts/FormContext';
import { useFormsData } from '@/hooks/useFormsData';
import { toast } from '@/hooks/use-toast';
import { FormConditionOperator, FormConditionValue } from '@/components/rules/FormConditionEditor';
import { isConditionField, isTypedCondition, typedConditionPatch } from '@/lib/form-conditions';

// Field types that accept user input and can meaningfully appear in cross-reference config lists.
const INPUT_FIELD_TYPES = new Set([
  'text', 'textarea', 'number', 'date', 'time', 'datetime',
  'select', 'multi-select', 'radio', 'checkbox', 'toggle-switch',
  'slider', 'rating', 'file', 'image', 'color', 'country', 'phone',
  'address', 'currency', 'email', 'url', 'password', 'ip-address',
  'barcode', 'user-picker', 'group-picker', 'signature', 'tags',
  'dynamic-dropdown', 'calculated', 'lookup', 'geo-location'
]);



interface FieldConfigurationDialogProps {
  field: FormField;
  open: boolean;
  onClose: () => void;
  onSave: (config: any) => void;
}

export function FieldConfigurationDialog({ field, open, onClose, onSave }: FieldConfigurationDialogProps) {
  const { forms } = useForm();
  const { addField, updateForm } = useFormsData();
  const [config, setConfig] = useState<any>({});

  useEffect(() => {
    if (field && open) {
      setConfig(field.customConfig || {});
    }
  }, [field, open]);

  const handleSave = async () => {
    try {
      // If this is a cross-reference field and we're setting a target form
      if (field.type === 'cross-reference' && config.targetFormId && config.targetFormId !== field.customConfig?.targetFormId) {
        const targetForm = forms.find(f => f.id === config.targetFormId);
        const currentForm = forms.find(f => f.fields.some(fld => fld.id === field.id));
        
        if (targetForm && currentForm) {
          // Check if reverse cross-reference already exists
          const existingReverseField = targetForm.fields.find(f => 
            f.type === 'cross-reference' && 
            f.customConfig?.targetFormId === currentForm.id
          );

          if (!existingReverseField) {
            console.log('Creating reverse cross-reference field in target form:', targetForm.name);
            
            // Create reverse cross-reference field in target form
            const reverseFieldData = {
              type: 'cross-reference' as const,
              label: `${currentForm.name} (Parent)`,
              required: false,
              defaultValue: '',
              permissions: { read: ['*'], write: ['*'] },
              triggers: [],
              placeholder: '',
              isVisible: true,
              isEnabled: true,
              currentValue: '',
              tooltip: `Cross-reference to ${currentForm.name}`,
              errorMessage: '',
              pageId: 'default',
              isFullWidth: true,
              fieldCategory: 'advanced',
              customConfig: {
                targetFormId: currentForm.id,
                targetFormName: currentForm.name,
                isParentReference: true,
                parentFormId: currentForm.id,
                displayColumns: [],
                filters: [],
                enableSorting: true,
                enableSearch: true,
                pageSize: 10
              }
            };

            try {
              const newReverseField = await addField(targetForm.id, reverseFieldData);
              
              if (newReverseField) {
                console.log('Successfully created reverse field:', newReverseField.id);
                
                // Update target form's pages to include the new field
                const updatedPages = targetForm.pages && targetForm.pages.length > 0 
                  ? targetForm.pages.map(page => 
                      page.id === 'default' 
                        ? { ...page, fields: [...page.fields, newReverseField.id] }
                        : page
                    )
                  : [{ id: 'default', name: 'Page 1', order: 0, fields: [newReverseField.id] }];
                
                await updateForm(targetForm.id, { pages: updatedPages });
                
                toast({
                  title: "Cross-reference created",
                  description: `Added reverse cross-reference field to ${targetForm.name}`,
                });
              }
            } catch (error) {
              console.error('Error creating reverse cross-reference field:', error);
              toast({
                title: "Warning",
                description: "Cross-reference configured but couldn't create reverse link",
                variant: "destructive",
              });
            }
          } else {
            console.log('Reverse cross-reference already exists');
          }
        }
      }

      onSave(config);
      onClose();
    } catch (error) {
      console.error('Error saving cross-reference configuration:', error);
      toast({
        title: "Error",
        description: "Failed to save cross-reference configuration",
        variant: "destructive",
      });
    }
  };

  const handleAddFilter = () => {
    const newFilter = {
      id: Date.now().toString(),
      field: '',
      operator: '==',
      value: ''
    };
    setConfig({
      ...config,
      filters: [...(config.filters || []), newFilter]
    });
  };

  const handleRemoveFilter = (filterId: string) => {
    setConfig({
      ...config,
      filters: (config.filters || []).filter((f: any) => f.id !== filterId)
    });
  };

  const handleFilterChange = (filterId: string, key: string, value: any) => {
    setConfig({
      ...config,
      filters: (config.filters || []).map((f: any) => 
        f.id === filterId ? { ...f, [key]: value } : f
      )
    });
  };

  const targetForm = forms.find(f => f.id === config.targetFormId);
  const availableForms = forms.filter(f => f.fields.some(fld => fld.id === field.id) ? false : true);
  const targetFormFields = (targetForm?.fields || []).filter(f => INPUT_FIELD_TYPES.has(f.type));
  const filterTargetFields = (targetForm?.fields || []).filter(f => isConditionField(f));
  const parentFormFields = forms.find(f => f.fields.some(fld => fld.id === field?.id))?.fields || [];


  if (!field || field.type !== 'cross-reference') {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Configure Cross Reference Field</DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Target Form Selection */}
          <div className="space-y-2">
            <Label>Target Form</Label>
            <Select
              value={config.targetFormId || ''}
              onValueChange={(value) => {
                const selectedForm = forms.find(f => f.id === value);
                setConfig({
                  ...config,
                  targetFormId: value,
                  targetFormName: selectedForm?.name || '',
                  displayColumns: [],
                  filters: []
                });
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a form to reference" />
              </SelectTrigger>
              <SelectContent>
                {availableForms.map((form) => (
                  <SelectItem key={form.id} value={form.id}>
                    {form.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {targetForm && (
            <>
              {/* Display Columns - what shows in the form's cross-reference selection table */}
              <div className="space-y-2 p-4 border rounded-lg bg-muted/30">
                <Label className="text-base font-semibold">🔍 Display Columns (Form Selection Table)</Label>
                <p className="text-sm text-muted-foreground mb-2">
                  Choose which columns to show in the cross-reference selection popup when filling the form. These help users identify the right record to link.
                </p>
                <div className="grid grid-cols-2 gap-2 mt-2 p-3 bg-background rounded border">
                  {targetFormFields.map((field) => (
                    <div key={field.id} className="flex items-center space-x-2">
                      <Checkbox
                        checked={(config.displayColumns || []).includes(field.id)}
                        onCheckedChange={(checked) => {
                          const currentColumns = config.displayColumns || [];
                          setConfig({
                            ...config,
                            displayColumns: checked
                              ? [...currentColumns, field.id]
                              : currentColumns.filter((col: string) => col !== field.id)
                          });
                        }}
                      />
                      <span className="text-sm">{field.label}</span>
                    </div>
                  ))}
                </div>
                {config.displayColumns && config.displayColumns.length > 0 && (
                  <p className="text-xs text-blue-600 dark:text-blue-400 flex items-center gap-1">
                    ✓ Showing in selection: {config.displayColumns.map((fId: string) => targetFormFields.find(f => f.id === fId)?.label).filter(Boolean).join(', ')}
                  </p>
                )}
              </div>

              {/* Table Display Fields - what gets saved and shown in reports/dynamic tables */}
              <div className="space-y-2 p-4 border-2 border-primary/20 rounded-lg bg-primary/5">
                <Label className="text-base font-semibold">📊 Table Display Fields (Reports & Dynamic Table)</Label>
                <p className="text-sm text-muted-foreground mb-2">
                  Select which fields from the linked form to save with the cross-reference. These fields will appear as extra data in reports, dynamic tables, and CSV exports.
                </p>
                <div className="grid grid-cols-2 gap-2 mt-2 p-3 bg-background rounded border">
                  {targetFormFields.map((field) => (
                    <div key={field.id} className="flex items-center space-x-2">
                      <Checkbox
                        checked={(config.tableDisplayFields || []).includes(field.id)}
                        onCheckedChange={(checked) => {
                          const currentFields = config.tableDisplayFields || [];
                          setConfig({
                            ...config,
                            tableDisplayFields: checked
                              ? [...currentFields, field.id]
                              : currentFields.filter((fieldId: string) => fieldId !== field.id)
                          });
                        }}
                      />
                      <span className="text-sm">{field.label}</span>
                    </div>
                  ))}
                </div>
                {config.tableDisplayFields && config.tableDisplayFields.length > 0 && (
                  <p className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
                    ✓ Will save: {config.tableDisplayFields.map((fId: string) => targetFormFields.find(f => f.id === fId)?.label).filter(Boolean).join(', ')}
                  </p>
                )}
              </div>

              {/* Filters */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Filters</Label>
                  <Button type="button" variant="outline" size="sm" onClick={handleAddFilter}>
                    <Plus className="h-4 w-4 mr-2 text-module-forms" />
                    Add Filter
                  </Button>
                </div>
                
                {(config.filters || []).map((filter: any) => {
                  const selectedField = filterTargetFields.find(f => f.id === filter.field);
                  const patchFilter = (patch: Record<string, any>) => setConfig((prev: any) => ({
                    ...prev,
                    filters: (prev.filters || []).map((f: any) => f.id === filter.id ? { ...f, ...patch } : f),
                  }));
                  return (
                  <div key={filter.id} className="flex flex-wrap items-start gap-2 p-3 border rounded">
                    <Select
                      value={filter.field}
                      onValueChange={(value) => patchFilter({
                        field: value,
                        ...typedConditionPatch(filterTargetFields.find(f => f.id === value)?.type),
                      })}
                    >
                      <SelectTrigger className="w-40">
                        <SelectValue placeholder="Field" />
                      </SelectTrigger>
                      <SelectContent>
                        {filterTargetFields.map((field) => (
                          <SelectItem key={field.id} value={field.id}>
                            {field.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <FormConditionOperator
                      condition={filter}
                      field={selectedField}
                      onChange={patchFilter}
                      legacyOperators={[
                        { value: '==', label: '=' },
                        { value: '!=', label: '!=' },
                        { value: 'contains', label: 'Contains' },
                        { value: 'startsWith', label: 'Starts With' },
                        { value: 'endsWith', label: 'Ends With' },
                      ]}
                    />

                    {isTypedCondition(filter) ? (
                      <FormConditionValue
                        key={`${filter.field}:${filter.operator}`}
                        condition={filter}
                        field={selectedField}
                        sourceFields={parentFormFields}
                        sourceLabel="Field in current form"
                        excludeSelf={false}
                        allowCurrentRecord
                        onChange={patchFilter}
                        className="flex-1 min-w-[160px]"
                      />
                    ) : (
                      <Input
                        placeholder="Value"
                        value={filter.value}
                        onChange={(e) => handleFilterChange(filter.id, 'value', e.target.value)}
                        className="flex-1"
                      />
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleRemoveFilter(filter.id)}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                  );
                })}
              </div>

              {/* Additional Options */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Page Size</Label>
                  <Input
                    type="number"
                    value={config.pageSize || 10}
                    onChange={(e) => setConfig({ ...config, pageSize: parseInt(e.target.value) || 10 })}
                    min="1"
                    max="100"
                  />
                </div>

                <div className="space-y-2">
                  <Label>Join Field (Optional)</Label>
                  <Select
                    value={config.joinField || '__none__'}
                    onValueChange={(value) => setConfig({ ...config, joinField: value === '__none__' ? '' : value })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select join field" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">No join field</SelectItem>
                      {targetFormFields.map((field) => (
                        <SelectItem key={field.id} value={field.id}>
                          {field.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-center space-x-4">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    checked={config.enableSorting !== false}
                    onCheckedChange={(checked) => setConfig({ ...config, enableSorting: checked })}
                  />
                  <Label>Enable Sorting</Label>
                </div>

                <div className="flex items-center space-x-2">
                  <Checkbox
                    checked={config.enableSearch !== false}
                    onCheckedChange={(checked) => setConfig({ ...config, enableSearch: checked })}
                  />
                  <Label>Enable Search</Label>
                </div>
              </div>

              {/* Relationship Map Display Fields */}
              <div className="space-y-2 p-4 border border-purple-200 rounded-lg bg-purple-50 dark:bg-purple-950/20 dark:border-purple-800">
                <Label className="text-base font-semibold">🗺️ Relationship Map Display Fields</Label>
                <p className="text-sm text-muted-foreground mb-2">
                  Select fields to display on each node in the Relationship Map page. These values will appear alongside the record ID in the visual map.
                </p>
                <div className="grid grid-cols-2 gap-2 mt-2 p-3 bg-background rounded border">
                  {targetFormFields.map((field) => (
                    <div key={field.id} className="flex items-center space-x-2">
                      <Checkbox
                        checked={(config.mapDisplayFields || []).includes(field.id)}
                        onCheckedChange={(checked) => {
                          const current = config.mapDisplayFields || [];
                          setConfig({
                            ...config,
                            mapDisplayFields: checked
                              ? [...current, field.id]
                              : current.filter((id: string) => id !== field.id)
                          });
                        }}
                      />
                      <span className="text-sm">{field.label}</span>
                    </div>
                  ))}
                </div>
                {config.mapDisplayFields && config.mapDisplayFields.length > 0 && (
                  <p className="text-xs text-purple-600 dark:text-purple-400 flex items-center gap-1">
                    ✓ Map display: {config.mapDisplayFields.map((fId: string) => targetFormFields.find(f => f.id === fId)?.label).filter(Boolean).join(', ')}
                  </p>
                )}
              </div>
            </>
          )}

          {/* Parent Reference Indicator */}
          {config.isParentReference && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded">
              <Badge variant="secondary" className="mb-2">Parent Reference</Badge>
              <p className="text-sm text-blue-700">
                This field was automatically created as a reverse cross-reference to maintain the relationship between forms.
              </p>
            </div>
          )}

          <div className="flex justify-end space-x-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={handleSave}>
              Save Configuration
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
