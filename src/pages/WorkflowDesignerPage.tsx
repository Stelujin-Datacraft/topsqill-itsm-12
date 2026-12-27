import { getLinkRecordFilter } from '@/lib/action-record-filters';

import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import DashboardLayout from '@/components/DashboardLayout';
import { DesktopOnlyNotice } from '@/components/DesktopOnlyNotice';
import { WorkflowDesigner } from '@/components/workflows/WorkflowDesigner';
import { WorkflowInstances } from '@/components/workflows/WorkflowInstances';
import { WorkflowSettingsPanel } from '@/components/workflows/WorkflowSettingsPanel';

import { useWorkflowData } from '@/hooks/useWorkflowData';
import { useAuth } from '@/contexts/AuthContext';
import { TriggerService } from '@/services/triggerService';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Save, Activity, Play, Loader2, Sparkles, Settings } from 'lucide-react';
import { PageBackButton } from '@/components/PageBackButton';
import { WorkflowNode, WorkflowConnection } from '@/types/workflow';
import { useToast } from '@/hooks/use-toast';
import { AIWorkflowSuggester } from '@/components/ai/AIWorkflowSuggester';
import { backend as supabase } from '@/services/api';
import { normalizeRelativeDateCondition } from '@/utils/conditionOperators';
import { normalizeAiWorkflowNodeConfig } from '@/lib/normalizeAiWorkflowNodes';
import { mergeAiSuggestionIntoWorkflow } from '@/lib/ai/workflowBuilder/extendWorkflowGraph';

const WorkflowDesignerPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { loadWorkflowNodes, saveWorkflowNodes, workflows } = useWorkflowData();
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  
  // Simple local state for workflow data
  const [workflowData, setWorkflowData] = useState<{
    nodes: WorkflowNode[];
    connections: WorkflowConnection[];
  }>({
    nodes: [],
    connections: []
  });
  
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [activeTab, setActiveTab] = useState('designer');
  const [availableForms, setAvailableForms] = useState<Array<{ id: string; name: string; fields?: Array<{ id: string; label: string; type: string; options?: Array<{ id: string; value: string; label: string }>; custom_config?: Record<string, unknown> | null; crossRefConfig?: { targetFormId: string; targetFormName: string; targetFormFields?: Array<{ id: string; label: string; type: string; options?: Array<{ id: string; value: string; label: string }> }> } }> }>>([]);
  
  // Enrollment settings state
  const [enrollmentMode, setEnrollmentMode] = useState<'allow_always' | 'once_per_record' | 'cooldown'>('allow_always');
  const [enrollmentCooldownHours, setEnrollmentCooldownHours] = useState(24);
  const [notifyOnFailure, setNotifyOnFailure] = useState(true);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // Get current workflow info
  const currentWorkflow = workflows.find(w => w.id === id);

  // Check if workflow has manual trigger
  const isManualTrigger = workflowData.nodes.some(
    node => node.type === 'start' && node.data?.config?.triggerType === 'manual'
  );

  // Run workflow manually
  const handleRunWorkflow = async () => {
    if (!id || !user?.id) return;
    
    setRunning(true);
    try {
      const executionId = await TriggerService.handleManualTrigger(id, {
        triggeredAt: new Date().toISOString(),
        triggeredFrom: 'workflow_designer'
      }, user.id);
      
      toast({
        title: "Workflow Started",
        description: `Workflow execution started. ID: ${executionId?.slice(0, 8)}...`,
      });
      
      // Switch to execution history tab
      setActiveTab('instances');
    } catch (error) {
      console.error('Error running workflow:', error);
      toast({
        title: "Failed to run workflow",
        description: "Could not start workflow execution. Please try again.",
        variant: "destructive",
      });
    } finally {
      setRunning(false);
    }
  };

  // Load workflow data and settings only once on mount - loadWorkflowNodes is now memoized
  useEffect(() => {
    let isMounted = true;
    
    const loadWorkflowDataOnce = async () => {
      if (!id) {
        setLoading(false);
        return;
      }

      try {
        console.log('Loading workflow data for ID:', id);
        
        // Load workflow data and settings in parallel
        const [workflowNodesData, settingsResult] = await Promise.all([
          loadWorkflowNodes(id),
          supabase
            .from('workflows')
            .select('enrollment_mode, enrollment_cooldown_hours, notify_on_failure')
            .eq('id', id)
            .single()
        ]);
        
        if (!isMounted) return;

        console.log('Loaded workflow data:', { nodes: workflowNodesData.nodes.length, connections: workflowNodesData.connections.length });
        
        setWorkflowData(workflowNodesData);
        
        if (settingsResult.data) {
          const mode = settingsResult.data.enrollment_mode as 'allow_always' | 'once_per_record' | 'cooldown' | null;
          setEnrollmentMode(mode || 'allow_always');
          setEnrollmentCooldownHours(settingsResult.data.enrollment_cooldown_hours || 24);
          setNotifyOnFailure(settingsResult.data.notify_on_failure ?? true);
          setSettingsLoaded(true);
        }
      } catch (error) {
        console.error('Error loading workflow data:', error);
        if (isMounted) {
          toast({
            title: "Error loading workflow",
            description: "Failed to load workflow data. Please try again.",
            variant: "destructive",
          });
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadWorkflowDataOnce();
    
    return () => {
      isMounted = false;
    };
  }, [id, loadWorkflowNodes, toast]);

  // Save enrollment settings when they change
  const handleEnrollmentModeChange = async (mode: 'allow_always' | 'once_per_record' | 'cooldown') => {
    if (!id) return;
    
    setEnrollmentMode(mode);
    
    const { error } = await supabase
      .from('workflows')
      .update({ enrollment_mode: mode })
      .eq('id', id);
    
    if (error) {
      console.error('Error saving enrollment mode:', error);
      toast({
        title: "Failed to save setting",
        description: "Could not update enrollment mode.",
        variant: "destructive",
      });
    } else {
      toast({
        title: "Setting saved",
        description: `Enrollment mode set to "${mode.replace(/_/g, ' ')}"`,
      });
    }
  };

  const handleCooldownHoursChange = async (hours: number) => {
    if (!id) return;
    
    setEnrollmentCooldownHours(hours);
    
    const { error } = await supabase
      .from('workflows')
      .update({ enrollment_cooldown_hours: hours })
      .eq('id', id);
    
    if (error) {
      console.error('Error saving cooldown hours:', error);
    }
  };

  const handleNotifyOnFailureChange = async (value: boolean) => {
    if (!id) return;
    setNotifyOnFailure(value);
    const { error } = await supabase
      .from('workflows')
      .update({ notify_on_failure: value })
      .eq('id', id);
    if (error) {
      console.error('Error saving notify_on_failure:', error);
      toast({
        title: 'Failed to save setting',
        description: 'Could not update failure notification preference.',
        variant: 'destructive',
      });
    } else {
      toast({
        title: 'Setting saved',
        description: `Failure notifications ${value ? 'enabled' : 'disabled'}.`,
      });
    }
  };

  // Save workflow to database and update local state
  const handleSave = async (nodes: WorkflowNode[], connections: WorkflowConnection[]) => {
    if (!id) return;
    
    setSaving(true);
    console.log('Saving workflow to database...');
    
    try {
      const success = await saveWorkflowNodes(id, nodes, connections);
      
      if (success) {
        toast({
          title: "Workflow saved",
          description: "Your workflow has been saved successfully.",
        });
        
        // Update local state to reflect saved state
        setWorkflowData({ nodes: [...nodes], connections: [...connections] });
      } else {
        toast({
          title: "Save failed",
          description: "Failed to save workflow. Check the browser console for details, then try again.",
          variant: "destructive",
        });
      }
    } catch (error: any) {
      console.error('Error saving workflow:', error);
      toast({
        title: "Save failed",
        description: error?.message || "Failed to save workflow. Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleBackToList = () => {
    navigate('/workflows');
  };

  // Fetch available forms with fields for AI context
  const refreshAvailableForms = useCallback(async () => {
      try {
        const { data: forms, error } = await supabase
          .from('forms')
          .select('id, name')
          .in('status', ['active', 'published', 'draft'])
          .order('name');
        
        if (error || !forms) return;

        const formsWithFields = await Promise.all(
          forms.map(async (form) => {
            const { data: fields } = await supabase
              .from('form_fields')
              .select('id, label, field_type, options, custom_config')
              .eq('form_id', form.id)
              .order('field_order');
            
            // For cross-reference fields, fetch linked form info
            const enrichedFields = await Promise.all(
              (fields || []).map(async (f) => {
                let parsedOptions: Array<{ id: string; value: string; label: string }> | undefined;
                try {
                  const rawOpts = typeof f.options === 'string' ? JSON.parse(f.options) : f.options;
                  if (Array.isArray(rawOpts)) {
                    parsedOptions = rawOpts.map((o: any, idx: number) => {
                      if (typeof o === 'string' || typeof o === 'number' || typeof o === 'boolean') {
                        const raw = String(o);
                        return { id: `opt-${idx}`, value: raw, label: raw };
                      }
                      return {
                        id: String(o.id || o.value || `opt-${idx}`),
                        value: String(o.value ?? o.label ?? ''),
                        label: String(o.label ?? o.value ?? ''),
                      };
                    }).filter((o) => o.value || o.label);
                  }
                } catch {
                  parsedOptions = undefined;
                }
                const base = {
                  id: f.id,
                  label: f.label,
                  type: f.field_type,
                  options: parsedOptions,
                  custom_config: (() => {
                    if (!f.custom_config) return null;
                    try {
                      return typeof f.custom_config === 'string'
                        ? JSON.parse(f.custom_config)
                        : f.custom_config;
                    } catch {
                      return null;
                    }
                  })(),
                  crossRefConfig: undefined as any
                };

                if ((f.field_type === 'cross-reference' || f.field_type === 'child-cross-reference') && base.custom_config) {
                  const config = base.custom_config as any;
                  const targetFormId = config?.targetFormId
                    || config?.target_form_id
                    || config?.crossRefConfig?.targetFormId
                    || config?.cross_ref_config?.targetFormId;
                  if (targetFormId) {
                    // Fetch linked form name and fields
                    const [formRes, fieldsRes] = await Promise.all([
                      supabase.from('forms').select('id, name').eq('id', targetFormId).single(),
                      supabase.from('form_fields').select('id, label, field_type, options').eq('form_id', targetFormId).order('field_order')
                    ]);
                    
                    base.crossRefConfig = {
                      targetFormId,
                      targetFormName: formRes.data?.name || config?.targetFormName || 'Unknown Form',
                      targetFormFields: (fieldsRes.data || []).map(tf => {
                        let tfOpts: Array<{ id: string; value: string; label: string }> | undefined;
                        try {
                          const raw = typeof tf.options === 'string' ? JSON.parse(tf.options) : tf.options;
                          if (Array.isArray(raw)) {
                            tfOpts = raw.map((o: any, idx: number) => {
                              if (typeof o === 'string' || typeof o === 'number' || typeof o === 'boolean') {
                                const s = String(o);
                                return { id: `opt-${idx}`, value: s, label: s };
                              }
                              return {
                                id: String(o.id || o.value || `opt-${idx}`),
                                value: String(o.value ?? o.label ?? ''),
                                label: String(o.label ?? o.value ?? ''),
                              };
                            }).filter((o) => o.value || o.label);
                          }
                        } catch { tfOpts = undefined; }
                        return {
                          id: tf.id,
                          label: tf.label,
                          type: tf.field_type,
                          options: tfOpts,
                        };
                      })
                    };
                    // Keep targetFormId on custom_config for getCrossRefTargetForm
                    if (!config.targetFormId) {
                      base.custom_config = {
                        ...config,
                        targetFormId,
                        targetFormName: base.crossRefConfig.targetFormName,
                      };
                    }
                  }
                }

                return base;
              })
            );

            return {
              id: form.id,
              name: form.name,
              fields: enrichedFields
            };
          })
        );

        setAvailableForms(formsWithFields);
      } catch (err) {
        console.error('Error fetching forms for AI:', err);
      }
  }, []);

  useEffect(() => {
    void refreshAvailableForms();
  }, [refreshAvailableForms]);


  if (loading) {
    return (
      <DashboardLayout title="Workflow Designer">
        <div className="flex items-center justify-center h-full">
          <div>Loading workflow...</div>
        </div>
      </DashboardLayout>
    );
  }

  // Valid node types in our system
  const VALID_NODE_TYPES = ['start', 'action', 'condition', 'wait', 'end'];

  // Map AI-generated node types to valid types
  const mapNodeType = (aiType: string): string => {
    const typeMap: Record<string, string> = {
      'form-assignment': 'action',
      'notification': 'action',
      'approval': 'action',
      'email': 'action',
      'trigger': 'start',
      'branch': 'condition',
      'decision': 'condition',
      'delay': 'wait',
      'pause': 'wait',
      'stop': 'end',
      'finish': 'end',
      'complete': 'end',
    };
    
    const normalized = aiType.toLowerCase().replace(/\s+/g, '-');
    if (VALID_NODE_TYPES.includes(normalized)) {
      return normalized;
    }
    return typeMap[normalized] || 'action'; // Default to action for unknown types
  };

  // Normalize AI-generated config to match our expected structure
  const normalizeNodeConfig = (nodeType: string, aiConfig: Record<string, any>, triggerForm?: { id: string; name: string } | null): Record<string, any> => {
    // Shared AI→designer normalization (start form, change_field_value, conditions)
    let config = normalizeAiWorkflowNodeConfig(nodeType, aiConfig || {}, {
      triggerFormId: triggerForm?.id,
      triggerFormName: triggerForm?.name,
    });

    switch (nodeType) {
      case 'start':
        // Ensure triggerType has a valid value
        if (!config.triggerType) {
          config.triggerType = 'form_submission';
        }
       // Ensure form info is present for display
       if (triggerForm && !config.triggerFormId) {
         config.triggerFormId = triggerForm.id;
         config.triggerFormName = triggerForm.name;
       }
        break;
        
      case 'action':
        // Normalize action type variations
        if (!config.actionType) {
          // Infer from config structure — linked/update shapes before plain create
          if (config.notificationConfig || config.message || config.recipients) {
            config.actionType = 'send_notification';
          } else if (config.fieldUpdates || config.targetFieldId) {
            config.actionType = 'change_field_value';
          } else if (
            config.crossReferenceFieldId
            || config.crossReferenceFieldName
            || config.autoLinkBack
          ) {
            config.actionType = config.updateScope || config.linkedRecordFilter
              ? 'update_linked_records'
              : ((config.matchScope || config.linkRecordFilter) && !config.autoLinkBack && !config.recordCount
                ? 'link_existing_record'
                : 'create_linked_record');
          } else if (config.updateScope || config.linkedRecordFilter) {
            config.actionType = 'update_linked_records';
          } else if ((config.matchScope || config.linkRecordFilter) && config.crossReferenceFieldId) {
            config.actionType = 'link_existing_record';
          } else if (
            config.targetFormId
            && (
              (Array.isArray(config.fieldMappings) && config.fieldMappings.length > 0)
              || (Array.isArray(config.fieldValues) && config.fieldValues.length > 0)
            )
          ) {
            config.actionType = 'create_record';
          } else {
            config.actionType = 'send_notification'; // Default
          }
        }
        
        // Normalize notification config if present
        if (config.actionType === 'send_notification' && !config.notificationConfig) {
          config.notificationConfig = {
           type: config.notificationType || config.type || 'email',
           subject: config.subject || config.emailSubject || 'Workflow Notification',
           message: config.message || config.body || config.emailBody || 'This is an automated notification from the workflow.',
            recipientConfig: config.recipientConfig || {
             type: config.recipientType || 'submitter'
            }
          };
        }
       
       // Normalize change_field_value config
       if (config.actionType === 'change_field_value') {
         if (!config.targetFormId && triggerForm) {
           config.targetFormId = triggerForm.id;
           config.targetFormName = triggerForm.name;
         }
         // Ensure fieldUpdates array exists
         if (!config.fieldUpdates && (config.fieldId || config.targetFieldId)) {
           config.fieldUpdates = [{
             targetFieldId: config.targetFieldId || config.fieldId,
             targetFieldName: config.targetFieldName || config.fieldLabel || config.fieldId,
             targetFieldType: config.targetFieldType || config.fieldType,
             targetFieldOptions: config.targetFieldOptions,
             value: config.value || config.newValue || config.staticValue || '',
             staticValue: config.staticValue ?? config.value ?? config.newValue ?? '',
             valueType: config.valueType || 'static'
           }];
         }
         // Set display-friendly properties (prefer targetField* keys used by the config UI)
         if (config.fieldUpdates && config.fieldUpdates[0]) {
           const first = config.fieldUpdates[0];
           config.targetFieldId = first.targetFieldId || first.fieldId || config.targetFieldId;
           config.targetFieldName = first.targetFieldName || first.fieldLabel || first.fieldId || config.targetFieldName;
           config.targetFieldType = first.targetFieldType || first.fieldType || config.targetFieldType;
           config.targetFieldOptions = first.targetFieldOptions || config.targetFieldOptions;
           config.staticValue = first.staticValue ?? first.value ?? config.staticValue;
           config.valueType = first.valueType || config.valueType || 'static';
           // Keep fieldUpdates in the shape ChangeFieldValueConfig expects
           first.targetFieldId = config.targetFieldId;
           first.targetFieldName = config.targetFieldName;
           if (config.targetFieldType) first.targetFieldType = config.targetFieldType;
           if (config.targetFieldOptions) first.targetFieldOptions = config.targetFieldOptions;
           first.valueType = config.valueType;
           if (first.staticValue === undefined && first.value !== undefined) {
             first.staticValue = first.value;
           }
         }
       }
       
       // Normalize create_record config
       if (config.actionType === 'create_record') {
         if (!config.recordCount) {
           config.recordCount = 1;
         }
         if (!config.targetFormName && config.targetFormId) {
           config.targetFormName = 'Target Form';
         }
       }

       // Normalize create_linked_record config
       if (config.actionType === 'create_linked_record') {
         if (!config.recordCount) config.recordCount = 1;
         if (!config.targetFormName && config.targetFormId) config.targetFormName = 'Linked Form';
         if (!config.fieldConfigMode) config.fieldConfigMode = config.fieldMappings?.length ? 'field_mapping' : 'none';
       }

       // Normalize link_existing_record config
       if (config.actionType === 'link_existing_record') {
         config.linkRecordFilter = getLinkRecordFilter(config);
         config.fieldMappings = [];
         delete config.matchScope;
         if (!config.targetFormName && config.targetFormId) config.targetFormName = 'Child Form';
       }

       // Normalize update_linked_records config
       if (config.actionType === 'update_linked_records') {
         if (!config.targetFormName && config.targetFormId) config.targetFormName = 'Linked Form';
       }

       // Normalize create_combination_records config
       if (config.actionType === 'create_combination_records') {
         if (!config.combinationMode) config.combinationMode = 'single';
         if (!config.targetFormName && config.targetFormId) config.targetFormName = 'Target Form';
       }
        break;
        
      case 'condition':
       // Ensure enhancedCondition structure exists with proper display info
        if (!config.enhancedCondition && config.condition) {
          // Convert simple condition to enhanced format
          const simpleCondition = config.condition;
          const dateNorm = normalizeRelativeDateCondition(
            simpleCondition.fieldType || 'text',
            simpleCondition.operator || '==',
            simpleCondition.value || '',
          );
          config.enhancedCondition = {
            systemType: 'field_level',
            conditions: [{
              id: `cond_${Date.now()}`,
              systemType: 'field_level',
              fieldLevelCondition: {
                id: `flc_${Date.now()}`,
               formId: simpleCondition.formId || triggerForm?.id || '',
                fieldId: simpleCondition.fieldId || simpleCondition.field || '',
                fieldLabel: simpleCondition.fieldLabel || simpleCondition.field || '',
                fieldType: simpleCondition.fieldType || 'text',
                operator: dateNorm.operator,
                value: dateNorm.value ?? ''
              }
            }]
          };
       } else if (!config.enhancedCondition && config.fieldId) {
         // Build from flat config
         const dateNorm = normalizeRelativeDateCondition(
           config.fieldType || 'text',
           config.operator || '==',
           config.value || '',
         );
         config.enhancedCondition = {
           systemType: 'field_level',
           conditions: [{
             id: `cond_${Date.now()}`,
             systemType: 'field_level',
             fieldLevelCondition: {
               id: `flc_${Date.now()}`,
               formId: config.formId || triggerForm?.id || '',
               fieldId: config.fieldId,
               fieldLabel: config.fieldLabel || config.fieldId,
               fieldType: config.fieldType || 'text',
               operator: dateNorm.operator,
               value: dateNorm.value ?? ''
             }
           }]
         };
        } else if (config.enhancedCondition) {
          // Normalize relative date phrases already present (Equals + "today" → is_today)
          const enhanced = config.enhancedCondition;
          const normalizeFlc = (flc: any) => {
            if (!flc) return flc;
            const dateNorm = flc.valueType === 'field' || flc.typed === true
              ? { operator: flc.operator || '==', value: flc.value }
              : normalizeRelativeDateCondition(
                flc.fieldType || config.fieldType || 'date',
                flc.operator || '==',
                flc.value,
              );
            return {
              ...flc,
              formId: flc.formId || triggerForm?.id || config.formId || '',
              operator: dateNorm.operator,
              value: dateNorm.value ?? '',
            };
          };
          if (Array.isArray(enhanced.conditions)) {
            enhanced.conditions = enhanced.conditions.map((item: any) => ({
              ...item,
              fieldLevelCondition: normalizeFlc(item.fieldLevelCondition),
            }));
            const first = enhanced.conditions[0]?.fieldLevelCondition;
            if (first) {
              config.fieldId = first.fieldId;
              config.fieldLabel = first.fieldLabel;
              config.fieldType = first.fieldType;
              config.operator = first.operator;
              config.value = first.value;
              config.formId = first.formId;
            }
          } else if (enhanced.fieldLevelCondition) {
            enhanced.fieldLevelCondition = normalizeFlc(enhanced.fieldLevelCondition);
          }
        }
        break;
        
      case 'wait':
        // Ensure wait config has required fields
        if (!config.waitType) {
          config.waitType = 'duration';
        }
        if (config.waitType === 'duration') {
          config.durationValue = config.durationValue || config.waitDuration || 1;
          config.durationUnit = config.durationUnit || config.waitUnit || 'hours';
        }
        break;
        
      case 'end':
        // Ensure end status
        if (!config.endStatus) {
          config.endStatus = 'completed';
        }
       if (!config.summary) {
         config.summary = 'Workflow completed';
       }
        break;
    }
    
    return config;
  };

  // Handle AI workflow suggestions (REPLACE full graph, or EXTEND existing nodes)
  const handleAIWorkflowApply = (suggestion: {
    name: string;
    description: string;
    applyMode?: 'edit' | 'append' | 'extend' | 'replace';
    editTargetNodeId?: string;
    editPatches?: Array<{
      nodeId: string;
      nodeType?: string | null;
      label?: string;
      config: Record<string, any>;
    }>;
    nodes: Array<{
      type: string;
      label: string;
      description?: string;
      config: Record<string, any>;
      connections?: Array<{ to: string; condition?: string }>;
      tempId?: string;
    }>;
  }) => {
    const suggestionStart = suggestion.nodes.find(
      (n) => n.type.toLowerCase() === 'start' || n.type.toLowerCase() === 'trigger',
    );
    const existingStart = workflowData.nodes.find((n) => n.type === 'start');
    const startFormId = suggestionStart?.config?.triggerFormId
      || suggestionStart?.config?.formId
      || existingStart?.data?.config?.triggerFormId
      || existingStart?.data?.config?.formId;
    const matchedAvailable = startFormId
      ? availableForms.find((f) => f.id === startFormId)
      : undefined;
    const triggerFormInfo = startFormId ? {
      id: startFormId,
      name: suggestionStart?.config?.triggerFormName
        || existingStart?.data?.config?.triggerFormName
        || matchedAvailable?.name
        || 'Trigger Form',
    } : null;

    const merged = mergeAiSuggestionIntoWorkflow({
      applyMode: suggestion.applyMode === 'edit'
        ? 'edit'
        : (suggestion.applyMode === 'append' || suggestion.applyMode === 'extend'
          ? 'append'
          : 'replace'),
      existingNodes: workflowData.nodes,
      existingConnections: workflowData.connections,
      suggestionNodes: suggestion.nodes,
      normalizeConfig: (nodeType, config) => normalizeNodeConfig(nodeType, config || {}, triggerFormInfo),
      editTargetNodeId: suggestion.editTargetNodeId,
      editPatches: suggestion.editPatches,
    });

    const newNodes = merged.nodes;
    const newConnections = merged.connections;

    console.log('🤖 AI Workflow Applied:', {
      mode: merged.applyMode,
      nodes: newNodes.length,
      added: merged.addedNodeCount,
      connections: newConnections.length,
      nodeTypes: newNodes.map((n) => n.type),
    });

    setWorkflowData({ nodes: newNodes, connections: newConnections });

    if (id) {
      void (async () => {
        try {
          const success = await saveWorkflowNodes(id, newNodes, newConnections);
          if (success) {
            const start = newNodes.find((n) => n.type === 'start');
            const cfg = start?.data?.config;
            if (cfg?.triggerFormId && userProfile?.organization_id) {
              const triggerId = `${id}_onFormSubmit_${cfg.triggerFormId}`;
              const { data: existing } = await supabase
                .from('workflow_triggers')
                .select('id')
                .eq('target_workflow_id', id)
                .eq('trigger_id', triggerId)
                .limit(1);
              if (!existing?.length) {
                await supabase.from('workflow_triggers').insert({
                  organization_id: userProfile.organization_id,
                  trigger_id: triggerId,
                  target_workflow_id: id,
                  trigger_type: 'onFormSubmit',
                  source_form_id: cfg.triggerFormId,
                  metadata: { nodeId: start?.id, nodeType: 'start', source: 'ai_apply' },
                  created_by: userProfile.id,
                  is_active: true,
                });
              }
            }
            toast({
              title: merged.applyMode === 'edit'
                ? 'AI Node Updated & Saved'
                : merged.applyMode === 'append' || merged.applyMode === 'extend'
                  ? 'AI Workflow Extended & Saved'
                  : 'AI Workflow Applied & Saved',
              description: merged.applyMode === 'edit'
                ? 'Updated the selected node in place. Activate if needed, then submit the form to run it.'
                : merged.applyMode === 'append' || merged.applyMode === 'extend'
                  ? `Added ${merged.addedNodeCount} node(s); canvas now has ${newNodes.length}. Activate, then submit the form to run it.`
                  : `Created ${newNodes.length} nodes. Activate the workflow, then submit the form to run it.`,
            });
          } else {
            toast({
              title: 'AI Workflow Applied',
              description: 'Nodes were applied locally but save failed — click Save before activating.',
              variant: 'destructive',
            });
          }
        } catch (e: any) {
          console.error('AI apply auto-save failed:', e);
          toast({
            title: 'AI Workflow Applied',
            description:
              e?.message
                ? `Save failed: ${e.message}. Click Save before activating.`
                : 'Click Save before activating so the trigger form is stored.',
            variant: 'destructive',
          });
        }
      })();
    } else {
      toast({
        title: merged.applyMode === 'edit'
          ? 'AI Node Updated'
          : merged.applyMode === 'append' || merged.applyMode === 'extend'
            ? 'AI Workflow Extended'
            : 'AI Workflow Applied',
        description: merged.applyMode === 'edit'
          ? 'Updated the selected node in place. Configure further as needed.'
          : merged.applyMode === 'append' || merged.applyMode === 'extend'
            ? `Kept existing nodes and added ${merged.addedNodeCount}. Configure as needed.`
            : `Created ${newNodes.length} nodes with ${newConnections.length} connections. Configure each node as needed.`,
      });
    }
  };


  return (
    <DashboardLayout 
      title={`Workflow Designer${currentWorkflow ? ` - ${currentWorkflow.name}` : ''}`}
      actions={
        <div className="flex space-x-2">
          <AIWorkflowSuggester
            onApply={handleAIWorkflowApply}
            availableForms={availableForms}
            onFormsRefresh={refreshAvailableForms}
            existingNodes={workflowData.nodes}
            existingConnections={workflowData.connections}
            buttonLabel="AI Suggest"
            buttonVariant="outline"
            buttonSize="default"
          />
          {isManualTrigger && (
            <Button 
              variant="default" 
              onClick={handleRunWorkflow}
              disabled={running}
            >
              {running ? (
                <Loader2 className="icon-md mr-2 animate-spin" />
              ) : (
                <Play className="icon-md mr-2" />
              )}
              {running ? 'Running...' : 'Run Workflow'}
            </Button>
          )}
        </div>
      }
      back={<PageBackButton onClick={handleBackToList}>Back to Workflows</PageBackButton>}
    >
      <DesktopOnlyNotice
        toolName="Workflow Designer"
        description="Designing workflows requires drag-and-drop on a wide canvas. Please use a tablet or desktop."
      >
      <div className="h-[calc(100vh-140px)] flex flex-col">
        
        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col">
          <TabsList className="grid w-full grid-cols-3 mb-4">
            <TabsTrigger value="designer" className="flex items-center space-x-2">
              <Save className="icon-md text-module-workflows" />
              <span>Designer</span>
            </TabsTrigger>
            <TabsTrigger value="instances" className="flex items-center space-x-2">
              <Activity className="icon-md" />
              <span>Execution History</span>
            </TabsTrigger>
            <TabsTrigger value="settings" className="flex items-center space-x-2">
              <Settings className="icon-md text-module-overview" />
              <span>Settings</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="designer" className="flex-1">
            <WorkflowDesigner
              workflowId={id}
              projectId={currentWorkflow?.projectId}
              initialNodes={workflowData.nodes}
              initialConnections={workflowData.connections}
              onSave={handleSave}
            />
          </TabsContent>

          <TabsContent value="instances" className="flex-1">
            <WorkflowInstances workflowId={id} />
          </TabsContent>

          <TabsContent value="settings" className="flex-1 overflow-auto">
            <WorkflowSettingsPanel
              enrollmentMode={enrollmentMode}
              enrollmentCooldownHours={enrollmentCooldownHours}
              onEnrollmentModeChange={handleEnrollmentModeChange}
              onCooldownHoursChange={handleCooldownHoursChange}
              notifyOnFailure={notifyOnFailure}
              onNotifyOnFailureChange={handleNotifyOnFailureChange}
            />
          </TabsContent>
        </Tabs>
      </div>
      </DesktopOnlyNotice>
    </DashboardLayout>
  );
};

export default WorkflowDesignerPage;
