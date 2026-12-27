import { backend as supabase } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { ActionExecutors } from './workflow/actionExecutors';
import { RecordActionExecutors } from './workflow/recordActionExecutors';

export interface NodeExecutionContext {
  executionId: string;
  workflowId: string;
  nodeId: string;
  config: any;
  triggerData: any;
  submissionId?: string;
  submitterId?: string;
}

export interface NodeExecutionResult {
  success: boolean;
  output?: any;
  error?: string;
  nextNodeIds?: string[];
}

export class NodeActions {
  static async executeStartNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
    console.log('🚀 Executing start node:', context.nodeId);
    
    try {
      const output = {
        message: 'Workflow started successfully',
        triggerData: context.triggerData,
        startedAt: new Date().toISOString()
      };

      const nextNodeIds = await this.getNextNodes(context.workflowId, context.nodeId);

      return {
        success: true,
        output,
        nextNodeIds
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Start node execution failed'
      };
    }
  }

  static async executeActionNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
    console.log('🎯 EXECUTING ACTION NODE:', context.nodeId);
    console.log('📋 Full action node context:', {
      executionId: context.executionId,
      workflowId: context.workflowId,
      nodeId: context.nodeId,
      config: JSON.stringify(context.config, null, 2),
      submissionId: context.submissionId,
      submitterId: context.submitterId,
      triggerDataKeys: Object.keys(context.triggerData || {})
    });
    
    try {
      const config = context.config;
      
      // Enhanced action type detection with multiple fallbacks
      let actionType = config.actionType || 
                      config.action_type || 
                      config.type ||
                      (config.data && config.data.actionType);

      console.log('🔧 ACTION TYPE DETECTION:', {
        fromConfig: config.actionType,
        fromConfigSnake: config.action_type,
        fromType: config.type,
        fromData: config.data?.actionType,
        finalActionType: actionType,
        configKeys: Object.keys(config)
      });

      if (!actionType) {
        console.error('❌ NO ACTION TYPE FOUND IN CONFIG');
        console.error('📋 Available config keys:', Object.keys(config));
        console.error('📋 Full config:', JSON.stringify(config, null, 2));
        
        return {
          success: false,
          error: 'No action type specified in node configuration',
          nextNodeIds: await this.getNextNodes(context.workflowId, context.nodeId)
        };
      }

      console.log('🔧 PROCESSING ACTION TYPE:', actionType);

      let actionResult: any;
      const actionStartTime = Date.now();

      // Execute the specific action using the new action executors
      switch (actionType) {
        case 'send_notification':
          console.log('🔔 EXECUTING SEND_NOTIFICATION ACTION');
          actionResult = await ActionExecutors.executeSendNotificationAction(context);
          break;
        case 'change_field_value':
          console.log('🔧 EXECUTING CHANGE_FIELD_VALUE ACTION');
          actionResult = await RecordActionExecutors.executeChangeFieldValueAction(context);
          break;
        case 'create_record':
          console.log('➕ EXECUTING CREATE_RECORD ACTION');
          actionResult = await RecordActionExecutors.executeCreateRecordAction(context);
          break;
        case 'create_linked_record':
          console.log('🔗 EXECUTING CREATE_LINKED_RECORD ACTION');
          actionResult = await RecordActionExecutors.executeCreateLinkedRecordAction(context);
          break;
        case 'link_existing_record':
          console.log('🔗 EXECUTING LINK_EXISTING_RECORD ACTION');
          actionResult = await RecordActionExecutors.executeLinkExistingRecordAction(context);
          break;
        case 'update_linked_records':
          console.log('🔄 EXECUTING UPDATE_LINKED_RECORDS ACTION');
          actionResult = await RecordActionExecutors.executeUpdateLinkedRecordsAction(context);
          break;
        case 'create_combination_records':
          console.log('🔗✨ EXECUTING CREATE_COMBINATION_RECORDS ACTION');
          actionResult = await RecordActionExecutors.executeCreateCombinationRecordsAction(context);
          break;
        default:
          console.error(`❌ UNKNOWN ACTION TYPE: ${actionType}`);
          return {
            success: false,
            error: `Unknown action type: ${actionType}`,
            nextNodeIds: await this.getNextNodes(context.workflowId, context.nodeId)
          };
      }

      const actionEndTime = Date.now();
      const actionDuration = actionEndTime - actionStartTime;

      console.log('📊 ACTION EXECUTION COMPLETED:', { 
        actionType, 
        success: actionResult.success,
        duration: `${actionDuration}ms`,
        output: actionResult.output,
        error: actionResult.error
      });

      // Log the action details for debugging
      if (actionResult.actionDetails) {
        console.log('📝 ACTION DETAILS:', JSON.stringify(actionResult.actionDetails, null, 2));
      }

      const nextNodeIds = await this.getNextNodes(context.workflowId, context.nodeId);

      return {
        success: actionResult.success,
        output: actionResult.output || {
          actionType,
          result: actionResult.success ? 'completed' : 'failed',
          duration: actionDuration
        },
        nextNodeIds,
        error: actionResult.error
      };
    } catch (error) {
      console.error('❌ ACTION NODE EXECUTION FAILED:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Action execution failed',
        nextNodeIds: await this.getNextNodes(context.workflowId, context.nodeId)
      };
    }
  }

  private static async executeUpdateFormStatusAction(context: NodeExecutionContext) {
    console.log('🔄 Executing update form status action');
    
    try {
      const config = context.config;
      const { data, error } = await supabase
        .from('forms')
        .update({ status: config.newStatus })
        .eq('id', config.targetFormId)
        .select();

      if (error) throw error;

      const result = {
        success: true,
        updatedForm: data?.[0],
        message: `Form ${config.targetFormName} status updated to ${config.newStatus}`
      };

      const output = {
        actionType: 'update_form_status',
        targetFormId: config.targetFormId,
        newStatus: config.newStatus
      };

      return { output, result };
    } catch (error) {
      const result = {
        success: false,
        error: error instanceof Error ? error.message : 'Form status update failed'
      };

      return { 
        output: { actionType: 'update_form_status', result: 'failed' }, 
        result 
      };
    }
  }

  private static async executeSendNotificationAction(context: NodeExecutionContext) {
    console.log('🔔 Executing send notification action');
    
    try {
      const config = context.config;
      const notificationConfig = config.notificationConfig || {};

      if (notificationConfig.type === 'in_app' || !notificationConfig.type) {
        await this.sendInAppNotification(
          context.submitterId || context.triggerData.submittedBy,
          notificationConfig.message || 'Workflow notification',
          notificationConfig.subject || 'Workflow Update'
        );
      }

      const result = {
        success: true,
        notificationType: notificationConfig.type,
        recipient: context.triggerData.userEmail,
        message: 'Notification sent successfully'
      };

      const output = {
        actionType: 'send_notification',
        notificationType: notificationConfig.type,
        sent: true
      };

      return { output, result };
    } catch (error) {
      const result = {
        success: false,
        error: error instanceof Error ? error.message : 'Notification sending failed'
      };

      return { 
        output: { actionType: 'send_notification', result: 'failed' }, 
        result 
      };
    }
  }

  static async executeNotificationNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
    console.log('🔔 Executing notification node:', context.nodeId);
    
    try {
      const config = context.config;
      const notificationConfig = config.notificationConfig || {};

      if (notificationConfig.type === 'in_app' || !notificationConfig.type) {
        await this.sendInAppNotification(
          context.submitterId || context.triggerData.submittedBy,
          notificationConfig.message || 'Workflow notification',
          notificationConfig.subject || 'Workflow Update'
        );
      }

      const nextNodeIds = await this.getNextNodes(context.workflowId, context.nodeId);

      return {
        success: true,
        output: {
          notificationType: notificationConfig.type,
          recipients: notificationConfig.recipients,
          message: notificationConfig.message
        },
        nextNodeIds
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Notification execution failed'
      };
    }
  }

  static async executeConditionNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
    console.log('🔍 Executing condition node:', context.nodeId);
    
    try {
      const config = context.config;
      const condition = config.condition;

      if (!condition) {
        throw new Error('No condition configured for condition node');
      }

      const conditionMet = this.evaluateCondition(condition, context.triggerData);
      
      const nextNodeIds = await this.getNextNodes(
        context.workflowId, 
        context.nodeId, 
        conditionMet ? 'true' : 'false'
      );

      return {
        success: true,
        output: {
          conditionMet,
          condition,
          evaluatedValue: this.getFieldValue(condition.fieldPath, context.triggerData)
        },
        nextNodeIds
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Condition evaluation failed'
      };
    }
  }

  static async executeWaitNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
    console.log('⏱️ Executing wait node:', context.nodeId);
    console.log('⏱️ Wait node config:', JSON.stringify(context.config, null, 2));
    
    try {
      const config = context.config;
      
      // Calculate the scheduled resume time based on wait configuration
      const scheduledResumeAt = this.calculateResumeTime(config);
      
      if (!scheduledResumeAt) {
        console.log('⚠️ No valid wait configuration or date in past, continuing immediately');
        const nextNodeIds = await this.getNextNodes(context.workflowId, context.nodeId);
        return {
          success: true,
          output: { 
            waited: false, 
            reason: 'No valid wait configuration or date is in the past',
            waitType: config.waitType 
          },
          nextNodeIds
        };
      }

      const waitType = config.waitType || 'duration';
      const waitDetails = {
        waitType,
        scheduledResumeAt: scheduledResumeAt.toISOString(),
        durationValue: config.durationValue,
        durationUnit: config.durationUnit,
        untilDate: config.untilDate,
        eventType: config.eventType
      };

      console.log(`⏳ Scheduling workflow to resume at: ${scheduledResumeAt.toISOString()}`);
      console.log('⏳ Wait details:', waitDetails);

      // Update the workflow execution to 'waiting' status with scheduled resume time
      const { error: updateError, data: updateData } = await supabase
        .from('workflow_executions')
        .update({
          status: 'waiting',
          current_node_id: context.nodeId,
          scheduled_resume_at: scheduledResumeAt.toISOString(),
          wait_node_id: context.nodeId,
          wait_config: {
            ...config,
            scheduledAt: new Date().toISOString(),
            originalConfig: config
          }
        })
        .eq('id', context.executionId)
        .select();

      if (updateError) {
        console.error('❌ Failed to update workflow execution for wait:', updateError);
        throw updateError;
      }

      console.log('✅ Workflow execution updated to waiting:', updateData);

      // Update the existing log entry to 'waiting' status (created by workflowExecutor)
      const { error: logUpdateError } = await supabase
        .from('workflow_instance_logs')
        .update({
          status: 'waiting',
          action_type: waitType,
          action_details: waitDetails,
          input_data: { 
            scheduledResumeAt: scheduledResumeAt.toISOString(),
            waitType,
            config: config
          }
        })
        .eq('execution_id', context.executionId)
        .eq('node_id', context.nodeId)
        .eq('status', 'running');

      if (logUpdateError) {
        console.error('⚠️ Failed to update log entry (may already be updated):', logUpdateError);
      }

      console.log('✅ Workflow paused successfully');
      console.log(`📅 Will resume at: ${scheduledResumeAt.toISOString()}`);
      console.log(`⏰ Current time: ${new Date().toISOString()}`);
      console.log(`⏱️ Wait duration: ${(scheduledResumeAt.getTime() - Date.now()) / 1000} seconds`);

      // Return empty nextNodeIds to stop execution - it will be resumed by the cron job or event
      return {
        success: true,
        output: { 
          waited: true, 
          scheduledResumeAt: scheduledResumeAt.toISOString(),
          waitType: waitType,
          waitDetails,
          message: `Workflow paused until ${scheduledResumeAt.toISOString()}`
        },
        nextNodeIds: [] // Empty to stop execution here
      };
    } catch (error) {
      console.error('❌ Error in wait node execution:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Wait node execution failed',
        nextNodeIds: []
      };
    }
  }

  /**
   * Calculate the resume time based on wait configuration
   */
  private static calculateResumeTime(config: any): Date | null {
    const now = new Date();
    const waitType = config.waitType || 'duration';

    console.log('📅 Calculating resume time for wait type:', waitType, 'config:', config);

    switch (waitType) {
      case 'duration': {
        const duration = parseInt(config.durationValue) || parseInt(config.waitDuration) || 1;
        const unit = config.durationUnit || config.waitUnit || 'minutes';
        
        console.log(`⏱️ Duration wait: ${duration} ${unit}`);
        
        let resumeTime: Date;
        switch (unit) {
          case 'minutes':
            resumeTime = new Date(now.getTime() + duration * 60 * 1000);
            break;
          case 'hours':
            resumeTime = new Date(now.getTime() + duration * 60 * 60 * 1000);
            break;
          case 'days':
            resumeTime = new Date(now.getTime() + duration * 24 * 60 * 60 * 1000);
            break;
          case 'weeks':
            resumeTime = new Date(now.getTime() + duration * 7 * 24 * 60 * 60 * 1000);
            break;
          default:
            resumeTime = new Date(now.getTime() + duration * 60 * 1000);
        }
        console.log(`📅 Duration resume time: ${resumeTime.toISOString()}`);
        return resumeTime;
      }
      
      case 'until_date': {
        const untilDate = config.untilDate;
        if (!untilDate) {
          console.log('⚠️ No untilDate provided in config');
          return null;
        }
        
        // Parse the datetime-local value properly
        const targetDate = new Date(untilDate);
        
        console.log(`📅 Until date: ${untilDate} -> parsed: ${targetDate.toISOString()}`);
        
        if (isNaN(targetDate.getTime())) {
          console.log('⚠️ Invalid date format:', untilDate);
          return null;
        }
        
        // Check if the date is in the future
        if (targetDate <= now) {
          console.log('⚠️ Target date is in the past, continuing immediately');
          return null;
        }
        
        return targetDate;
      }
      
      case 'until_event': {
        // For event-based waiting, we set a very long timeout (365 days)
        // The workflow will be resumed manually when the event occurs
        const eventType = config.eventType || 'manual_trigger';
        console.log(`📅 Event wait: ${eventType} - setting 365 day max timeout`);
        const maxWaitTime = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
        return maxWaitTime;
      }
      
      default:
        console.log('⚠️ Unknown wait type:', waitType);
        return null;
    }
  }

  static async executeEndNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
    console.log('🏁 Executing end node:', context.nodeId);
    
    try {
      return {
        success: true,
        output: {
          message: 'Workflow completed successfully',
          completedAt: new Date().toISOString()
        },
        nextNodeIds: []
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'End node execution failed'
      };
    }
  }

  private static async sendInAppNotification(userId: string, message: string, title: string) {
    if (!userId) return;
    
    console.log('📱 Sending in-app notification:', { userId, title, message });
    
    toast({
      title,
      description: message,
    });
  }

  private static evaluateCondition(condition: any, triggerData: any): boolean {
    const fieldValue = this.getFieldValue(condition.fieldPath, triggerData);
    const expectedValue = condition.value;
    const operator = condition.operator;

    switch (operator) {
      case '==':
        return fieldValue === expectedValue;
      case '!=':
        return fieldValue !== expectedValue;
      case '>':
        return Number(fieldValue) > Number(expectedValue);
      case '<':
        return Number(fieldValue) < Number(expectedValue);
      case '>=':
        return Number(fieldValue) >= Number(expectedValue);
      case '<=':
        return Number(fieldValue) <= Number(expectedValue);
      case 'contains':
        return String(fieldValue).includes(String(expectedValue));
      case 'not_contains':
        return !String(fieldValue).includes(String(expectedValue));
      default:
        return false;
    }
  }

  private static getFieldValue(fieldPath: string, data: any): any {
    const keys = fieldPath.split('.');
    let value = data;
    
    for (const key of keys) {
      if (value && typeof value === 'object' && key in value) {
        value = value[key];
      } else {
        return undefined;
      }
    }
    
    return value;
  }

  private static async getNextNodes(workflowId: string, currentNodeId: string, condition?: string): Promise<string[]> {
    try {
      const { data: connections, error } = await supabase
        .from('workflow_connections')
        .select('target_node_id, condition_type')
        .eq('workflow_id', workflowId)
        .eq('source_node_id', currentNodeId);

      if (error) {
        console.error('❌ Error getting next nodes:', error);
        return [];
      }

      const filteredConnections = connections?.filter(conn => {
        if (!condition) return true;
        return !conn.condition_type || conn.condition_type === condition || conn.condition_type === 'default';
      }) || [];

      return filteredConnections.map(conn => conn.target_node_id);
    } catch (error) {
      console.error('❌ Error getting next nodes:', error);
      return [];
    }
  }
}
