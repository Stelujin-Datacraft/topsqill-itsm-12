// @ts-nocheck
import { engineDb, workflowDb } from './workflow-db';
import { Assignment, RecordAssignment } from './recordAssignment';
import { NodeExecutionContext } from '../nodeActions';
import { ActionExecutionResult } from './actionExecutors';
import { hasRecordFilter, getLinkRecordFilter, loadFormRecords, prepareActionFilter, filterSourceRecords } from '../../automation/action-record-filters';
import { filterNeedsContext, loadFilterIdentity } from '../../automation/filter-identity';
import { compileLinkedRecordFilter, WorkflowFilterCondition } from '../../automation/workflow-filters';
import { logRecordFieldChanges, detectRecordChanges } from './recordHistoryLogger';
import {
  appendCrossRefLink,
} from './crossRefLinkHelpers';

// Helper to get workflow creator ID for history logging
async function getWorkflowCreatorId(workflowId: string): Promise<string | null> {
  try {
    const { data } = await engineDb()
      .from('workflows')
      .select('created_by')
      .eq('id', workflowId)
      .single();
    return data?.created_by || null;
  } catch (error) {
    console.error('Error fetching workflow creator:', error);
    return null;
  }
}

// Format workflow changed_by identifier: "workflow:<creatorUserId>"
function formatWorkflowChangedBy(creatorId: string | null): string {
  return creatorId ? `workflow:${creatorId}` : 'workflow:system';
}

export class RecordActionExecutors {
  static async executeChangeFieldValueAction(context: NodeExecutionContext): Promise<ActionExecutionResult> {
    console.log('🔧 EXECUTING CHANGE FIELD VALUE ACTION');
    console.log('📋 Context:', JSON.stringify(context, null, 2));

    const config = context.config;
    const actionDetails = {
      actionType: 'change_field_value',
      targetFormId: config.targetFormId,
      timestamp: new Date().toISOString()
    };

    try {
      // Get field updates - support both new multi-field format and legacy single-field format
      let fieldUpdates: Array<{
        targetFieldId: string;
        targetFieldName?: string;
        targetFieldType?: string;
        valueType: 'static' | 'dynamic';
        staticValue?: any;
        dynamicValuePath?: string;
        dynamicFieldName?: string;
        dynamicFieldType?: string;
      }> = [];

      if (config.fieldUpdates && Array.isArray(config.fieldUpdates) && config.fieldUpdates.length > 0) {
        fieldUpdates = config.fieldUpdates;
      } else if (config.targetFieldId && config.valueType) {
        // Legacy single-field format
        fieldUpdates = [{
          targetFieldId: config.targetFieldId,
          targetFieldName: config.targetFieldName,
          targetFieldType: config.targetFieldType,
          valueType: config.valueType,
          staticValue: config.staticValue,
          dynamicValuePath: config.dynamicValuePath,
          dynamicFieldName: config.dynamicFieldName,
          dynamicFieldType: config.dynamicFieldType
        }];
      }

      // Validate configuration
      if (!config.targetFormId || fieldUpdates.length === 0) {
        return {
          success: false,
          error: 'Missing required configuration for field value change',
          actionDetails
        };
      }

      const triggerFormId = context.triggerData?.formId;
      const isTargetFormDifferent = config.targetFormId !== triggerFormId;
      const submissionData = context.triggerData?.submissionData || context.triggerData || {};

      console.log('📋 Processing', fieldUpdates.length, 'field updates');
      console.log('📋 Trigger form:', triggerFormId, 'Target form:', config.targetFormId, 'Is different:', isTargetFormDifferent);

      // Process each field update
      const results: Array<{ fieldId: string; fieldName?: string; newValue: any; success: boolean; error?: string }> = [];
      const fieldValueMap: Record<string, any> = {};

      const fieldIds = [...new Set(fieldUpdates.map((u) => u.targetFieldId))];
      const { data: targetFields } = await engineDb()
        .from('form_fields')
        .select('id, field_type, custom_config')
        .in('id', fieldIds);
      const fieldMap = new Map((targetFields || []).map((f) => [f.id, f]));

      for (const update of fieldUpdates) {
        let newValue: any;

        if (update.valueType === 'static') {
          newValue = update.staticValue;
        } else if (update.valueType === 'dynamic') {
          if (update.dynamicValuePath && update.dynamicValuePath in submissionData) {
            newValue = submissionData[update.dynamicValuePath];
          } else {
            newValue = this.getNestedValue(context.triggerData, update.dynamicValuePath);
          }

          if (newValue === undefined) {
            results.push({
              fieldId: update.targetFieldId,
              fieldName: update.targetFieldName,
              newValue: undefined,
              success: false,
              error: `Could not find value for field: ${update.dynamicFieldName || update.dynamicValuePath}`
            });
            continue;
          }

          // Preserve copied values unless the destination field is numeric.
          const numericTypes = ['number', 'currency', 'slider', 'rating'];
          const configuredTargetType = (
            fieldMap.get(update.targetFieldId)?.field_type || update.targetFieldType || ''
          ).toLowerCase();
          if (numericTypes.includes(configuredTargetType) && typeof newValue === 'string' && newValue.trim() !== '') {
            const cleanedValue = newValue.replace(/[,$€£¥₹\s]/g, '').trim();
            const parsedNumber = parseFloat(cleanedValue);
            if (!isNaN(parsedNumber)) {
              newValue = parsedNumber;
            }
          }
        }

        // Fetch target field to check type and normalize
        const targetField = fieldMap.get(update.targetFieldId);

        if (targetField) {
          const targetFieldType = targetField.field_type?.toLowerCase();
          const numericTargetTypes = ['number', 'currency', 'slider', 'rating'];
          
          if (numericTargetTypes.includes(targetFieldType) && typeof newValue === 'string' && newValue.trim() !== '') {
            const cleanedValue = newValue.replace(/[,$€£¥₹\s]/g, '').trim();
            const parsedNumber = parseFloat(cleanedValue);
            
            if (!isNaN(parsedNumber)) {
              newValue = parsedNumber;
            }
          }

          // Validate submission-access field value
          if (targetField.field_type === 'submission-access') {
            // Parse custom_config if it's a string
            let customConfig = targetField.custom_config as any;
            if (typeof customConfig === 'string') {
              try {
                customConfig = JSON.parse(customConfig);
              } catch {
                customConfig = {};
              }
            }
            customConfig = customConfig || {};
            
            const accessConfig = {
              allowedUsers: customConfig.allowedUsers || [],
              allowedGroups: customConfig.allowedGroups || []
            };
            
            console.log('🔍 Submission-access validation:');
            console.log('  - newValue:', JSON.stringify(newValue));
            console.log('  - accessConfig:', JSON.stringify(accessConfig));
            
            const validatedValue = this.validateSubmissionAccessValue(newValue, accessConfig);
            console.log('  - validatedValue:', JSON.stringify(validatedValue));
            
            if (validatedValue && (validatedValue.users.length > 0 || validatedValue.groups.length > 0)) {
              newValue = validatedValue;
            } else {
              console.log('  - FAILED: No valid users/groups after validation');
              results.push({
                fieldId: update.targetFieldId,
                fieldName: update.targetFieldName,
                newValue: undefined,
                success: false,
                error: 'Invalid submission-access field value'
              });
              continue;
            }
          }
        }

        fieldValueMap[update.targetFieldId] = newValue;
        results.push({
          fieldId: update.targetFieldId,
          fieldName: update.targetFieldName,
          newValue,
          success: true
        });
      }

      // Check if any updates succeeded
      const successfulUpdates = results.filter(r => r.success);
      if (successfulUpdates.length === 0) {
        return {
          success: false,
          error: `All field updates failed: ${results.map(r => r.error).join('; ')}`,
          actionDetails
        };
      }

      if (hasRecordFilter(config.recordFilter)) {
        const match = await prepareActionFilter(engineDb(), config.recordFilter, config.targetFormId, {
          ...context,
          triggerData: {
            ...context.triggerData,
            submissionData,
          },
        });
        let candidates: Array<{ id: string; form_id: string; submission_ref_id: string; submission_data: Record<string, unknown>; }>;
        if (isTargetFormDifferent) {
          candidates = await loadFormRecords(engineDb(), config.targetFormId);
        } else {
          if (!context.submissionId) throw new Error('No submission ID available to update');
          const { data, error } = await engineDb().from('form_submissions')
            .select('id, form_id, submission_ref_id, submission_data, approval_status, submitted_at, submitted_by')
            .eq('id', context.submissionId).maybeSingle();
          if (error || !data) throw new Error(error?.message || 'Could not load the current record to update');
          candidates = [data];
        }

        // Select every record before changing any of the values used by the filter.
        const selected = candidates.filter(match);
        const updatedRecords: Array<{ id: string; submission_ref_id?: string }> = [];
        const updateErrors: string[] = [];
        const patch = Object.fromEntries(Object.entries(fieldValueMap).map(([key, value]) => [key, value ?? null]));
        const fieldLabels: Record<string, string> = {};
        for (const update of fieldUpdates) {
          fieldLabels[update.targetFieldId] = update.targetFieldName || update.targetFieldId;
        }
        let changedBy: string | undefined;
        for (const record of selected) {
          const current = record.submission_data && typeof record.submission_data === 'object' ? record.submission_data : {};
          const updated = { ...current, ...patch };
          const { data, error } = await engineDb().from('form_submissions')
            .update({ submission_data: updated })
            .eq('id', record.id)
            .eq('form_id', config.targetFormId)
            .select('id');
          if (error || !data?.length) {
            updateErrors.push(`Failed to update ${record.submission_ref_id || record.id}: ${error?.message || 'record not writable or no longer exists'}`);
            continue;
          }
          updatedRecords.push({ id: record.id, submission_ref_id: record.submission_ref_id });
          try {
            const changes = detectRecordChanges(current, updated, fieldLabels);
            if (changes.length) {
              if (changedBy === undefined) changedBy = formatWorkflowChangedBy(await getWorkflowCreatorId(context.workflowId));
              await logRecordFieldChanges({ submissionId: record.id, changes, changedBy, changeType: 'updated' });
            }
          } catch (historyError) {
            console.error('Failed to log filtered record update history:', historyError);
          }
        }
        const output = {
          ...(!isTargetFormDifferent ? { submissionId: context.submissionId } : {}),
          targetFormId: config.targetFormId,
          fieldsUpdated: updatedRecords.length ? successfulUpdates.length : 0,
          fieldDetails: results,
          updatedCount: updatedRecords.length,
          skippedCount: candidates.length - selected.length,
          updatedRecords,
          bulkUpdate: isTargetFormDifferent,
          updatedAt: new Date().toISOString(),
          errors: updateErrors.length ? updateErrors : undefined,
        };
        if (updateErrors.length) {
          return { success: false, error: updateErrors.join(', '), output, actionDetails };
        }
        return { success: true, output, actionDetails };
      }

      if (isTargetFormDifferent) {
        // Bulk update all submissions in the target form for each field
        console.log('🔄 Bulk updating ALL submissions in target form:', config.targetFormId);
        
        let totalUpdated = 0;
        const bulkErrors: string[] = [];
        for (const [fieldId, newValue] of Object.entries(fieldValueMap)) {
          const { data: updatedCount, error: bulkError } = await engineDb()
            .rpc('bulk_update_submission_field', {
              _form_id: config.targetFormId,
              _field_id: fieldId,
              _new_value: newValue ?? null
            });

          if (bulkError) {
            console.error('❌ Bulk update failed for field:', fieldId, bulkError);
            bulkErrors.push(`${fieldId}: ${bulkError.message}`);
          } else {
            totalUpdated = Math.max(totalUpdated, updatedCount || 0);
          }
        }

        if (bulkErrors.length > 0) {
          return {
            success: false,
            error: `Failed to update fields: ${bulkErrors.join('; ')}`,
            actionDetails
          };
        }

        console.log(`✅ Successfully bulk updated ${totalUpdated} submissions with ${successfulUpdates.length} field(s)`);

        return {
          success: true,
          output: {
            targetFormId: config.targetFormId,
            fieldsUpdated: successfulUpdates.length,
            fieldDetails: results,
            updatedCount: totalUpdated,
            bulkUpdate: true,
            updatedAt: new Date().toISOString()
          },
          actionDetails: {
            ...actionDetails,
            fieldsUpdated: successfulUpdates.length,
            updatedCount: totalUpdated,
            bulkUpdate: true
          }
        };
      } else {
        // Update the trigger submission
        const submissionId = context.submissionId;
        
        if (!submissionId) {
          return {
            success: false,
            error: 'No submission ID available to update',
            actionDetails
          };
        }

        // Fetch current submission data
        const { data: submission, error: fetchError } = await engineDb()
          .from('form_submissions')
          .select('submission_data, form_id')
          .eq('id', submissionId)
          .single();

        if (fetchError || !submission) {
          return {
            success: false,
            error: `Failed to fetch submission: ${fetchError?.message}`,
            actionDetails
          };
        }

        // Update all field values in submission data
        const currentData = submission.submission_data || {};
        const updatedData = {
          ...(typeof currentData === 'object' ? currentData : {}),
          ...fieldValueMap
        };

        const { error: updateError } = await engineDb()
          .from('form_submissions')
          .update({ submission_data: updatedData })
          .eq('id', submissionId);

        if (updateError) {
          return {
            success: false,
            error: `Failed to update submission: ${updateError.message}`,
            actionDetails
          };
        }

        console.log('✅ Successfully updated', successfulUpdates.length, 'field(s)');

        // Log record history for workflow-initiated changes
        try {
          // Build field labels from the fieldUpdates config
          const fieldLabels: Record<string, string> = {};
          for (const update of fieldUpdates) {
            fieldLabels[update.targetFieldId] = update.targetFieldName || update.targetFieldId;
          }

          // Detect changes between old and new data
          const changes = detectRecordChanges(
            typeof currentData === 'object' ? currentData : {},
            updatedData,
            fieldLabels
          );

          if (changes.length > 0) {
            // Get workflow creator for attribution
            const creatorId = await getWorkflowCreatorId(context.workflowId);
            const changedBy = formatWorkflowChangedBy(creatorId);
            
            await logRecordFieldChanges({
              submissionId,
              changes,
              changedBy,
              changeType: 'updated'
            });
            console.log('📝 Logged', changes.length, 'field change(s) to record history by', changedBy);
          }
        } catch (historyError) {
          // Don't fail the action if history logging fails
          console.error('⚠️ Failed to log record history:', historyError);
        }

        return {
          success: true,
          output: {
            submissionId,
            fieldsUpdated: successfulUpdates.length,
            fieldDetails: results,
            updatedAt: new Date().toISOString()
          },
          actionDetails
        };
      }

    } catch (error) {
      console.error('❌ Error in change field value action:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        actionDetails
      };
    }
  }

  static async executeCreateRecordAction(context: NodeExecutionContext): Promise<ActionExecutionResult> {
    console.log('➕ EXECUTING CREATE RECORD ACTION');
    console.log('📋 Context:', JSON.stringify(context, null, 2));

    const config = context.config;
    const actionDetails = {
      actionType: 'create_record',
      targetFormId: config.targetFormId,
      recordCount: config.recordCount || 1,
      timestamp: new Date().toISOString()
    };

    try {
      // Validate configuration
      if (!config.targetFormId) {
        return {
          success: false,
          error: 'Missing target form ID for record creation',
          actionDetails
        };
      }

      const assignment = await RecordAssignment.load(context);
      const assignments = assignment ? await assignment.resolve() : [];
      if (assignment && assignments.length === 0) {
        return {
          success: true,
          output: { createdRecordIds: [], recordCount: 0, targetFormId: config.targetFormId, message: 'No users or groups were selected for assignment.' },
          actionDetails
        };
      }
      if (assignment) await assignment.prepare(assignments.map(a => ({ assignment: a })));
      const recordCount = assignment ? assignments.length : Math.min(Math.max(config.recordCount || 1, 1), 100);
      const fieldValues = config.fieldValues || [];
      const createdRecords: string[] = [];

      console.log(`📊 Creating ${recordCount} records for form ${config.targetFormId}`);

      // Fetch target form fields to get submission-access field configurations
      const { data: targetFormFields, error: fieldsError } = await engineDb()
        .from('form_fields')
        .select('id, field_type, custom_config')
        .eq('form_id', config.targetFormId);

      if (fieldsError) {
        console.error('❌ Error fetching target form fields:', fieldsError);
      }

      // Build a map of submission-access fields and their allowed users/groups
      const submissionAccessFieldConfigs: Record<string, { allowedUsers: string[]; allowedGroups: string[] }> = {};
      if (targetFormFields) {
        for (const field of targetFormFields) {
          if (field.field_type === 'submission-access') {
            const customConfig = (field.custom_config as any) || {};
            submissionAccessFieldConfigs[field.id] = {
              allowedUsers: customConfig.allowedUsers || [],
              allowedGroups: customConfig.allowedGroups || []
            };
          }
        }
      }

      console.log('📋 Submission-access field configs:', submissionAccessFieldConfigs);

      // Get trigger data for dynamic values
      const triggerSubmissionData = context.triggerData?.submissionData || context.triggerData || {};

      // Determine submitter based on config
      let submittedBy: string | null = null;
      if (config.setSubmittedBy === 'trigger_submitter' || !config.setSubmittedBy) {
        submittedBy = context.submitterId || null;
      } else if (config.setSubmittedBy === 'specific_user' && config.specificSubmitterId) {
        submittedBy = config.specificSubmitterId;
      }
      // 'system' leaves submittedBy as null

      // Determine initial status
      const initialStatus = config.initialStatus || 'pending';

      const creatorId = await getWorkflowCreatorId(context.workflowId);
      const changedBy = formatWorkflowChangedBy(creatorId);

      const rowsToInsert: Array<{
        id?: string;
        form_id: string;
        submission_data: Record<string, unknown>;
        submitted_by: string | null;
        approval_status: string;
      }> = [];

      for (let i = 0; i < recordCount; i++) {
        // Build submission data from field values
        const submissionData: Record<string, any> = {};

        // Apply field mappings from trigger form whenever mappings are present
        const fieldMappings = Array.isArray(config.fieldMappings) ? config.fieldMappings : [];
        if (fieldMappings.length > 0 && triggerSubmissionData) {
          for (const mapping of fieldMappings) {
            if (mapping.sourceFieldId && mapping.targetFieldId) {
              const sourceValue = triggerSubmissionData[mapping.sourceFieldId];
              if (sourceValue !== undefined && sourceValue !== null && sourceValue !== '') {
                const accessConfig = submissionAccessFieldConfigs[mapping.targetFieldId];
                if (accessConfig) {
                  const validatedValue = this.validateSubmissionAccessValue(sourceValue, accessConfig);
                  if (validatedValue && (validatedValue.users.length > 0 || validatedValue.groups.length > 0)) {
                    submissionData[mapping.targetFieldId] = validatedValue;
                    console.log(`✅ Validated submission-access field ${mapping.targetFieldId}:`, validatedValue);
                  } else {
                    console.log(`⚠️ Skipping submission-access field ${mapping.targetFieldId} - no valid users/groups after validation`);
                  }
                } else {
                  submissionData[mapping.targetFieldId] = sourceValue;
                }
              }
            }
          }
        }

        // Then apply specific field values (these override copied values)
        for (const fieldValue of fieldValues) {
          if (!fieldValue.fieldId) continue;

          let value: any;

          if (fieldValue.valueType === 'static') {
            value = fieldValue.staticValue;
          } else if (fieldValue.valueType === 'dynamic') {
            // Get value from trigger submission data
            const dynamicPath = fieldValue.dynamicValuePath;
            if (dynamicPath && dynamicPath in triggerSubmissionData) {
              value = triggerSubmissionData[dynamicPath];
            } else {
              // Try nested extraction
              value = this.getNestedValue(context.triggerData, dynamicPath || '');
            }
          }

          if (value !== undefined && value !== null && value !== '') {
            // Check if this is a submission-access field and validate the value
            const accessConfig = submissionAccessFieldConfigs[fieldValue.fieldId];
            if (accessConfig) {
              const validatedValue = this.validateSubmissionAccessValue(value, accessConfig);
              if (validatedValue && (validatedValue.users.length > 0 || validatedValue.groups.length > 0)) {
                submissionData[fieldValue.fieldId] = validatedValue;
                console.log(`✅ Validated submission-access field ${fieldValue.fieldId}:`, validatedValue);
              } else {
                console.log(`⚠️ Skipping submission-access field ${fieldValue.fieldId} - no valid users/groups after validation`);
              }
            } else {
              submissionData[fieldValue.fieldId] = value;
            }
          }
        }

        console.log(`📝 Prepared record ${i + 1}/${recordCount} with data:`, submissionData);
        if (assignment) {
          const id = assignment.reserve(assignments[i]);
          if (!id) continue;
          rowsToInsert.push({
            id,
            form_id: config.targetFormId,
            ...assignment.apply(submissionData, assignments[i], submittedBy),
            approval_status: initialStatus,
          });
          continue;
        }
        rowsToInsert.push({
          form_id: config.targetFormId,
          submission_data: submissionData,
          submitted_by: submittedBy,
          approval_status: initialStatus,
        });
      }

      const INSERT_BATCH = 100;
      for (let offset = 0; offset < rowsToInsert.length; offset += INSERT_BATCH) {
        const batch = rowsToInsert.slice(offset, offset + INSERT_BATCH);
        const { data: insertedRows, error: insertError } = await engineDb()
          .from('form_submissions')
          .insert(batch)
          .select('id, submission_data');

        if (insertError) {
          console.error(`❌ Error creating records batch at offset ${offset}:`, insertError);
          return {
            success: false,
            error: `Failed to create records: ${insertError.message}`,
            actionDetails: {
              ...actionDetails,
              createdSoFar: createdRecords.length,
              failedAt: offset + 1,
            },
          };
        }

        for (const newSubmission of insertedRows || []) {
          createdRecords.push(newSubmission.id);
          console.log(`✅ Created record: ${newSubmission.id}`);

          try {
            const submissionData = (newSubmission.submission_data || {}) as Record<string, unknown>;
            const fieldLabels: Record<string, string> = {};
            for (const fv of fieldValues) {
              if (fv.fieldId) {
                fieldLabels[fv.fieldId] = fv.fieldId;
              }
            }
            if (config.fieldMappings) {
              for (const mapping of config.fieldMappings as Array<{ targetFieldId: string; targetFieldName?: string }>) {
                if (mapping.targetFieldId) {
                  fieldLabels[mapping.targetFieldId] = mapping.targetFieldName || mapping.targetFieldId;
                }
              }
            }

            const changes = Object.entries(submissionData).map(([fieldId, value]) => ({
              fieldId,
              fieldLabel: fieldLabels[fieldId] || fieldId,
              oldValue: null,
              newValue: value !== null && value !== undefined
                ? (typeof value === 'object' ? JSON.stringify(value) : String(value))
                : null,
            }));

            if (changes.length > 0) {
              await logRecordFieldChanges({
                submissionId: newSubmission.id,
                changes,
                changedBy,
                changeType: 'created',
              });
            }
          } catch (historyError) {
            console.error('⚠️ Failed to log record creation history:', historyError);
          }
        }
      }

      console.log(`✅ Successfully created ${createdRecords.length} records`);

      return {
        success: true,
        output: {
          createdRecordIds: createdRecords,
          recordCount: createdRecords.length,
          ...(assignment ? { skippedDuplicates: assignment.skippedDuplicates } : {}),
          targetFormId: config.targetFormId,
          createdAt: new Date().toISOString()
        },
        actionDetails: {
          ...actionDetails,
          createdRecordIds: createdRecords
        }
      };

    } catch (error) {
      console.error('❌ Error in create record action:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        actionDetails
      };
    }
  }

  // Validate submission-access value against field configuration
  private static validateSubmissionAccessValue(
    value: any, 
    config: { allowedUsers: string[]; allowedGroups: string[] }
  ): { users: string[]; groups: string[] } | null {
    try {
      // Parse value if it's a string
      let parsedValue = value;
      if (typeof value === 'string') {
        try {
          parsedValue = JSON.parse(value);
        } catch {
          return null;
        }
      }

      if (!parsedValue) {
        return null;
      }

      let sourceUsers: string[] = [];
      let sourceGroups: string[] = [];

      // Handle new format: { users: [], groups: [] }
      if (typeof parsedValue === 'object' && !Array.isArray(parsedValue)) {
        sourceUsers = parsedValue.users || [];
        sourceGroups = parsedValue.groups || [];
      }
      // Handle legacy array format: ["user:uuid", "group:uuid"] or ["user:email", "group:name"]
      else if (Array.isArray(parsedValue)) {
        console.log('🔄 Converting legacy array format to { users, groups }');
        parsedValue.forEach((item: string) => {
          if (typeof item === 'string') {
            if (item.startsWith('user:')) {
              const userId = item.replace('user:', '');
              sourceUsers.push(userId);
            } else if (item.startsWith('group:')) {
              const groupId = item.replace('group:', '');
              sourceGroups.push(groupId);
            }
          }
        });
      }

      // Filter users to only include those allowed in target field config
      const validUsers = sourceUsers.filter((userId: string) => 
        config.allowedUsers.includes(userId)
      );

      // Filter groups to only include those allowed in target field config
      const validGroups = sourceGroups.filter((groupId: string) => 
        config.allowedGroups.includes(groupId)
      );

      console.log(`🔍 Submission-access validation: source users=${sourceUsers.length}, valid=${validUsers.length}, source groups=${sourceGroups.length}, valid=${validGroups.length}`);

      return {
        users: validUsers,
        groups: validGroups
      };
    } catch (error) {
      console.error('❌ Error validating submission-access value:', error);
      return null;
    }
  }

  // Helper method for nested value extraction
  private static getNestedValue(obj: any, path: string): any {
    if (!path) return undefined;
    
    const keys = path.split('.');
    let current = obj;
    
    for (const key of keys) {
      if (current && typeof current === 'object' && key in current) {
        current = current[key];
      } else {
        return undefined;
      }
    }
    
    return current;
  }

  static async executeCreateLinkedRecordAction(context: NodeExecutionContext): Promise<ActionExecutionResult> {
    console.log('🔗 EXECUTING CREATE LINKED RECORD ACTION');
    console.log('📋 Context:', JSON.stringify(context, null, 2));

    const config = context.config;
    let recordCount = Math.min(Math.max(config.recordCount || 1, 1), 100);
    const actionDetails = {
      actionType: 'create_linked_record',
      crossReferenceFieldId: config.crossReferenceFieldId,
      targetFormId: config.targetFormId,
      recordCount,
      timestamp: new Date().toISOString()
    };

    try {
      // Validate configuration
      if (!config.crossReferenceFieldId) {
        return {
          success: false,
          error: 'Missing cross-reference field selection',
          actionDetails
        };
      }

      if (!config.targetFormId) {
        return {
          success: false,
          error: 'Missing target form ID for linked record creation',
          actionDetails
        };
      }

      // Get trigger data
      const triggerSubmissionData = context.triggerData?.submissionData || context.triggerData || {};
      const triggerSubmissionId = context.submissionId;
      const triggerFormId = context.triggerData?.formId;

      console.log('📋 Trigger data:', { triggerSubmissionId, triggerFormId, recordCount });

      // Determine submitter
      let submittedBy: string | null = null;
      if (config.setSubmittedBy === 'trigger_submitter' || !config.setSubmittedBy) {
        submittedBy = context.submitterId || null;
      } else if (config.setSubmittedBy === 'specific_user' && config.specificSubmitterId) {
        submittedBy = config.specificSubmitterId;
      }

      // Determine initial status
      const initialStatus = config.initialStatus || 'pending';

      // Build base submission data for the new child records
      const childSubmissionData: Record<string, any> = {};

      // Apply field mappings then static/dynamic field values (both can coexist)
      const fieldMappings = Array.isArray(config.fieldMappings) ? config.fieldMappings : [];
      if (fieldMappings.length > 0) {
        for (const mapping of fieldMappings) {
          if (mapping.sourceFieldId && mapping.targetFieldId) {
            const sourceValue = triggerSubmissionData[mapping.sourceFieldId];
            if (sourceValue !== undefined && sourceValue !== null && sourceValue !== '') {
              childSubmissionData[mapping.targetFieldId] = sourceValue;
            }
          }
        }
      }

      if (config.fieldValues && config.fieldValues.length > 0) {
        for (const fieldValue of config.fieldValues) {
          if (!fieldValue.fieldId) continue;

          let value: any;
          if (fieldValue.valueType === 'static') {
            value = fieldValue.staticValue;
          } else if (fieldValue.valueType === 'dynamic') {
            const dynamicPath = fieldValue.dynamicValuePath;
            if (dynamicPath && dynamicPath in triggerSubmissionData) {
              value = triggerSubmissionData[dynamicPath];
            }
          }

          if (value !== undefined && value !== null && value !== '') {
            childSubmissionData[fieldValue.fieldId] = value;
          }
        }
      }

      console.log('📝 Child submission data template:', childSubmissionData);

      // Create multiple child records
      const createdRecords: Array<{ id: string; submission_ref_id: string }> = [];
      const assignment = await RecordAssignment.load(context);
      const assignments = assignment ? await assignment.resolve() : [];
      if (assignment) {
        recordCount = assignments.length;
        actionDetails.recordCount = recordCount;
        if (assignments.length === 0) {
          return {
            success: true,
            output: { createdCount: 0, requestedCount: 0, childRecords: [], parentUpdated: false, message: 'No users or groups were selected for assignment.' },
            actionDetails
          };
        }
        await assignment.prepare(assignments.map(a => ({ assignment: a })));
      }
      let assignmentInsertError: string | null = null;
      
      for (let i = 0; i < recordCount; i++) {
        let row: any = {
          form_id: config.targetFormId,
          submission_data: childSubmissionData,
          submitted_by: submittedBy,
          approval_status: initialStatus
        };
        if (assignment) {
          const id = assignment.reserve(assignments[i]);
          if (!id) continue;
          row = { ...row, id, ...assignment.apply(childSubmissionData, assignments[i], submittedBy) };
        }
        const { data: newSubmission, error: createError } = await engineDb()
          .from('form_submissions')
          .insert(row)
          .select('id, submission_ref_id')
          .single();

        if (createError || !newSubmission) {
          if (assignment) assignmentInsertError = createError?.message || 'Failed to create child record';
          console.error(`❌ Error creating child record ${i + 1}/${recordCount}:`, createError);
          // Continue trying to create remaining records
          continue;
        }

        console.log(`✅ Child record ${i + 1}/${recordCount} created:`, newSubmission);
        createdRecords.push({
          id: newSubmission.id,
          submission_ref_id: newSubmission.submission_ref_id || ''
        });
      }

      if (assignment && createdRecords.length === 0 && assignment.skippedDuplicates > 0 && !assignmentInsertError) {
        return {
          success: true,
          output: { createdCount: 0, requestedCount: recordCount, childRecords: [], skippedDuplicates: assignment.skippedDuplicates, parentUpdated: false },
          actionDetails
        };
      }

      if (createdRecords.length === 0) {
        return {
          success: false,
          error: 'Failed to create any linked records',
          actionDetails
        };
      }

      // Now update the parent (trigger) submission's cross-reference field
      // to include all new child records' submission_ref_ids
      const autoLinkBack = config.autoLinkBack !== false; // default true
      if (autoLinkBack && triggerSubmissionId && createdRecords.length > 0) {
        // Fetch current parent submission data
        const { data: parentSubmission, error: fetchError } = await engineDb()
          .from('form_submissions')
          .select('submission_data')
          .eq('id', triggerSubmissionId)
          .single();

        if (fetchError || !parentSubmission) {
          console.error('⚠️ Could not fetch parent submission to update cross-reference:', fetchError);
          return {
            success: !assignmentInsertError,
            ...(assignmentInsertError ? { error: `Failed to create some assigned child records: ${assignmentInsertError}` } : {}),
            output: {
              createdCount: createdRecords.length,
              ...(assignment ? { skippedDuplicates: assignment.skippedDuplicates } : {}),
              requestedCount: recordCount,
              childRecords: createdRecords,
              parentUpdated: false,
              warning: 'Child records created but could not update parent cross-reference field'
            },
            actionDetails
          };
        }

        // Get the current value of the cross-reference field
        const currentData = parentSubmission.submission_data || {};
        const currentCrossRefValue = (currentData as any)[config.crossReferenceFieldId];

        // Cross-reference fields typically store an array of submission_ref_ids
        let updatedCrossRefValue: string[];
        if (Array.isArray(currentCrossRefValue)) {
          updatedCrossRefValue = [...currentCrossRefValue];
        } else if (typeof currentCrossRefValue === 'string' && currentCrossRefValue) {
          updatedCrossRefValue = [currentCrossRefValue];
        } else {
          updatedCrossRefValue = [];
        }

        // Add all new submission_ref_ids
        for (const record of createdRecords) {
          if (record.submission_ref_id) {
            updatedCrossRefValue.push(record.submission_ref_id);
          }
        }

        // Update the parent submission with the new cross-reference value
        const updatedData = {
          ...(typeof currentData === 'object' ? currentData : {}),
          [config.crossReferenceFieldId]: updatedCrossRefValue
        };

        const { error: updateError } = await engineDb()
          .from('form_submissions')
          .update({ submission_data: updatedData })
          .eq('id', triggerSubmissionId);

        if (updateError) {
          console.error('⚠️ Error updating parent cross-reference field:', updateError);
          return {
            success: !assignmentInsertError,
            ...(assignmentInsertError ? { error: `Failed to create some assigned child records: ${assignmentInsertError}` } : {}),
            output: {
              createdCount: createdRecords.length,
              ...(assignment ? { skippedDuplicates: assignment.skippedDuplicates } : {}),
              requestedCount: recordCount,
              childRecords: createdRecords,
              parentUpdated: false,
              warning: `Child records created but failed to update parent: ${updateError.message}`
            },
            actionDetails
          };
        }

        console.log(`✅ Parent cross-reference field updated with ${createdRecords.length} new child refs`);

        return {
          success: !assignmentInsertError,
          ...(assignmentInsertError ? { error: `Failed to create some assigned child records: ${assignmentInsertError}` } : {}),
          output: {
            createdCount: createdRecords.length,
            ...(assignment ? { skippedDuplicates: assignment.skippedDuplicates } : {}),
            requestedCount: recordCount,
            childRecords: createdRecords,
            parentSubmissionId: triggerSubmissionId,
            crossReferenceFieldId: config.crossReferenceFieldId,
            crossReferenceValue: updatedCrossRefValue,
            parentUpdated: true,
            linkedAt: new Date().toISOString()
          },
          actionDetails
        };
      }

      // If no trigger submission to update, just return the created children
      return {
        success: true,
        output: {
          createdCount: createdRecords.length,
          requestedCount: recordCount,
          childRecords: createdRecords,
          parentUpdated: false,
          note: 'No parent submission to update'
        },
        actionDetails
      };

    } catch (error) {
      console.error('❌ Error in create linked record action:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        actionDetails
      };
    }
  }

  /**
   * Find an existing child record by Parent→Child field mappings and append
   * it to the parent cross-reference field. Never creates a new child record.
   */
  static async executeLinkExistingRecordAction(context: NodeExecutionContext): Promise<ActionExecutionResult> {
    console.log('🔗 EXECUTING LINK EXISTING RECORD ACTION');
    const config = context.config;
    const actionDetails = {
      actionType: 'link_existing_record',
      crossReferenceFieldId: config.crossReferenceFieldId,
      targetFormId: config.targetFormId,
      timestamp: new Date().toISOString(),
    };

    try {
      if (!config.crossReferenceFieldId) {
        return {
          success: false,
          error: 'Missing cross-reference field selection',
          actionDetails,
        };
      }
      if (!config.targetFormId) {
        return {
          success: false,
          error: 'Missing child (target) form for link existing record',
          actionDetails,
        };
      }

      const linkFilter = getLinkRecordFilter(config);
      if (!linkFilter.conditions?.length) {
        return {
          success: false,
          error: 'Add at least one filter condition to find matching child records',
          actionDetails,
        };
      }

      const triggerSubmissionId = context.submissionId;
      if (!triggerSubmissionId) {
        return {
          success: false,
          error: 'Missing parent submission ID — cannot update cross-reference link',
          actionDetails,
        };
      }

      const triggerSubmissionData = context.triggerData?.submissionData || context.triggerData || {};
      const match = await prepareActionFilter(workflowDb(), linkFilter, config.targetFormId, {
        ...context,
        config: { ...config, actionType: 'link_existing_record' },
        triggerData: { ...context.triggerData, submissionData: triggerSubmissionData },
      });
      const candidates = await loadFormRecords(workflowDb(), config.targetFormId);
      const matches = candidates.filter(match);

      if (!matches.length) {
        return {
          success: true,
          output: {
            linked: false,
            alreadyLinked: false,
            matchedCount: 0,
            message: 'No matching child record found for the selected filters',
            crossReferenceFieldId: config.crossReferenceFieldId,
            targetFormId: config.targetFormId,
          },
          actionDetails,
        };
      }

      const { data: parentSubmission, error: fetchError } = await workflowDb()
        .from('form_submissions')
        .select('submission_data')
        .eq('id', triggerSubmissionId)
        .single();

      if (fetchError || !parentSubmission) {
        return {
          success: false,
          error: `Could not load parent submission to update cross-reference: ${fetchError?.message || 'not found'}`,
          actionDetails,
        };
      }

      const currentData = (parentSubmission.submission_data && typeof parentSubmission.submission_data === 'object')
        ? { ...(parentSubmission.submission_data as Record<string, any>) }
        : {};
      let xrValue = currentData[config.crossReferenceFieldId];
      const linkedRecords: Array<{ id: string; submission_ref_id?: string | null }> = [];
      const alreadyLinkedRecords: Array<{ id: string; submission_ref_id?: string | null }> = [];
      let addedCount = 0;

      for (const match of matches) {
        const result = appendCrossRefLink(
          xrValue,
          { id: match.id, submission_ref_id: match.submission_ref_id },
          config.targetFormId,
        );
        xrValue = result.value;
        if (result.alreadyLinked) {
          alreadyLinkedRecords.push({
            id: match.id,
            submission_ref_id: match.submission_ref_id,
          });
        } else if (result.added) {
          addedCount += 1;
          linkedRecords.push({
            id: match.id,
            submission_ref_id: match.submission_ref_id,
          });
        }
      }

      if (addedCount === 0) {
        return {
          success: true,
          output: {
            linked: false,
            alreadyLinked: true,
            matchedCount: matches.length,
            alreadyLinkedCount: alreadyLinkedRecords.length,
            alreadyLinkedRecords,
            message: 'Matching child record(s) found but already linked — no duplicate created',
            crossReferenceFieldId: config.crossReferenceFieldId,
            targetFormId: config.targetFormId,
            parentUpdated: false,
          },
          actionDetails,
        };
      }

      currentData[config.crossReferenceFieldId] = xrValue;
      const { error: updateError } = await workflowDb()
        .from('form_submissions')
        .update({ submission_data: currentData })
        .eq('id', triggerSubmissionId);

      if (updateError) {
        return {
          success: false,
          error: `Failed to update parent cross-reference: ${updateError.message}`,
          actionDetails,
        };
      }

      return {
        success: true,
        output: {
          linked: true,
          alreadyLinked: alreadyLinkedRecords.length > 0,
          matchedCount: matches.length,
          linkedCount: addedCount,
          linkedRecords,
          alreadyLinkedCount: alreadyLinkedRecords.length,
          alreadyLinkedRecords,
          message: `Linked ${addedCount} existing child record(s) to the parent cross-reference`,
          crossReferenceFieldId: config.crossReferenceFieldId,
          targetFormId: config.targetFormId,
          parentSubmissionId: triggerSubmissionId,
          parentUpdated: true,
          linkedAt: new Date().toISOString(),
        },
        actionDetails,
      };
    } catch (error) {
      console.error('❌ Error in link existing record action:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        actionDetails,
      };
    }
  }

  static async executeUpdateLinkedRecordsAction(context: NodeExecutionContext): Promise<ActionExecutionResult> {
    console.log('🔄 EXECUTING UPDATE LINKED RECORDS ACTION');
    console.log('📋 Context:', JSON.stringify(context, null, 2));

    const config = context.config;
    const actionDetails = {
      actionType: 'update_linked_records',
      crossReferenceFieldId: config.crossReferenceFieldId,
      targetFormId: config.targetFormId,
      timestamp: new Date().toISOString()
    };

    try {
      // Validate configuration
      if (!config.crossReferenceFieldId) {
        return {
          success: false,
          error: 'Missing cross-reference field selection',
          actionDetails
        };
      }

      if (!config.targetFormId) {
        return {
          success: false,
          error: 'Missing target form ID for linked record update',
          actionDetails
        };
      }

      const fieldMappings = Array.isArray(config.fieldMappings) ? config.fieldMappings : [];
      const fieldValues = Array.isArray(config.fieldValues) ? config.fieldValues : [];
      const mode = config.fieldConfigMode || 'field_mapping';
      const useMappings = mode === 'field_mapping' || mode === 'both' || (!config.fieldConfigMode && fieldMappings.length > 0);
      const useValues = mode === 'field_values' || mode === 'both';

      if (fieldMappings.length === 0 && fieldValues.length === 0) {
        return {
          success: false,
          error: 'At least one field mapping or static field value is required',
          actionDetails
        };
      }

      // Get trigger data
      const triggerSubmissionData = context.triggerData?.submissionData || context.triggerData || {};
      const triggerSubmissionId = context.submissionId;

      console.log('📋 Trigger data:', { triggerSubmissionId, fieldMappings: config.fieldMappings });

      // Get the linked record refs from the cross-reference field
      const crossRefValue = triggerSubmissionData[config.crossReferenceFieldId];
      
      if (!crossRefValue) {
        console.log('⚠️ No linked records found in cross-reference field');
        return {
          success: true,
          output: {
            updatedCount: 0,
            message: 'No linked records found in cross-reference field',
            crossReferenceFieldId: config.crossReferenceFieldId
          },
          actionDetails
        };
      }

      // Cross-reference fields store an array of objects with:
      // { id, submission_ref_id, form_id, displayData }
      // We need to extract both the submission_ref_id AND the form_id
      interface LinkedRecord {
        refId: string;
        formId: string;
      }
      
      let linkedRecords: LinkedRecord[] = [];
      
      if (Array.isArray(crossRefValue)) {
        linkedRecords = crossRefValue
          .map(v => {
            if (typeof v === 'string') {
              // Just a string ref ID - use config.targetFormId
              return { refId: v, formId: config.targetFormId };
            }
            if (v && typeof v === 'object' && v.submission_ref_id) {
              // Object with form_id - use the form_id from the value
              return { 
                refId: v.submission_ref_id, 
                formId: v.form_id || config.targetFormId 
              };
            }
            return null;
          })
          .filter((v): v is LinkedRecord => v !== null && v.refId !== '');
      } else if (typeof crossRefValue === 'object' && crossRefValue?.submission_ref_id) {
        linkedRecords = [{
          refId: crossRefValue.submission_ref_id,
          formId: crossRefValue.form_id || config.targetFormId
        }];
      } else if (typeof crossRefValue === 'string' && crossRefValue) {
        linkedRecords = [{ refId: crossRefValue, formId: config.targetFormId }];
      }

      console.log('📋 Extracted linked records:', linkedRecords, 'from cross-ref value:', crossRefValue);

      if (linkedRecords.length === 0) {
        return {
          success: true,
          output: {
            updatedCount: 0,
            message: 'No valid linked record references found',
            crossReferenceFieldId: config.crossReferenceFieldId,
            rawCrossRefValue: crossRefValue
          },
          actionDetails
        };
      }

      console.log(`📋 Found ${linkedRecords.length} linked records:`, linkedRecords);

      // Evaluate filters against the child records before applying any updates.
      const filter = config.linkedRecordFilter;
      const hasFilter = Boolean(filter && (filter.conditions?.length || filter.logic?.trim()));
      let parentRef: string | undefined;
      if (hasFilter && (filter.conditions || []).some((c: WorkflowFilterCondition) =>
        c.valueType === 'parent' && c.parentField === '__ref' &&
        c.operator !== 'is_empty' && c.operator !== 'is_not_empty')) {
        const { data: parent, error: parentError } = await engineDb()
          .from('form_submissions').select('submission_ref_id')
          .eq('id', triggerSubmissionId).maybeSingle();
        if (parentError || !parent) {
          throw new Error(parentError?.message || 'Could not load the parent record for the child record filter.');
        }
        parentRef = parent.submission_ref_id;
      }
      const filterIdentity = hasFilter && filterNeedsContext(filter)
        ? await loadFilterIdentity(engineDb(), filter, context)
        : {};
      const matchesFilter = compileLinkedRecordFilter(filter, triggerSubmissionData, {
        ...filterIdentity,
        id: triggerSubmissionId,
        submission_ref_id: parentRef || filterIdentity.submission_ref_id,
      });

      if (hasFilter) {
        const { data: targetFields, error: fieldsError } = await engineDb()
          .from('form_fields').select('id').eq('form_id', config.targetFormId);
        if (fieldsError) throw new Error(`Failed to load child record filter fields: ${fieldsError.message}`);
        const allowed = new Set([
          ...(targetFields || []).map((field: { id: string }) => field.id),
          '__id', '__ref', '__approval', '__submitted_at', '__submitted_by',
        ]);
        for (const condition of filter.conditions || []) {
          if (!allowed.has(condition.field)) {
            throw new Error('A filter field was not found in the target form. Select the child record filters again.');
          }
        }
      }
      const recordsToUpdate: LinkedRecord[] = linkedRecords;

      // Build the update data from field mappings
      const updateData: Record<string, any> = {};
      if (useMappings) {
        for (const mapping of fieldMappings) {
          if (mapping.sourceFieldId && mapping.targetFieldId) {
            const sourceValue = triggerSubmissionData[mapping.sourceFieldId];
            if (sourceValue !== undefined) {
              updateData[mapping.targetFieldId] = sourceValue;
            }
          }
        }
      }
      if (useValues) {
        for (const fv of fieldValues) {
          if (!fv?.fieldId) continue;
          let value: any = undefined;
          if (fv.valueType === 'static') {
            value = fv.staticValue;
          } else if (fv.valueType === 'dynamic') {
            const dynamicPath = fv.dynamicValuePath;
            if (dynamicPath && dynamicPath in triggerSubmissionData) {
              value = triggerSubmissionData[dynamicPath];
            }
          }
          if (value !== undefined) {
            updateData[fv.fieldId] = value;
          }
        }
      }

      console.log('📝 Update data:', updateData);

      if (Object.keys(updateData).length === 0) {
        return {
          success: false,
          error: 'No valid field mappings or static values resulted in update data',
          actionDetails
        };
      }

      // Find and update the linked submissions
      const updatedRecordsList: Array<{ id: string; submission_ref_id: string }> = [];
      const errors: string[] = [];
      let skippedCount = 0;

      const refIds = [...new Set(recordsToUpdate.map((r) => r.refId))];
      const formIds = [...new Set(recordsToUpdate.map((r) => r.formId))];

      const { data: linkedSubmissions, error: linkedError } = await engineDb()
        .from('form_submissions')
        .select('id, submission_ref_id, submission_data, form_id, approval_status, submitted_at, submitted_by')
        .in('submission_ref_id', refIds)
        .in('form_id', formIds);

      if (linkedError) {
        throw new Error(`Failed to load linked child records: ${linkedError.message}`);
      }

      const submissionMap = new Map(
        (linkedSubmissions || []).map((s) => [`${s.form_id}:${s.submission_ref_id}`, s]),
      );

      for (const linkedRec of recordsToUpdate) {
        const targetFormId = linkedRec.formId;
        const linkedSubmission = submissionMap.get(`${targetFormId}:${linkedRec.refId}`);

        if (!linkedSubmission) {
          errors.push(`Submission ${linkedRec.refId} not found in form ${targetFormId}`);
          continue;
        }

        if (hasFilter && (linkedSubmission.form_id !== config.targetFormId || !matchesFilter(linkedSubmission))) {
          skippedCount++;
          continue;
        }

        // Merge update data with existing submission data
        const currentData = linkedSubmission.submission_data || {};
        const mergedData = {
          ...(typeof currentData === 'object' ? currentData : {}),
          ...updateData
        };

        // Update the submission
        const { data: updatedRows, error: updateError } = await engineDb()
          .from('form_submissions')
          .update({ submission_data: mergedData })
          .eq('id', linkedSubmission.id)
          .select('id');

        if (updateError) {
          console.error(`❌ Error updating submission ${linkedSubmission.id}:`, updateError);
          errors.push(`Failed to update ${linkedRec.refId}: ${updateError.message}`);
          continue;
        }

        if (!updatedRows || updatedRows.length === 0) {
          console.warn(`⚠️ Update returned 0 rows for ${linkedRec.refId} — record not writable by current user (RLS) or no longer exists.`);
          errors.push(`Could not update ${linkedRec.refId} (0 rows affected)`);
          continue;
        }

        console.log(`✅ Updated linked record: ${linkedSubmission.submission_ref_id}`);
        updatedRecordsList.push({
          id: linkedSubmission.id,
          submission_ref_id: linkedSubmission.submission_ref_id || linkedRec.refId
        });
      }

      if (updatedRecordsList.length === 0 && errors.length > 0) {
        return {
          success: false,
          error: `Failed to update any linked records: ${errors.join(', ')}`,
          actionDetails
        };
      }

      return {
        success: true,
        output: {
          updatedCount: updatedRecordsList.length,
          requestedCount: recordsToUpdate.length - skippedCount,
          skippedCount,
          updatedRecords: updatedRecordsList,
          fieldMappingsApplied: fieldMappings.length,
          fieldValuesApplied: fieldValues.length,
          errors: errors.length > 0 ? errors : undefined,
          updatedAt: new Date().toISOString()
        },
        actionDetails
      };

    } catch (error) {
      console.error('❌ Error in update linked records action:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        actionDetails
      };
    }
  }

  static async executeCreateCombinationRecordsAction(context: NodeExecutionContext): Promise<ActionExecutionResult> {
    console.log('🔗✨ EXECUTING CREATE COMBINATION RECORDS ACTION');
    console.log('📋 Context:', JSON.stringify(context, null, 2));

    const config = { ...context.config };
    const combinationMode = config.combinationMode || 'single';
    // Match the enabled-by-default setting shown in Workflow Designer.
    const preventDuplicates = config.preventDuplicates !== false;
    const actionDetails = {
      actionType: 'create_combination_records',
      combinationMode,
      sourceCrossRefFieldId: config.sourceCrossRefFieldId,
      secondSourceCrossRefFieldId: config.secondSourceCrossRefFieldId,
      targetFormId: config.targetFormId,
      timestamp: new Date().toISOString()
    };

    try {
      // Validate configuration
      if (!config.sourceCrossRefFieldId) {
        return {
          success: false,
          error: 'Missing first source cross-reference field selection',
          actionDetails
        };
      }

      if (combinationMode === 'dual' && !config.secondSourceCrossRefFieldId) {
        return {
          success: false,
          error: 'Missing second source cross-reference field for dual mode',
          actionDetails
        };
      }

      if (!config.targetFormId) {
        return {
          success: false,
          error: 'Missing target form ID',
          actionDetails
        };
      }

      // Resolve linked form IDs from XR field custom_config when missing
      // (nested crossRefConfig.targetFormId is often not flattened into config)
      if (!config.sourceLinkedFormId && config.sourceCrossRefFieldId) {
        const resolved = await this.resolveLinkedFormFromCrossRefField(config.sourceCrossRefFieldId);
        if (resolved.targetFormId) {
          config.sourceLinkedFormId = resolved.targetFormId;
          config.sourceLinkedFormName = resolved.targetFormName || config.sourceLinkedFormName;
          console.log('✅ Resolved sourceLinkedFormId at runtime:', config.sourceLinkedFormId);
        }
      }
      if (
        combinationMode === 'dual'
        && !config.secondSourceLinkedFormId
        && config.secondSourceCrossRefFieldId
      ) {
        const resolved = await this.resolveLinkedFormFromCrossRefField(config.secondSourceCrossRefFieldId);
        if (resolved.targetFormId) {
          config.secondSourceLinkedFormId = resolved.targetFormId;
          config.secondSourceLinkedFormName = resolved.targetFormName || config.secondSourceLinkedFormName;
          console.log('✅ Resolved secondSourceLinkedFormId at runtime:', config.secondSourceLinkedFormId);
        }
      }

      // Get trigger data
      const triggerSubmissionData = context.triggerData?.submissionData
        || context.triggerData?.submission_data
        || context.triggerData
        || {};
      const triggerSubmissionId = context.submissionId;

      // Fetch the trigger submission's submission_ref_id
      const { data: triggerSubmission, error: triggerFetchError } = await engineDb()
        .from('form_submissions')
        .select('id, submission_ref_id')
        .eq('id', triggerSubmissionId)
        .single();

      if (triggerFetchError || !triggerSubmission) {
        return {
          success: false,
          error: `Failed to fetch trigger submission: ${triggerFetchError?.message}`,
          actionDetails
        };
      }

      console.log('📋 Trigger submission:', triggerSubmission);

      // === EXTRACT LINKED RECORDS FROM FIRST SOURCE ===
      interface LinkedRecord {
        refId: string;
        formId: string;
      }
      
      const extractLinkedRecords = (crossRefValue: any, defaultFormId: string): LinkedRecord[] => {
        if (!crossRefValue) return [];
        
        if (Array.isArray(crossRefValue)) {
          return crossRefValue
            .map(v => {
              if (typeof v === 'string') return { refId: v, formId: defaultFormId };
              if (v && typeof v === 'object') {
                const refId = v.submission_ref_id || v.submissionRefId || v.ref_id || v.refId || v.id;
                if (refId) {
                  return { refId: String(refId), formId: v.form_id || v.formId || defaultFormId };
                }
              }
              return null;
            })
            .filter((v): v is LinkedRecord => v !== null && !!v.refId);
        } else if (typeof crossRefValue === 'string') {
          return [{ refId: crossRefValue, formId: defaultFormId }];
        } else if (crossRefValue && typeof crossRefValue === 'object') {
          const refId = crossRefValue.submission_ref_id
            || crossRefValue.submissionRefId
            || crossRefValue.ref_id
            || crossRefValue.refId
            || crossRefValue.id;
          if (refId) {
            return [{
              refId: String(refId),
              formId: crossRefValue.form_id || crossRefValue.formId || defaultFormId,
            }];
          }
        }
        return [];
      };

      let firstSourceRecords = extractLinkedRecords(
        triggerSubmissionData[config.sourceCrossRefFieldId],
        config.sourceLinkedFormId
      );
      
      console.log(`📋 First source: ${firstSourceRecords.length} linked records`);

      if (firstSourceRecords.length === 0) {
        return {
          success: true,
          output: {
            createdCount: 0,
            message: 'No linked records found in first source cross-reference field'
          },
          actionDetails
        };
      }

      // === EXTRACT LINKED RECORDS FROM SECOND SOURCE (DUAL MODE) ===
      let secondSourceRecords: LinkedRecord[] = [];
      if (combinationMode === 'dual') {
        secondSourceRecords = extractLinkedRecords(
          triggerSubmissionData[config.secondSourceCrossRefFieldId],
          config.secondSourceLinkedFormId
        );
        console.log(`📋 Second source: ${secondSourceRecords.length} linked records`);
        
        if (secondSourceRecords.length === 0) {
          return {
            success: true,
            output: {
              createdCount: 0,
              message: 'No linked records found in second source cross-reference field'
            },
            actionDetails
          };
        }
      }

      // Filter each source before building combinations or creating records.
      const filterContext = {
        ...context,
        triggerData: { ...context.triggerData, submissionData: triggerSubmissionData },
      };
      firstSourceRecords = await filterSourceRecords(
        engineDb(), firstSourceRecords, config.sourceRecordFilter, config.sourceLinkedFormId, filterContext,
      );
      if (combinationMode === 'dual') {
        secondSourceRecords = await filterSourceRecords(
          engineDb(), secondSourceRecords, config.secondSourceRecordFilter, config.secondSourceLinkedFormId, filterContext,
        );
      }
      if (firstSourceRecords.length === 0 || (combinationMode === 'dual' && secondSourceRecords.length === 0)) {
        return {
          success: true,
          output: { createdCount: 0, message: 'No source records match the selected filters' },
          actionDetails,
        };
      }

      // Determine submitter
      let submittedBy: string | null = null;
      if (config.setSubmittedBy === 'trigger_submitter' || !config.setSubmittedBy) {
        submittedBy = context.submitterId || null;
      } else if (config.setSubmittedBy === 'specific_user' && config.specificSubmitterId) {
        submittedBy = config.specificSubmitterId;
      }

      const initialStatus = config.initialStatus || 'pending';

      // === BUILD COMBINATIONS (Cartesian Product for dual mode) ===
      interface CombinationPair {
        first: LinkedRecord;
        second?: LinkedRecord;
      }

      let combinations: CombinationPair[] = [];
      
      if (combinationMode === 'dual') {
        // Cartesian product: first × second
        for (const first of firstSourceRecords) {
          for (const second of secondSourceRecords) {
            combinations.push({ first, second });
          }
        }
        console.log(`📋 Cartesian product: ${combinations.length} combinations`);
      } else {
        // Single mode: just iterate first source
        combinations = firstSourceRecords.map(first => ({ first }));
      }

      const assignment = await RecordAssignment.load(context);
      interface AssignedCombination extends CombinationPair {
        assignment?: Assignment;
      }
      let assignedCombinations: AssignedCombination[] = combinations;
      if (assignment) {
        assignedCombinations = [];
        for (const baseCombo of combinations) {
          for (const item of await assignment.resolve(baseCombo)) {
            assignedCombinations.push({ ...baseCombo, assignment: item });
            if (assignedCombinations.length > 1000) {
              throw new Error('This action would create more than 1,000 assigned records. Reduce the number of users or linked records.');
            }
          }
        }
        if (assignedCombinations.length === 0) {
          return {
            success: true,
            output: { createdCount: 0, requestedCount: 0, message: 'No users or groups were selected for assignment.' },
            actionDetails
          };
        }
        await assignment.prepare(assignedCombinations.map(c => ({ assignment: c.assignment, combination: c })));
      }

      // === CHECK FOR DUPLICATES ===
      let existingCombinations: Set<string> = new Set();
      if (!assignment && preventDuplicates && config.targetLinkFields && config.targetLinkFields.length > 0) {
        console.log('🔍 Checking for existing combinations...');

        let offset = 0;
        const pageSize = 500;

        // Read stored cross-reference values directly so all supported formats
        // are recognized, including before the database migration is applied.
        while (true) {
          const { data: page, error: pageError } = await engineDb()
            .from('form_submissions')
            .select('submission_data')
            .eq('form_id', config.targetFormId)
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);

          if (pageError) {
            throw new Error(`Failed to check existing combination records: ${pageError.message}`);
          }
          if (!page?.length) break;

          for (const record of page) {
            const data = (record.submission_data || {}) as Record<string, any>;
            const keyParts: string[] = [];
            for (const linkField of config.targetLinkFields) {
              const refId = this.extractSubmissionRefId(data[linkField.targetFieldId]);
              if (refId) keyParts.push(refId);
            }
            if (keyParts.length > 0) {
              existingCombinations.add(keyParts.sort().join('|'));
            }
          }

          // Continue until empty in case the API returns fewer rows than requested.
          offset += page.length;
        }

        console.log(`📋 Found ${existingCombinations.size} existing combinations`);
      }

      // === PRE-FETCH LINKED RECORDS DATA FOR FIELD MAPPINGS ===
      const linkedRecordsDataMap: Map<string, Record<string, any>> = new Map();
      
      const allRefIds = [
        ...firstSourceRecords.map(r => r.refId),
        ...secondSourceRecords.map(r => r.refId)
      ];
      
      if (allRefIds.length > 0 && (
        (config.linkedFormFieldMappings && config.linkedFormFieldMappings.length > 0) ||
        (config.secondLinkedFormFieldMappings && config.secondLinkedFormFieldMappings.length > 0)
      )) {
        console.log('📋 Fetching linked records data for field mappings...');
        
        const { data: linkedSubmissions } = await engineDb()
          .from('form_submissions')
          .select('submission_ref_id, submission_data')
          .in('submission_ref_id', allRefIds);
        
        if (linkedSubmissions) {
          for (const sub of linkedSubmissions) {
            if (sub.submission_ref_id) {
              linkedRecordsDataMap.set(sub.submission_ref_id, sub.submission_data as Record<string, any>);
            }
          }
        }
        console.log(`📋 Fetched data for ${linkedRecordsDataMap.size} linked records`);
      }

      // === CREATE COMBINATION RECORDS ===
      let assignmentInsertError: string | null = null;
      const createdRecords: Array<{ id: string; submission_ref_id: string; firstRefId: string; secondRefId?: string }> = [];
      const skippedDuplicates: string[] = [];

      for (const combo of assignedCombinations) {
        // Build combination key for duplicate check
        const keyParts = [combo.first.refId];
        if (combo.second) keyParts.push(combo.second.refId);
        const combinationKey = keyParts.sort().join('|');

        let assignedRecordId: string | null = null;
        if (assignment) {
          assignedRecordId = assignment.reserve(combo.assignment, combo);
          if (!assignedRecordId) {
            skippedDuplicates.push(combinationKey);
            continue;
          }
        }

        if (!assignment && preventDuplicates && existingCombinations.has(combinationKey)) {
          console.log(`⏭️ Skipping duplicate combination: ${combinationKey}`);
          skippedDuplicates.push(combinationKey);
          continue;
        }

        // Build submission data for the new combination record
        const combinationSubmissionData: Record<string, any> = {};

      // === APPLY TARGET LINK FIELDS ===
        if (config.targetLinkFields && config.targetLinkFields.length > 0) {
          for (const linkField of config.targetLinkFields) {
            // Skip if targetFieldId is not configured
            if (!linkField.targetFieldId) {
              console.log('⚠️ Skipping target link field with empty targetFieldId');
              continue;
            }
            const sourceRecord = linkField.linkTo === 'second_source' ? combo.second : combo.first;
            if (sourceRecord) {
              combinationSubmissionData[linkField.targetFieldId] = [{
                submission_ref_id: sourceRecord.refId,
                form_id: sourceRecord.formId
              }];
            }
          }
        }

        // === APPLY FIELD MAPPINGS FROM TRIGGER FORM ===
        if (config.fieldMappings && config.fieldMappings.length > 0) {
          for (const mapping of config.fieldMappings) {
            if (mapping.sourceFieldId && mapping.targetFieldId) {
              const sourceValue = triggerSubmissionData[mapping.sourceFieldId];
              if (sourceValue !== undefined && sourceValue !== null && sourceValue !== '') {
                combinationSubmissionData[mapping.targetFieldId] = sourceValue;
              }
            }
          }
        }

        // === APPLY FIELD MAPPINGS FROM FIRST LINKED FORM ===
        // Filter out incomplete mappings first
        const validLinkedFormMappings = (config.linkedFormFieldMappings || []).filter(
          m => m.sourceFieldId && m.targetFieldId
        );
        if (validLinkedFormMappings.length > 0) {
          const linkedRecordData = linkedRecordsDataMap.get(combo.first.refId);
          if (linkedRecordData) {
            for (const mapping of validLinkedFormMappings) {
              const sourceValue = linkedRecordData[mapping.sourceFieldId];
              if (sourceValue !== undefined && sourceValue !== null && sourceValue !== '') {
                combinationSubmissionData[mapping.targetFieldId] = sourceValue;
              }
            }
          }
        }

        // === APPLY FIELD MAPPINGS FROM SECOND LINKED FORM (DUAL MODE) ===
        if (combinationMode === 'dual' && combo.second && config.secondLinkedFormFieldMappings && config.secondLinkedFormFieldMappings.length > 0) {
          const secondLinkedRecordData = linkedRecordsDataMap.get(combo.second.refId);
          if (secondLinkedRecordData) {
            for (const mapping of config.secondLinkedFormFieldMappings) {
              if (mapping.sourceFieldId && mapping.targetFieldId) {
                const sourceValue = secondLinkedRecordData[mapping.sourceFieldId];
                if (sourceValue !== undefined && sourceValue !== null && sourceValue !== '') {
                  combinationSubmissionData[mapping.targetFieldId] = sourceValue;
                }
              }
            }
          }
        }

        console.log('📝 Creating combination record:', {
          firstRef: combo.first.refId,
          secondRef: combo.second?.refId,
          data: combinationSubmissionData
        });

        const { data: newSubmission, error: createError } = await engineDb()
          .from('form_submissions')
          .insert({
            ...(assignment ? { id: assignedRecordId } : {}),
            form_id: config.targetFormId,
            ...(assignment
              ? assignment.apply(combinationSubmissionData, combo.assignment, submittedBy)
              : { submission_data: combinationSubmissionData, submitted_by: submittedBy }),
            approval_status: initialStatus
          })
          .select('id, submission_ref_id')
          .single();

        if (createError || !newSubmission) {
          console.error('❌ Error creating combination record:', createError);
          if (assignment) assignmentInsertError = createError?.message || 'Failed to create assigned record';
          continue;
        }

        console.log('✅ Combination record created:', newSubmission);
        createdRecords.push({
          id: newSubmission.id,
          submission_ref_id: newSubmission.submission_ref_id || '',
          firstRefId: combo.first.refId,
          secondRefId: combo.second?.refId
        });

        // Add to existing combinations set to prevent duplicates within same execution
        if (preventDuplicates) {
          existingCombinations.add(combinationKey);
        }
      }

      if (createdRecords.length === 0 && skippedDuplicates.length === 0) {
        return {
          success: false,
          error: 'Failed to create any combination records',
          actionDetails
        };
      }

      console.log(`✅ Successfully created ${createdRecords.length} combination records`);
      if (skippedDuplicates.length > 0) {
        console.log(`⏭️ Skipped ${skippedDuplicates.length} duplicates`);
      }

      // Auto-link created records back to trigger form's cross-ref field if configured
      if (config.updateTriggerCrossRefFieldId && createdRecords.length > 0 && triggerSubmissionId) {
        console.log('🔗 Updating trigger form cross-ref field with created records...');
        
        const newCrossRefValues = createdRecords.map(record => ({
          submission_ref_id: record.submission_ref_id,
          form_id: config.targetFormId
        }));

        const { data: currentTriggerSubmission, error: fetchTriggerError } = await engineDb()
          .from('form_submissions')
          .select('submission_data')
          .eq('id', triggerSubmissionId)
          .single();

        if (fetchTriggerError || !currentTriggerSubmission) {
          console.error('⚠️ Could not fetch trigger submission to update cross-ref:', fetchTriggerError);
        } else {
          const currentData = currentTriggerSubmission.submission_data || {};
          const existingCrossRefValue = (currentData as any)[config.updateTriggerCrossRefFieldId] || [];
          
          let mergedCrossRefValues: any[] = [];
          if (Array.isArray(existingCrossRefValue)) {
            mergedCrossRefValues = [...existingCrossRefValue];
          } else if (existingCrossRefValue && typeof existingCrossRefValue === 'object') {
            mergedCrossRefValues = [existingCrossRefValue];
          }
          
          const existingRefIds = new Set(mergedCrossRefValues.map(v => 
            typeof v === 'string' ? v : v.submission_ref_id
          ));
          
          for (const newVal of newCrossRefValues) {
            if (!existingRefIds.has(newVal.submission_ref_id)) {
              mergedCrossRefValues.push(newVal);
            }
          }

          const updatedData = {
            ...(typeof currentData === 'object' ? currentData : {}),
            [config.updateTriggerCrossRefFieldId]: mergedCrossRefValues
          };

          const { error: updateTriggerError } = await engineDb()
            .from('form_submissions')
            .update({ submission_data: updatedData })
            .eq('id', triggerSubmissionId);

          if (updateTriggerError) {
            console.error('⚠️ Error updating trigger cross-ref field:', updateTriggerError);
          } else {
            console.log(`✅ Updated trigger form cross-ref field with ${newCrossRefValues.length} new records`);
          }
        }
      }

      return {
        success: !assignmentInsertError,
        ...(assignmentInsertError ? { error: `Failed to create some assigned records: ${assignmentInsertError}` } : {}),
        output: {
          createdCount: createdRecords.length,
          requestedCount: assignedCombinations.length,
          skippedDuplicates: skippedDuplicates.length,
          createdRecords,
          combinationMode,
          targetFormId: config.targetFormId,
          triggerSubmissionRefId: triggerSubmission.submission_ref_id,
          updatedTriggerCrossRef: config.updateTriggerCrossRefFieldId ? true : false,
          createdAt: new Date().toISOString()
        },
        actionDetails
      };

    } catch (error) {
      console.error('❌ Error in create combination records action:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        actionDetails
      };
    }
  }

  // Helper to extract submission_ref_id from various cross-reference value formats
  private static extractSubmissionRefId(value: any): string | null {
    if (!value) return null;
    
    if (typeof value === 'string') return value;
    
    if (Array.isArray(value)) {
      const first = value[0];
      if (typeof first === 'string') return first;
      if (first && typeof first === 'object') {
        return first.submission_ref_id || first.submissionRefId || first.ref_id || first.refId || first.id || null;
      }
    }
    
    if (typeof value === 'object') {
      return value.submission_ref_id || value.submissionRefId || value.ref_id || value.refId || value.id || null;
    }
    
    return null;
  }

  /** Resolve linked/target form id from a cross-ref field's custom_config (incl. nested crossRefConfig). */
  private static async resolveLinkedFormFromCrossRefField(fieldId: string): Promise<{
    targetFormId?: string;
    targetFormName?: string;
  }> {
    try {
      const { data, error } = await engineDb()
        .from('form_fields')
        .select('custom_config, field_type')
        .eq('id', fieldId)
        .maybeSingle();
      if (error || !data) return {};

      let cfg: Record<string, any> = {};
      const raw = data.custom_config;
      if (typeof raw === 'string') {
        try { cfg = JSON.parse(raw) || {}; } catch { cfg = {}; }
      } else if (raw && typeof raw === 'object') {
        cfg = raw as Record<string, any>;
      }
      const nested = cfg.crossRefConfig || cfg.cross_ref_config || cfg;
      const isChildRef = String(data.field_type || '').toLowerCase() === 'child-cross-reference';
      const targetFormId = String(
        nested?.targetFormId
          || nested?.target_form_id
          || cfg.targetFormId
          || cfg.target_form_id
          || (isChildRef
            ? (nested?.parentFormId || nested?.parent_form_id || cfg.parentFormId || cfg.parent_form_id)
            : '')
          || '',
      ).trim() || undefined;
      const targetFormName = String(
        nested?.targetFormName
          || nested?.target_form_name
          || cfg.targetFormName
          || cfg.target_form_name
          || (isChildRef
            ? (nested?.parentFormName || nested?.parent_form_name || cfg.parentFormName || cfg.parent_form_name)
            : '')
          || '',
      ).trim() || undefined;
      return { targetFormId, targetFormName };
    } catch (e) {
      console.warn('⚠️ Failed to resolve linked form from cross-ref field:', e);
      return {};
    }
  }
}
