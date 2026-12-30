// @ts-nocheck
import { workflowDb } from './workflow-db';
import { NodeExecutionContext } from './nodeExecutionContext';
import { RecordActionExecutors } from './recordActionExecutors';
import { isChatType, sendChatMessage } from '../../automation/chat-message';

export interface ActionExecutionResult {
  success: boolean;
  output?: any;
  error?: string;
  actionDetails?: any;
}

export class ActionExecutors {
  static async executeApprovalAction(context: NodeExecutionContext): Promise<ActionExecutionResult> {
    console.log('✅ EXECUTING APPROVAL ACTION');
    console.log('📋 Approval context:', {
      executionId: context.executionId,
      nodeId: context.nodeId,
      config: JSON.stringify(context.config, null, 2),
      submissionId: context.submissionId,
      submitterId: context.submitterId
    });
    
    try {
      const config = context.config;
      
      // Enhanced approvalAction detection with fallbacks
      let approvalAction = config.approvalAction;
      
      // If approvalAction is not found, check alternative config locations
      if (!approvalAction) {
        console.log('⚠️ No approvalAction found in config, checking fallbacks...');
        
        // Check if it's in nested config
        if (config.data && config.data.approvalAction) {
          approvalAction = config.data.approvalAction;
          console.log('✅ Found approvalAction in config.data:', approvalAction);
        }
        // Check for alternative field names
        else if (config.action) {
          approvalAction = config.action;
          console.log('✅ Found approvalAction as config.action:', approvalAction);
        }
        // Default to 'approve' if we have notes suggesting approval
        else if (config.notes && config.notes.toLowerCase().includes('approv')) {
          approvalAction = 'approve';
          console.log('⚠️ Defaulting to approve based on notes content');
        }
        // Last resort - default to approve
        else {
          console.log('⚠️ No approvalAction found, defaulting to approve');
          approvalAction = 'approve';
        }
      }

      console.log('🔧 Final approvalAction determined:', approvalAction);
      
      if (!context.submissionId) {
        throw new Error('Submission ID is required for approval action');
      }

      const approvalStatus = approvalAction === 'approve' ? 'approved' : 'disapproved';
      const approvalNotes = config.notes || `${approvalAction === 'approve' ? 'Approved' : 'Disapproved'} via workflow`;

      console.log('🔄 Updating submission approval status:', {
        submissionId: context.submissionId,
        approvalStatus,
        approvedBy: context.submitterId,
        notes: approvalNotes
      });

      const { data, error } = await workflowDb()
        .from('form_submissions')
        .update({ 
          approval_status: approvalStatus,
          approved_by: context.submitterId,
          approval_timestamp: new Date().toISOString(),
          approval_notes: approvalNotes
        })
        .eq('id', context.submissionId)
        .select();

      if (error) {
        console.error('❌ Approval status update failed:', error);
        throw error;
      }

      console.log('✅ Approval status updated successfully:', data);

      // Send notification to submitter about approval status
      if (context.submitterId) {
        try {
          const notificationData = {
            user_id: context.submitterId,
            type: 'approval_status',
            title: `Form Submission ${approvalStatus === 'approved' ? 'Approved' : 'Disapproved'}`,
            message: `Your form submission has been ${approvalStatus}${config.notes ? `: ${config.notes}` : ''}`,
            data: {
              submission_id: context.submissionId,
              approval_status: approvalStatus,
              workflow_execution_id: context.executionId,
              notes: approvalNotes
            }
          };

          await workflowDb()
            .from('notifications')
            .insert(notificationData);

          console.log('✅ Approval notification sent to submitter');
        } catch (notificationError) {
          console.error('⚠️ Failed to send approval notification:', notificationError);
          // Don't fail the whole action if notification fails
        }
      }

      return {
        success: true,
        output: {
          actionType: 'approval',
          approvalAction: approvalAction,
          approvalStatus: approvalStatus,
          submissionId: context.submissionId,
          approvedBy: context.submitterId,
          notes: approvalNotes,
          updatedSubmission: data?.[0]
        },
        actionDetails: {
          actionType: 'approval',
          result: 'success',
          approvalAction: approvalAction,
          submissionId: context.submissionId,
          approvalStatus: approvalStatus
        }
      };
    } catch (error) {
      console.error('❌ Approval action failed:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Approval action failed',
        actionDetails: {
          actionType: 'approval',
          result: 'failed',
          error: error instanceof Error ? error.message : 'Approval action failed'
        }
      };
    }
  }

  static async executeSendNotificationAction(context: NodeExecutionContext): Promise<ActionExecutionResult> {
    console.log('🔔 EXECUTING SEND NOTIFICATION ACTION');
    console.log('📋 Full context received:', JSON.stringify(context, null, 2));
    
    try {
      const config = context.config;
      console.log('🔧 Raw config:', JSON.stringify(config, null, 2));
      
      // Handle different possible config structures
      let notificationConfig = config.notificationConfig;
      
      // If notificationConfig doesn't exist, check if the config itself has notification properties
      if (!notificationConfig) {
        console.log('⚠️ No notificationConfig found, checking for direct properties');
        if (config.recipient || config.subject || config.message) {
          notificationConfig = {
            recipient: config.recipient,
            subject: config.subject,
            message: config.message,
            type: config.type || config.notificationType || 'in_app',
            specificEmail: config.specificEmail
          };
        }
      }
      
      console.log('📧 Final notification config:', JSON.stringify(notificationConfig, null, 2));

      // A channel gets one message, so there are no recipients to look up.
      if (isChatType(notificationConfig?.type)) {
        const output = await sendChatMessage(context, notificationConfig);
        return { success: true, output, actionDetails: { actionType: 'send_notification', result: 'success', notificationType: notificationConfig.type } };
      }

      // For in-app notifications, subject and message are required
      if (notificationConfig?.type === 'in_app' || !notificationConfig?.type) {
        if (!notificationConfig?.subject || !notificationConfig?.message) {
          throw new Error('Subject and message are required for in-app notification');
        }
      }

      // Resolve recipients based on recipientConfig (new format) or recipient (old format)
      const recipients = await this.resolveNotificationRecipients(notificationConfig, context);
      
      if (recipients.length === 0) {
        throw new Error('No recipients found for notification');
      }

      console.log('👤 Notification recipients resolved:', recipients);

      // Fan out to active delegates (during leave) — only when include_approvals is true
      try {
        const baseUserIds = recipients.map(r => r.userId).filter(Boolean) as string[];
        if (baseUserIds.length > 0) {
          const { expandAssigneesWithDelegates } = await import('./delegationHelpers');
          const expanded = await expandAssigneesWithDelegates(baseUserIds, {
            formId: (context.triggerData as any)?.formId ?? null,
            projectId: (context.triggerData as any)?.projectId ?? null,
          });
          const newIds = expanded.filter(id => !baseUserIds.includes(id));
          if (newIds.length > 0) {
            const { data: delegateProfiles } = await workflowDb()
              .from('user_profiles')
              .select('id, email')
              .in('id', newIds);
            (delegateProfiles || []).forEach((p: any) => {
              if (p?.email && !recipients.some(r => r.email === p.email)) {
                recipients.push({ userId: p.id, email: p.email });
              }
            });
            console.log(`📧 Added ${(delegateProfiles || []).length} delegate recipient(s)`);
          }
        }
      } catch (delErr) {
        console.warn('⚠️ Delegate recipient fan-out skipped:', delErr);
      }

      // Send in-app notifications
      let notificationsCreated = 0;
      let emailsSent = 0;

      if (notificationConfig.type === 'in_app' || !notificationConfig.type) {
        for (const recipient of recipients) {
          if (recipient.userId) {
            try {
              const notificationData = {
                user_id: recipient.userId,
                type: 'workflow_notification',
                title: notificationConfig.subject,
                message: notificationConfig.message,
                data: {
                  workflow_execution_id: context.executionId,
                  notification_type: notificationConfig.type,
                  source: 'workflow'
                }
              };

              console.log('💾 Creating in-app notification for:', recipient.email);

              const { error: notificationError } = await workflowDb()
                .from('notifications')
                .insert(notificationData);

              if (notificationError) {
                console.error('❌ In-app notification creation failed for', recipient.email, ':', notificationError);
              } else {
                console.log('✅ In-app notification created for:', recipient.email);
                notificationsCreated++;
              }
            } catch (notificationError) {
              console.error('❌ In-app notification creation failed:', notificationError);
            }
          }
        }
      }

      // Send email notification if type is 'email'
      if (notificationConfig.type === 'email') {
        console.log('📧 Email notification - using email template:', notificationConfig.emailTemplateId);
        
        if (!notificationConfig.emailTemplateId) {
          console.error('❌ No email template ID provided for email notification');
          throw new Error('Email template is required for email notifications');
        }

        try {
          // Get recipient emails
          const recipientEmails = recipients.map(r => r.email).filter(Boolean);
          console.log('📧 Sending email to recipients:', recipientEmails);

          // Prepare template data from workflow context
          const templateData = {
            ...context.triggerData,
            workflow_execution_id: context.executionId,
            workflow_name: context.workflowId,
            timestamp: new Date().toISOString(),
          };

          console.log('📧 Calling send-template-email with:', {
            templateId: notificationConfig.emailTemplateId,
            recipients: recipientEmails,
            templateDataKeys: Object.keys(templateData)
          });

          // Call the edge function to send email
          const { data: emailResult, error: emailError } = await workflowDb().functions.invoke('send-template-email', {
            body: {
              templateId: notificationConfig.emailTemplateId,
              recipients: recipientEmails,
              templateData,
              triggerContext: {
                trigger_type: 'workflow_notification',
                workflow_execution_id: context.executionId,
                notification_type: 'email'
              }
            }
          });

          if (emailError) {
            console.error('❌ Email sending failed:', emailError);
            throw new Error(`Failed to send email: ${emailError.message}`);
          }

          console.log('✅ Email sent successfully:', emailResult);
          emailsSent = emailResult?.sentCount || recipientEmails.length;
        } catch (emailSendError) {
          console.error('❌ Email notification sending failed:', emailSendError);
          throw emailSendError;
        }
      }

      const result = {
        success: true,
        notificationType: notificationConfig.type,
        recipientCount: recipients.length,
        recipients: recipients.map(r => r.email),
        inAppNotificationsCreated: notificationsCreated,
        emailsSent: emailsSent,
        subject: notificationConfig.subject,
        message: notificationConfig.message
      };

      const output = {
        actionType: 'send_notification',
        notificationType: notificationConfig.type,
        recipientCount: recipients.length,
        recipients: recipients.map(r => r.email),
        subject: notificationConfig.subject,
        success: true
      };

      console.log('🎉 Notification action completed successfully:', result);

      return {
        success: true,
        output,
        actionDetails: {
          actionType: 'send_notification',
          result: 'success',
          notificationType: notificationConfig.type,
          recipientCount: recipients.length,
          notificationsCreated: notificationsCreated
        }
      };
    } catch (error) {
      console.error('❌ Send notification action failed:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Notification sending failed',
        actionDetails: {
          actionType: 'send_notification',
          result: 'failed',
          error: error instanceof Error ? error.message : 'Notification sending failed'
        }
      };
    }
  }

  private static async resolveNotificationRecipients(
    notificationConfig: any, 
    context: NodeExecutionContext
  ): Promise<Array<{ userId: string | null; email: string }>> {
    const recipients: Array<{ userId: string | null; email: string }> = [];

    // Check for new recipientConfig format (static/dynamic/form_submitter)
    const recipientConfig = notificationConfig.recipientConfig;
    
    if (recipientConfig) {
      console.log('📧 Using new recipientConfig format:', recipientConfig.type);
      
      if (recipientConfig.type === 'form_submitter') {
        const result = await this.getFormSubmitterInfo(context);
        if (result) {
          recipients.push(result);
        }
      } else if (recipientConfig.type === 'static' && recipientConfig.emails?.length > 0) {
        // Static emails - look up user IDs for each
        for (const email of recipientConfig.emails) {
          const { data: userProfile } = await workflowDb()
            .from('user_profiles')
            .select('id')
            .eq('email', email)
            .single();
          
          recipients.push({
            userId: userProfile?.id || null,
            email: email
          });
        }
      } else if (recipientConfig.type === 'dynamic' && recipientConfig.dynamicFieldPath) {
        // Dynamic - get email from form field value
        const fieldValue = context.triggerData?.submissionData?.[recipientConfig.dynamicFieldPath];
        console.log('📧 Dynamic field value:', fieldValue, 'type:', typeof fieldValue);
        
        if (fieldValue) {
          // Check if this is a submission-access field format: { users: [...], groups: [...] }
          const isSubmissionAccessFormat = fieldValue && typeof fieldValue === 'object' && 
            !Array.isArray(fieldValue) && 
            (Array.isArray(fieldValue.users) || Array.isArray(fieldValue.groups));
          
          if (isSubmissionAccessFormat) {
            console.log('📧 Detected submission-access field format');
            
            // Resolve user IDs from the users array
            if (fieldValue.users && Array.isArray(fieldValue.users)) {
              for (const userId of fieldValue.users) {
                if (typeof userId === 'string' && userId.length > 0) {
                  // Check if it's an email or a UUID
                  if (userId.includes('@')) {
                    // It's already an email
                    const { data: userProfile } = await workflowDb()
                      .from('user_profiles')
                      .select('id')
                      .eq('email', userId)
                      .single();
                    
                    recipients.push({
                      userId: userProfile?.id || null,
                      email: userId
                    });
                  } else {
                    // It's a user ID - look up email
                    const { data: userProfile } = await workflowDb()
                      .from('user_profiles')
                      .select('id, email')
                      .eq('id', userId)
                      .single();
                    
                    if (userProfile?.email) {
                      recipients.push({
                        userId: userProfile.id,
                        email: userProfile.email
                      });
                      console.log(`📧 Resolved user ID ${userId} to email: ${userProfile.email}`);
                    }
                  }
                }
              }
            }
            
            // Resolve group members from the groups array
            if (fieldValue.groups && Array.isArray(fieldValue.groups)) {
              for (const groupId of fieldValue.groups) {
                if (typeof groupId === 'string' && groupId.length > 0) {
                  // Get group members
                  const { data: groupMembers } = await workflowDb()
                    .rpc('get_group_members', { _group_id: groupId });
                  
                  if (groupMembers && Array.isArray(groupMembers)) {
                    for (const member of groupMembers) {
                      if (member.member_type === 'user' && member.member_email) {
                        // Avoid duplicates
                        if (!recipients.some(r => r.email === member.member_email)) {
                          recipients.push({
                            userId: member.member_id,
                            email: member.member_email
                          });
                          console.log(`📧 Resolved group member: ${member.member_email}`);
                        }
                      }
                    }
                  }
                }
              }
            }
          } else {
            // Handle other field value formats (email fields, text fields, user ids, etc.)
            const emails = this.extractEmailsFromFieldValue(fieldValue);
            const userIds = (typeof fieldValue === 'string' ? [fieldValue] : Array.isArray(fieldValue) ? fieldValue : [])
              .filter((item): item is string => typeof item === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item));
            for (const userId of userIds) {
              const { data: userProfile } = await workflowDb()
                .from('user_profiles')
                .select('id, email')
                .eq('id', userId)
                .maybeSingle();
              if (userProfile?.email && !emails.includes(userProfile.email)) emails.push(userProfile.email);
            }
            console.log('📧 Extracted emails:', emails);
            
            for (const email of emails) {
              const { data: userProfile } = await workflowDb()
                .from('user_profiles')
                .select('id')
                .eq('email', email)
                .single();
              
              recipients.push({
                userId: userProfile?.id || null,
                email: email
              });
            }
          }
        }
      }
    } else {
      // Fallback to old recipient format
      console.log('📧 Using old recipient format');
      const recipientType = notificationConfig.recipient || 'form_submitter';
      
      if (recipientType === 'form_submitter') {
        const result = await this.getFormSubmitterInfo(context);
        if (result) {
          recipients.push(result);
        }
      } else if (recipientType === 'specific_user' && notificationConfig.specificEmail) {
        const { data: userProfile } = await workflowDb()
          .from('user_profiles')
          .select('id')
          .eq('email', notificationConfig.specificEmail)
          .single();
        
        recipients.push({
          userId: userProfile?.id || null,
          email: notificationConfig.specificEmail
        });
      }
    }

    return recipients;
  }

  private static async getFormSubmitterInfo(context: NodeExecutionContext): Promise<{ userId: string | null; email: string } | null> {
    let email = context.triggerData?.userEmail || 
                context.triggerData?.email ||
                context.triggerData?.submissionData?.email;

    // If no email found but we have submitter ID, look up user profile
    if (!email && context.submitterId) {
      const { data: userProfile } = await workflowDb()
        .from('user_profiles')
        .select('email')
        .eq('id', context.submitterId)
        .single();
      
      if (userProfile) {
        email = userProfile.email;
      }
    }

    if (email) {
      return {
        userId: context.submitterId || null,
        email: email
      };
    }
    return null;
  }

  private static extractEmailsFromFieldValue(fieldValue: any): string[] {
    const emails: string[] = [];
    
    if (typeof fieldValue === 'string') {
      // Simple email string
      if (fieldValue.includes('@')) {
        emails.push(fieldValue);
      }
    } else if (Array.isArray(fieldValue)) {
      // Array of emails or objects
      for (const item of fieldValue) {
        if (typeof item === 'string' && item.includes('@')) {
          emails.push(item);
        } else if (item?.email) {
          emails.push(item.email);
        }
      }
    } else if (fieldValue && typeof fieldValue === 'object') {
      // Handle submission-access field format: { users: [...], groups: [...] }
      if (fieldValue.users && Array.isArray(fieldValue.users)) {
        for (const user of fieldValue.users) {
          if (typeof user === 'string' && user.includes('@')) {
            emails.push(user);
          } else if (user?.email) {
            emails.push(user.email);
          }
        }
      }
      // Single object with email property
      if (fieldValue.email) {
        emails.push(fieldValue.email);
      }
    }

    return emails;
  }
}
