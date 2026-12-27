import { evaluateFallbackCondition, isTypedWorkflowCondition, prepareTypedConditions } from './typed-conditions.ts'
import { filterNeedsContext, loadFilterIdentity } from './filter-identity.ts'
import { hasRecordFilter, filterSourceRecords, updateFilteredRecords } from './action-record-filters.ts'
import { compileLinkedRecordFilter } from './workflow-filters.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
 
 // Performance optimization constants
 const BATCH_SIZE = 10; // Process workflows in batches
 const MAX_EXECUTION_TIME_MS = 55000; // Stop before 60s timeout
 const OVERLAP_LOCK_KEY = 'resume_waiting_workflows_lock';

interface WaitingExecution {
  id: string
  workflow_id: string
  wait_node_id: string
  wait_config: any
  trigger_data: any
  execution_data: any
  trigger_submission_id: string
  submitter_id: string
  current_node_id: string
}

interface WorkflowNode {
  id: string
  workflow_id: string
  node_type: string
  label: string
  config: any
  position_x: number
  position_y: number
}

// Helper function to get workflow creator ID
async function getWorkflowCreatorId(supabase: any, workflowId: string): Promise<string | null> {
  try {
    const { data } = await supabase
      .from('workflows')
      .select('created_by')
      .eq('id', workflowId)
      .single()
    return data?.created_by || null
  } catch (error) {
    console.error('Error fetching workflow creator:', error)
    return null
  }
}

// Format workflow changed_by identifier: "workflow:<creatorUserId>"
function formatWorkflowChangedBy(creatorId: string | null): string {
  return creatorId ? `workflow:${creatorId}` : 'workflow:system'
}

// Log field changes to record_field_history
async function logRecordFieldChanges(
  supabase: any,
  submissionId: string,
  changes: Array<{ fieldId: string; fieldLabel: string; oldValue: string | null; newValue: string | null }>,
  changedBy: string,
  changeType: 'created' | 'updated' | 'deleted' = 'updated'
): Promise<void> {
  try {
    if (changes.length === 0) return

    const historyRecords = changes.map(change => ({
      submission_id: submissionId,
      field_id: change.fieldId,
      field_label: change.fieldLabel,
      old_value: change.oldValue,
      new_value: change.newValue,
      changed_by: changedBy,
      change_type: changeType
    }))

    const { error } = await supabase
      .from('record_field_history')
      .insert(historyRecords)

    if (error) {
      console.error('Error logging record field changes:', error)
    } else {
      console.log(`✅ Logged ${changes.length} field changes to history`)
    }
  } catch (error) {
    console.error('Exception logging record field changes:', error)
  }
}

// Format value for display in history
function formatDisplayValue(value: any): string | null {
  if (value === undefined || value === null || value === '') {
    return null
  }
  if (typeof value === 'object') {
    if (Array.isArray(value)) {
      return value.join(', ')
    }
    return JSON.stringify(value)
  }
  return String(value)
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Check if this is a manual resume request
    let manualExecutionId: string | null = null
    if (req.method === 'POST') {
      try {
        const body = await req.json()
        manualExecutionId = body?.executionId
        console.log('📝 Manual resume request for execution:', manualExecutionId)
      } catch {
        // Not a JSON body, continue with auto-resume
      }
    }

     const startTime = Date.now()
     console.log('🔍 Checking for waiting workflows to resume...')
 
     // Build query based on whether this is manual or scheduled
     // Include current_node_id as fallback for wait_node_id
     let query = supabase
       .from('workflow_executions')
       .select('id, workflow_id, wait_node_id, wait_config, trigger_data, execution_data, trigger_submission_id, submitter_id, current_node_id')
       .eq('status', 'waiting')
 
     if (manualExecutionId) {
       query = query.eq('id', manualExecutionId)
     } else {
       // OPTIMIZATION: Limit batch size and order by priority
       query = query
         .lte('scheduled_resume_at', new Date().toISOString())
         .order('scheduled_resume_at', { ascending: true })
         .limit(BATCH_SIZE)
     }
 
     const { data: waitingExecutions, error: fetchError } = await query
 
     if (fetchError) {
       console.error('❌ Error fetching waiting executions:', fetchError)
       throw fetchError
     }
 
     if (!waitingExecutions || waitingExecutions.length === 0) {
       console.log('✅ No waiting workflows to resume')
       return new Response(
         JSON.stringify({ message: 'No waiting workflows to resume', resumedCount: 0 }),
         { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
       )
     }
 
     // Get total count for logging
     const { count: totalWaiting } = await supabase
       .from('workflow_executions')
       .select('id', { count: 'exact', head: true })
       .eq('status', 'waiting')
       .lte('scheduled_resume_at', new Date().toISOString())
 
     console.log(`📋 Processing ${waitingExecutions.length} of ${totalWaiting || 'unknown'} waiting workflow(s)`)

    let resumedCount = 0
    const errors: string[] = []
    const resumedExecutions: string[] = []

     for (const execution of waitingExecutions as WaitingExecution[]) {
       // OPTIMIZATION: Check if we're running out of time
       const elapsed = Date.now() - startTime
       if (elapsed > MAX_EXECUTION_TIME_MS) {
         console.log(`⏱️ Approaching timeout (${elapsed}ms), stopping batch processing`)
         break
       }
 
       try {
        // Use wait_node_id if available, otherwise fall back to current_node_id
        const waitNodeId = execution.wait_node_id || execution.current_node_id
        
        console.log(`▶️ Resuming workflow execution: ${execution.id}`)
        console.log(`   Wait node ID: ${waitNodeId}`)
        console.log(`   Wait config:`, execution.wait_config)

        if (!waitNodeId) {
          console.error(`❌ No wait node ID found for execution ${execution.id}`)
          errors.push(`Execution ${execution.id}: No wait node ID found`)
          
          // Mark as failed since we can't continue
          await supabase
            .from('workflow_executions')
            .update({
              status: 'failed',
              error_message: 'Cannot resume: wait_node_id is missing',
              completed_at: new Date().toISOString()
            })
            .eq('id', execution.id)
          continue
        }

        // Check if this is a condition node waiting for field values
        const isConditionWaiting = execution.wait_config?.waitType === 'condition_waiting_for_value'
        
        let nextNodeIds: string[] = []
        let nextNodes: WorkflowNode[] = []
        
        if (isConditionWaiting) {
          // For condition nodes waiting for values, we need to re-evaluate the condition
          // Add the condition node itself to the queue so it can be re-evaluated
          console.log(`🔄 Condition node waiting for values - will re-evaluate condition`)
          
          // Get the condition node details
          const { data: conditionNode, error: condNodeError } = await supabase
            .from('workflow_nodes')
            .select('*')
            .eq('id', waitNodeId)
            .single()
          
          if (condNodeError || !conditionNode) {
            console.error(`❌ Error fetching condition node:`, condNodeError)
            errors.push(`Execution ${execution.id}: Failed to fetch condition node`)
            continue
          }
          
          nextNodeIds = [waitNodeId]
          nextNodes = [conditionNode as WorkflowNode]
          
          // Update the wait node log to indicate re-evaluation
          await supabase
            .from('workflow_instance_logs')
            .update({
              status: 'completed',
              completed_at: new Date().toISOString(),
              output_data: { 
                resumed: true, 
                resumedAt: new Date().toISOString(),
                waitType: 'condition_waiting_for_value',
                message: 'Wait period completed, re-evaluating condition'
              }
            })
            .eq('execution_id', execution.id)
            .eq('node_id', waitNodeId)
            .eq('status', 'waiting')
        } else {
          // For regular wait nodes, get the next nodes from the wait node
          const { data: connections, error: connError } = await supabase
            .from('workflow_connections')
            .select('target_node_id')
            .eq('source_node_id', waitNodeId)

          if (connError) {
            console.error(`❌ Error getting connections for execution ${execution.id}:`, connError)
            errors.push(`Execution ${execution.id}: ${connError.message}`)
            continue
          }

          nextNodeIds = connections?.map(c => c.target_node_id) || []
          console.log(`   Next nodes: ${nextNodeIds.join(', ') || 'none'}`)

          // Update the wait node log to completed
          const { error: logUpdateError } = await supabase
            .from('workflow_instance_logs')
            .update({
              status: 'completed',
              completed_at: new Date().toISOString(),
              output_data: { 
                resumed: true, 
                resumedAt: new Date().toISOString(),
                waitType: execution.wait_config?.waitType || 'duration',
                message: 'Wait period completed, workflow resumed'
              }
            })
            .eq('execution_id', execution.id)
            .eq('node_id', waitNodeId)
            .eq('status', 'waiting')

          if (logUpdateError) {
            console.error(`⚠️ Error updating wait log for ${execution.id}:`, logUpdateError)
          }

          if (nextNodeIds.length === 0) {
            // No next nodes, mark workflow as completed
            console.log(`🏁 No next nodes, completing workflow execution: ${execution.id}`)
            
            await supabase
              .from('workflow_executions')
              .update({
                status: 'completed',
                completed_at: new Date().toISOString(),
                scheduled_resume_at: null,
                wait_node_id: null,
                wait_config: null,
                execution_data: {
                  ...execution.execution_data,
                  completedByResume: true,
                  completedAt: new Date().toISOString()
                }
              })
              .eq('id', execution.id)

            resumedCount++
            resumedExecutions.push(execution.id)
            continue
          }

          // Get details for next nodes
          const { data: fetchedNodes, error: nodesError } = await supabase
            .from('workflow_nodes')
            .select('*')
            .in('id', nextNodeIds)

          if (nodesError) {
            console.error(`❌ Error fetching next nodes:`, nodesError)
            errors.push(`Execution ${execution.id}: Failed to fetch next nodes`)
            continue
          }
          
          nextNodes = (fetchedNodes || []) as WorkflowNode[]
        }

        // Update execution status to running with the first next node
        const { error: execUpdateError } = await supabase
          .from('workflow_executions')
          .update({
            status: 'running',
            current_node_id: nextNodeIds[0],
            scheduled_resume_at: null,
            wait_node_id: null,
            wait_config: null,
            execution_data: {
              ...execution.execution_data,
              resumedAt: new Date().toISOString(),
              resumedFromWait: true,
              resumedFromConditionWait: isConditionWaiting,
              pendingNodes: nextNodeIds
            }
          })
          .eq('id', execution.id)

        if (execUpdateError) {
          console.error(`❌ Error updating execution status:`, execUpdateError)
          errors.push(`Execution ${execution.id}: ${execUpdateError.message}`)
          continue
        }

        // Track if we've executed an end node
        let hasEndNode = false
        let allNodesProcessed = true

        // Use a queue to process nodes (allows condition branches to add more nodes)
        // For condition re-evaluation, we need to allow the condition node to be processed again
        const nodeQueue: WorkflowNode[] = [...nextNodes]
        const processedNodeIds = new Set<string>()
        
        // Track loop iterations per node to prevent true infinite loops
        const nodeExecutionCounts = new Map<string, number>()
        const MAX_LOOP_ITERATIONS = 100 // Safety limit to prevent runaway loops

        // Process nodes from queue
        while (nodeQueue.length > 0) {
          const nodeData = nodeQueue.shift()!
          
          // Track how many times we've executed this node
          const executionCount = nodeExecutionCounts.get(nodeData.id) || 0
          nodeExecutionCounts.set(nodeData.id, executionCount + 1)
          
          // Safety check: prevent true infinite loops
          if (executionCount >= MAX_LOOP_ITERATIONS) {
            console.log(`🛑 Max loop iterations (${MAX_LOOP_ITERATIONS}) reached for node: ${nodeData.id} - stopping loop`)
            continue
          }
          
          // Check if this is a condition node being re-evaluated after waiting for values
          const isConditionReEval = nodeData.node_type === 'condition' && 
            execution.execution_data?.resumedFromConditionWait === true
          
          // For wait nodes and condition re-evaluation, we allow re-execution (loop-back support)
          // For other nodes, skip if already processed
          if (processedNodeIds.has(nodeData.id) && nodeData.node_type !== 'wait' && !isConditionReEval) {
            console.log(`⏭️ Skipping already processed node: ${nodeData.id}`)
            continue
          }
          
          // For wait nodes being re-executed (loop-back), log it
          if (processedNodeIds.has(nodeData.id) && nodeData.node_type === 'wait') {
            console.log(`🔄 Loop-back detected: Re-executing wait node: ${nodeData.id} (iteration ${executionCount + 1})`)
          }
          
          // For condition nodes being re-evaluated after waiting for values
          if (isConditionReEval) {
            console.log(`🔄 Re-evaluating condition node after waiting for field values: ${nodeData.id}`)
          }
          
          processedNodeIds.add(nodeData.id)
          console.log(`🎯 Executing resumed node: ${nodeData.label} (${nodeData.node_type})`)
          
          // Create log entry for this node
          const nodeStartTime = Date.now()
          const nodeStartTimeISO = new Date(nodeStartTime).toISOString()
          let logEntryId: string | null = null
          let nodeStatus: 'completed' | 'failed' = 'completed'
          let nodeError: string | null = null
          let nodeOutputData: any = { success: true }
          
          try {
            // Prepare action details for action nodes
            const actionConfig = nodeData.node_type === 'action' ? (nodeData.config as any) : null
            const actionType = actionConfig?.actionType || null
            
            const { data: logEntry, error: insertError } = await supabase
              .from('workflow_instance_logs')
              .insert({
                execution_id: execution.id,
                node_id: nodeData.id,
                node_type: nodeData.node_type,
                node_label: nodeData.label,
                status: 'running',
                started_at: nodeStartTimeISO,
                action_type: actionType,
                action_details: actionConfig ? {
                  actionType: actionConfig.actionType,
                  config: actionConfig
                } : null,
                input_data: {
                  resumedFrom: waitNodeId,
                  triggerData: execution.trigger_data
                }
              })
              .select()
              .single()

            if (insertError) {
              console.error(`⚠️ Error creating log for node ${nodeData.id}:`, insertError)
            } else if (logEntry) {
              logEntryId = logEntry.id
            }
            
            if (nodeData.node_type === 'action') {
              const config = nodeData.config as any
              const actionType = config?.actionType
              
              console.log(`📝 Action type: ${actionType}`)
              
              if (actionType === 'send_notification') {
                // Execute notification action
                const notificationConfig = config?.notificationConfig || config?.notification || {}
                const recipientConfig = notificationConfig.recipientConfig || {}
                const recipientType = recipientConfig.type || notificationConfig.recipientType || config?.recipientType || 'form_owner'
                
                // Get title/subject and message from config
                const title = notificationConfig.subject || notificationConfig.title || config?.notificationTitle || 'Workflow Notification'
                const message = notificationConfig.message || config?.notificationMessage || 'You have a notification from a workflow'
                
                console.log(`📝 Notification config:`, JSON.stringify(notificationConfig))
                console.log(`📝 Title: ${title}, Message: ${message}`)
                console.log(`📝 Recipient type: ${recipientType}`)
                
                const recipientUserIds: string[] = []
                
                // Determine recipient based on type
                if (recipientType === 'form_owner') {
                  const ownerId = execution.trigger_data?.formOwnerId
                  if (ownerId) recipientUserIds.push(ownerId)
                } else if (recipientType === 'submitter') {
                  const submitterId = execution.submitter_id || execution.trigger_data?.submitterId
                  if (submitterId) recipientUserIds.push(submitterId)
                } else if (recipientType === 'specific_user') {
                  const specificId = notificationConfig.specificUserId || recipientConfig.specificUserId || config?.specificUserId
                  if (specificId) recipientUserIds.push(specificId)
                } else if (recipientType === 'static') {
                  // Handle static emails - look up users by email
                  const emails = recipientConfig.emails || notificationConfig.emails || []
                  console.log(`📧 Looking up users by emails:`, emails)
                  
                  for (const email of emails) {
                    const { data: userByEmail } = await supabase
                      .from('user_profiles')
                      .select('id')
                      .eq('email', email.toLowerCase().trim())
                      .single()
                    
                    if (userByEmail) {
                      console.log(`✅ Found user for email ${email}: ${userByEmail.id}`)
                      recipientUserIds.push(userByEmail.id)
                    } else {
                      console.log(`⚠️ No user found for email: ${email}`)
                    }
                  }
                } else if (recipientType === 'dynamic_field') {
                  // Try to get from submission data
                  const fieldId = notificationConfig.dynamicFieldId || recipientConfig.dynamicFieldId || config?.dynamicFieldId
                  const submissionData = execution.trigger_data?.submissionData
                  if (fieldId && submissionData) {
                    const fieldValue = submissionData[fieldId]
                    if (fieldValue) {
                      // Check if it's a UUID (user ID) or email
                      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
                      if (uuidRegex.test(fieldValue)) {
                        recipientUserIds.push(fieldValue)
                      } else {
                        // Try to find user by email
                        const { data: userByEmail } = await supabase
                          .from('user_profiles')
                          .select('id')
                          .eq('email', fieldValue.toLowerCase())
                          .single()
                        if (userByEmail) {
                          recipientUserIds.push(userByEmail.id)
                        }
                      }
                    }
                  }
                }
                
                // Deduplicate recipients to prevent duplicate notifications
                const uniqueRecipientUserIds = [...new Set(recipientUserIds)]
                console.log(`📨 Sending notification to ${uniqueRecipientUserIds.length} unique user(s):`, uniqueRecipientUserIds)
                
                let notificationsSent = 0
                for (const userId of uniqueRecipientUserIds) {
                  // Check if notification already sent for this execution and node
                  const { data: existingNotif } = await supabase
                    .from('notifications')
                    .select('id')
                    .eq('user_id', userId)
                    .eq('type', 'workflow')
                    .contains('data', { executionId: execution.id, nodeId: nodeData.id })
                    .single()
                  
                  if (existingNotif) {
                    console.log(`⚠️ Notification already exists for user ${userId}, skipping`)
                    continue
                  }
                  
                  const { error: notifError } = await supabase
                    .from('notifications')
                    .insert({
                      user_id: userId,
                      title: title,
                      message: message,
                      type: 'workflow',
                      data: {
                        workflowId: execution.workflow_id,
                        executionId: execution.id,
                        nodeId: nodeData.id,
                        resumedFromWait: true
                      },
                      read: false
                    })
                  
                  if (notifError) {
                    console.error(`❌ Error sending notification to ${userId}:`, notifError)
                  } else {
                    console.log(`✅ Notification sent to ${userId}`)
                    notificationsSent++
                  }
                }
                
                nodeOutputData = { 
                  notificationsSent,
                  recipientUserIds: uniqueRecipientUserIds,
                  title,
                  message,
                  success: true
                }
              } else if (actionType === 'create_combination_records') {
                // Execute create combination records action
                console.log('🔗✨ Executing create_combination_records action in edge function')
                
                const combinationMode = config.combinationMode || 'single'
                const triggerSubmissionData = execution.trigger_data?.submissionData || {}
                const triggerSubmissionId = execution.trigger_data?.submissionId
                const triggerFormId = execution.trigger_data?.formId
                const submitterId = execution.submitter_id || execution.trigger_data?.submitterId
                
                console.log(`📋 Combination mode: ${combinationMode}`)
                console.log(`📋 Trigger submission ID: ${triggerSubmissionId}`)
                
                // Helper function to extract linked records
                const extractLinkedRecords = (crossRefValue: any, defaultFormId: string): Array<{refId: string, formId: string}> => {
                  if (!crossRefValue) return []
                  
                  if (Array.isArray(crossRefValue)) {
                    return crossRefValue
                      .map(v => {
                        if (typeof v === 'string') return { refId: v, formId: defaultFormId }
                        if (v && typeof v === 'object' && v.submission_ref_id) {
                          return { refId: v.submission_ref_id, formId: v.form_id || defaultFormId }
                        }
                        return null
                      })
                      .filter((v): v is {refId: string, formId: string} => v !== null && !!v.refId)
                  } else if (typeof crossRefValue === 'string') {
                    return [{ refId: crossRefValue, formId: defaultFormId }]
                  } else if (crossRefValue && typeof crossRefValue === 'object' && crossRefValue.submission_ref_id) {
                    return [{ refId: crossRefValue.submission_ref_id, formId: crossRefValue.form_id || defaultFormId }]
                  }
                  return []
                }

                // Extract linked records from first source
                let firstSourceRecords = extractLinkedRecords(
                  triggerSubmissionData[config.sourceCrossRefFieldId],
                  config.sourceLinkedFormId
                )
                console.log(`📋 First source records: ${firstSourceRecords.length}`)

                // Extract linked records from second source (dual mode)
                let secondSourceRecords: Array<{refId: string, formId: string}> = []
                if (combinationMode === 'dual') {
                  secondSourceRecords = extractLinkedRecords(
                    triggerSubmissionData[config.secondSourceCrossRefFieldId],
                    config.secondSourceLinkedFormId
                  )
                  console.log(`📋 Second source records: ${secondSourceRecords.length}`)
                }

                const filterContext = {
                  submissionId: triggerSubmissionId || execution.submission_id,
                  config,
                  triggerData: execution.trigger_data || {},
                }
                const sourceForm = async (fieldId: string, configured?: string) => {
                  if (configured) return configured
                  const { data, error } = await supabase.from('form_fields')
                    .select('custom_config, field_type').eq('id', fieldId).maybeSingle()
                  if (error) throw new Error(error.message)
                  let cfg = data?.custom_config || {}
                  if (typeof cfg === 'string') cfg = JSON.parse(cfg)
                  const nested = cfg.crossRefConfig || cfg.cross_ref_config || cfg
                  return nested.targetFormId || nested.target_form_id || cfg.targetFormId || cfg.target_form_id
                    || (data?.field_type === 'child-cross-reference' ? nested.parentFormId || cfg.parentFormId : undefined)
                }
                if (hasRecordFilter(config.sourceRecordFilter)) {
                  firstSourceRecords = await filterSourceRecords(supabase, firstSourceRecords, config.sourceRecordFilter,
                    await sourceForm(config.sourceCrossRefFieldId, config.sourceLinkedFormId), filterContext)
                }
                if (combinationMode === 'dual' && hasRecordFilter(config.secondSourceRecordFilter)) {
                  secondSourceRecords = await filterSourceRecords(supabase, secondSourceRecords, config.secondSourceRecordFilter,
                    await sourceForm(config.secondSourceCrossRefFieldId, config.secondSourceLinkedFormId), filterContext)
                }

                if (firstSourceRecords.length === 0) {
                  console.log('⚠️ No records in first source cross-reference field')
                  nodeOutputData = { 
                    message: 'No linked records found in first source cross-reference field',
                    createdCount: 0,
                    success: true
                  }
                } else if (combinationMode === 'dual' && secondSourceRecords.length === 0) {
                  console.log('⚠️ No records in second source cross-reference field')
                  nodeOutputData = { 
                    message: 'No linked records found in second source cross-reference field',
                    createdCount: 0,
                    success: true
                  }
                } else {
                  // Build combinations
                  interface CombinationPair {
                    first: {refId: string, formId: string}
                    second?: {refId: string, formId: string}
                  }
                  
                  let combinations: CombinationPair[] = []
                  
                  if (combinationMode === 'dual') {
                    // Cartesian product
                    for (const first of firstSourceRecords) {
                      for (const second of secondSourceRecords) {
                        combinations.push({ first, second })
                      }
                    }
                    console.log(`📋 Cartesian product: ${combinations.length} combinations`)
                  } else {
                    combinations = firstSourceRecords.map(first => ({ first }))
                  }

                  // Fetch trigger submission's submission_ref_id
                  const { data: triggerSubmission } = await supabase
                    .from('form_submissions')
                    .select('id, submission_ref_id')
                    .eq('id', triggerSubmissionId)
                    .single()

                  // Pre-fetch linked records data for field mappings
                  const linkedRecordsDataMap = new Map<string, Record<string, any>>()
                  const allRefIds = [
                    ...firstSourceRecords.map(r => r.refId),
                    ...secondSourceRecords.map(r => r.refId)
                  ]
                  
                  if (allRefIds.length > 0 && (
                    (config.linkedFormFieldMappings && config.linkedFormFieldMappings.length > 0) ||
                    (config.secondLinkedFormFieldMappings && config.secondLinkedFormFieldMappings.length > 0)
                  )) {
                    const { data: linkedSubmissions } = await supabase
                      .from('form_submissions')
                      .select('submission_ref_id, submission_data')
                      .in('submission_ref_id', allRefIds)
                    
                    if (linkedSubmissions) {
                      for (const sub of linkedSubmissions) {
                        if (sub.submission_ref_id) {
                          linkedRecordsDataMap.set(sub.submission_ref_id, sub.submission_data as Record<string, any>)
                        }
                      }
                    }
                    console.log(`📋 Fetched data for ${linkedRecordsDataMap.size} linked records`)
                  }

                  // Create combination records
                  const createdRecords: Array<{id: string, submission_ref_id: string}> = []
                  const initialStatus = config.initialStatus || 'pending'

                  for (const combo of combinations) {
                    const combinationSubmissionData: Record<string, any> = {}

                    // Apply target link fields
                    if (config.targetLinkFields && config.targetLinkFields.length > 0) {
                      for (const linkField of config.targetLinkFields) {
                        // Skip if targetFieldId is not configured
                        if (!linkField.targetFieldId) {
                          console.log('⚠️ Skipping target link field with empty targetFieldId')
                          continue
                        }
                        const sourceRecord = linkField.linkTo === 'second_source' ? combo.second : combo.first
                        if (sourceRecord) {
                          combinationSubmissionData[linkField.targetFieldId] = [{
                            submission_ref_id: sourceRecord.refId,
                            form_id: sourceRecord.formId
                          }]
                        }
                      }
                    }

                    // Apply field mappings from trigger form
                    if (config.fieldMappings && config.fieldMappings.length > 0) {
                      for (const mapping of config.fieldMappings) {
                        if (mapping.sourceFieldId && mapping.targetFieldId) {
                          const sourceValue = triggerSubmissionData[mapping.sourceFieldId]
                          if (sourceValue !== undefined && sourceValue !== null && sourceValue !== '') {
                            combinationSubmissionData[mapping.targetFieldId] = sourceValue
                          }
                        }
                      }
                    }

                    // Apply field mappings from first linked form
                    // Filter out incomplete mappings first
                    const validLinkedFormMappings = (config.linkedFormFieldMappings || []).filter(
                      (m: any) => m.sourceFieldId && m.targetFieldId
                    )
                    if (validLinkedFormMappings.length > 0) {
                      const linkedRecordData = linkedRecordsDataMap.get(combo.first.refId)
                      if (linkedRecordData) {
                        for (const mapping of validLinkedFormMappings) {
                          const sourceValue = linkedRecordData[mapping.sourceFieldId]
                          if (sourceValue !== undefined && sourceValue !== null && sourceValue !== '') {
                            combinationSubmissionData[mapping.targetFieldId] = sourceValue
                          }
                        }
                      }
                    }

                    // Apply field mappings from second linked form (dual mode)
                    if (combinationMode === 'dual' && combo.second && config.secondLinkedFormFieldMappings && config.secondLinkedFormFieldMappings.length > 0) {
                      const secondLinkedRecordData = linkedRecordsDataMap.get(combo.second.refId)
                      if (secondLinkedRecordData) {
                        for (const mapping of config.secondLinkedFormFieldMappings) {
                          if (mapping.sourceFieldId && mapping.targetFieldId) {
                            const sourceValue = secondLinkedRecordData[mapping.sourceFieldId]
                            if (sourceValue !== undefined && sourceValue !== null && sourceValue !== '') {
                              combinationSubmissionData[mapping.targetFieldId] = sourceValue
                            }
                          }
                        }
                      }
                    }

                    console.log('📝 Creating combination record:', {
                      firstRef: combo.first.refId,
                      secondRef: combo.second?.refId,
                      dataKeys: Object.keys(combinationSubmissionData)
                    })

                    const { data: newSubmission, error: createError } = await supabase
                      .from('form_submissions')
                      .insert({
                        form_id: config.targetFormId,
                        submission_data: combinationSubmissionData,
                        submitted_by: submitterId,
                        approval_status: initialStatus
                      })
                      .select('id, submission_ref_id')
                      .single()

                    if (createError || !newSubmission) {
                      console.error('❌ Error creating combination record:', createError)
                      continue
                    }

                    console.log('✅ Combination record created:', newSubmission.id)
                    createdRecords.push({
                      id: newSubmission.id,
                      submission_ref_id: newSubmission.submission_ref_id || ''
                    })
                  }

                  // Auto-link created records back to trigger form's cross-ref field if configured
                  if (config.updateTriggerCrossRefFieldId && createdRecords.length > 0 && triggerSubmissionId) {
                    console.log('🔗 Updating trigger form cross-ref field with created records...')
                    
                    const newCrossRefValues = createdRecords.map(record => ({
                      submission_ref_id: record.submission_ref_id,
                      form_id: config.targetFormId
                    }))

                    const { data: currentTriggerSubmission } = await supabase
                      .from('form_submissions')
                      .select('submission_data')
                      .eq('id', triggerSubmissionId)
                      .single()

                    if (currentTriggerSubmission) {
                      const currentData = currentTriggerSubmission.submission_data || {}
                      const existingCrossRefValue = (currentData as any)[config.updateTriggerCrossRefFieldId] || []
                      
                      let mergedCrossRefValues: any[] = []
                      if (Array.isArray(existingCrossRefValue)) {
                        mergedCrossRefValues = [...existingCrossRefValue]
                      } else if (existingCrossRefValue && typeof existingCrossRefValue === 'object') {
                        mergedCrossRefValues = [existingCrossRefValue]
                      }
                      
                      const existingRefIds = new Set(mergedCrossRefValues.map((v: any) => 
                        typeof v === 'string' ? v : v.submission_ref_id
                      ))
                      
                      for (const newVal of newCrossRefValues) {
                        if (!existingRefIds.has(newVal.submission_ref_id)) {
                          mergedCrossRefValues.push(newVal)
                        }
                      }

                      const updatedData = {
                        ...(typeof currentData === 'object' ? currentData : {}),
                        [config.updateTriggerCrossRefFieldId]: mergedCrossRefValues
                      }

                      await supabase
                        .from('form_submissions')
                        .update({ submission_data: updatedData })
                        .eq('id', triggerSubmissionId)
                      
                      console.log(`✅ Updated trigger form cross-ref field with ${newCrossRefValues.length} new records`)
                    }
                  }

                  console.log(`✅ Successfully created ${createdRecords.length} combination records`)

                  nodeOutputData = { 
                    createdCount: createdRecords.length,
                    requestedCount: combinations.length,
                    combinationMode,
                    targetFormId: config.targetFormId,
                    createdRecordIds: createdRecords.map(r => r.id),
                    success: true
                  }
                }
              } else if (actionType === 'change_field_value') {
                // Execute change field value action with multi-field support
                console.log('🔧 Executing change_field_value action in edge function')
                
                const triggerSubmissionData = execution.trigger_data?.submissionData || {}
                const triggerSubmissionId = execution.trigger_data?.submissionId
                const triggerFormId = execution.trigger_data?.formId
                
                console.log('📋 Trigger submission data keys:', Object.keys(triggerSubmissionData))
                console.log('📋 Full trigger submission data:', JSON.stringify(triggerSubmissionData))
                console.log('📋 Config:', JSON.stringify(config))
                
                // Support both new multi-field format and legacy single-field format
                interface FieldUpdate {
                  targetFieldId: string
                  targetFieldName?: string
                  targetFieldType?: string
                  valueType: 'static' | 'dynamic'
                  staticValue?: any
                  dynamicValuePath?: string
                  dynamicFieldName?: string
                  dynamicFieldType?: string
                }
                
                let fieldUpdates: FieldUpdate[] = []
                
                if (config.fieldUpdates && Array.isArray(config.fieldUpdates) && config.fieldUpdates.length > 0) {
                  console.log('📋 Using fieldUpdates array with', config.fieldUpdates.length, 'updates')
                  fieldUpdates = config.fieldUpdates
                } else if (config.targetFieldId && config.valueType) {
                  // Legacy single-field format
                  console.log('📋 Using legacy single-field format')
                  fieldUpdates = [{
                    targetFieldId: config.targetFieldId,
                    targetFieldName: config.targetFieldName,
                    targetFieldType: config.targetFieldType,
                    valueType: config.valueType,
                    staticValue: config.staticValue,
                    dynamicValuePath: config.dynamicValuePath,
                    dynamicFieldName: config.dynamicFieldName,
                    dynamicFieldType: config.dynamicFieldType
                  }]
                }
                
                console.log('📋 Field updates to process:', JSON.stringify(fieldUpdates))
                
                // Validate config
                if (!config.targetFormId || fieldUpdates.length === 0) {
                  throw new Error('Missing required configuration for field value change')
                }
                
                // Process each field update
                const fieldValueMap: Record<string, any> = {}
                const results: Array<{ fieldId: string; fieldName?: string; newValue: any; success: boolean; error?: string }> = []
                
                for (const update of fieldUpdates) {
                  console.log('🔄 Processing update:', JSON.stringify(update))
                  let newValue: any = undefined
                  
                  if (update.valueType === 'static') {
                    newValue = update.staticValue
                    console.log(`📝 Static value for ${update.targetFieldName}: ${newValue}`)
                  } else if (update.valueType === 'dynamic') {
                    const dynamicPath = update.dynamicValuePath
                    console.log(`🔍 Looking for dynamic value at path: "${dynamicPath}"`)
                    console.log(`🔍 Available keys in submission data:`, Object.keys(triggerSubmissionData))
                    console.log(`🔍 Path exists in data:`, dynamicPath ? dynamicPath in triggerSubmissionData : false)
                    
                    if (dynamicPath && dynamicPath in triggerSubmissionData) {
                      newValue = triggerSubmissionData[dynamicPath]
                      console.log(`✅ Found dynamic value: "${newValue}" (type: ${typeof newValue})`)
                    } else {
                      console.log(`❌ Dynamic path not found in trigger data`)
                      // Also try to find by field name in case the path is the field name
                      const matchingKey = Object.keys(triggerSubmissionData).find(key => 
                        key === dynamicPath || key.toLowerCase() === dynamicPath?.toLowerCase()
                      )
                      if (matchingKey) {
                        newValue = triggerSubmissionData[matchingKey]
                        console.log(`✅ Found value via key matching: "${newValue}"`)
                      }
                    }
                    
                    if (newValue === undefined) {
                      console.log(`⚠️ Could not find value for field: ${update.dynamicFieldName || update.dynamicValuePath}`)
                      results.push({
                        fieldId: update.targetFieldId,
                        fieldName: update.targetFieldName,
                        newValue: undefined,
                        success: false,
                        error: `Could not find value for field: ${update.dynamicFieldName || update.dynamicValuePath}`
                      })
                      continue
                    }
                    
                    // Normalize numeric values for numeric target types
                    const numericTypes = ['number', 'currency', 'slider', 'rating']
                    if (numericTypes.includes(update.targetFieldType?.toLowerCase() || '')) {
                      if (typeof newValue === 'string' && newValue.trim() !== '') {
                        const cleanedValue = newValue.replace(/[,$€£¥₹\s]/g, '').trim()
                        const parsedNumber = parseFloat(cleanedValue)
                        if (!isNaN(parsedNumber)) {
                          newValue = parsedNumber
                          console.log(`🔢 Normalized string to number: ${newValue}`)
                        }
                      }
                    }
                  }
                  
                  // Fetch target field to check type and validate submission-access fields
                  const { data: targetField } = await supabase
                    .from('form_fields')
                    .select('id, field_type, custom_config')
                    .eq('id', update.targetFieldId)
                    .single()
                  
                  if (targetField) {
                    // Handle submission-access field validation
                    if (targetField.field_type === 'submission-access') {
                      console.log(`🔐 Processing submission-access field: ${update.targetFieldId}`)
                      console.log(`🔐 Raw value before validation:`, JSON.stringify(newValue))
                      console.log(`🔐 Target field custom_config type:`, typeof targetField.custom_config)
                      console.log(`🔐 Target field custom_config:`, JSON.stringify(targetField.custom_config))
                      
                      // Parse custom_config if it's a string (shouldn't happen with JSONB, but just in case)
                      let customConfig: any = targetField.custom_config || {}
                      if (typeof customConfig === 'string') {
                        try {
                          customConfig = JSON.parse(customConfig)
                          console.log(`🔐 Parsed custom_config from string`)
                        } catch {
                          console.log(`⚠️ Could not parse custom_config string`)
                          customConfig = {}
                        }
                      }
                      
                      const allowedUsers = customConfig.allowedUsers || []
                      const allowedGroups = customConfig.allowedGroups || []
                      
                      console.log(`🔐 Allowed users:`, allowedUsers)
                      console.log(`🔐 Allowed groups:`, allowedGroups)
                      
                      // Parse value if it's a string
                      let parsedValue = newValue
                      if (typeof newValue === 'string') {
                        try {
                          parsedValue = JSON.parse(newValue)
                        } catch {
                          console.log(`⚠️ Could not parse submission-access value as JSON`)
                          parsedValue = null
                        }
                      }
                      
                      let sourceUsers: string[] = []
                      let sourceGroups: string[] = []
                      
                      // Handle new format: { users: [], groups: [] }
                      if (parsedValue && typeof parsedValue === 'object' && !Array.isArray(parsedValue)) {
                        sourceUsers = parsedValue.users || []
                        sourceGroups = parsedValue.groups || []
                      }
                      // Handle legacy array format: ["user:uuid", "group:uuid"]
                      else if (Array.isArray(parsedValue)) {
                        console.log('🔄 Converting legacy array format to { users, groups }')
                        parsedValue.forEach((item: string) => {
                          if (typeof item === 'string') {
                            if (item.startsWith('user:')) {
                              sourceUsers.push(item.replace('user:', ''))
                            } else if (item.startsWith('group:')) {
                              sourceGroups.push(item.replace('group:', ''))
                            }
                          }
                        })
                      }
                      
                      if (sourceUsers.length > 0 || sourceGroups.length > 0) {
                        // Filter to only allowed users/groups
                        const validUsers = sourceUsers.filter((userId: string) => 
                          allowedUsers.includes(userId)
                        )
                        const validGroups = sourceGroups.filter((groupId: string) => 
                          allowedGroups.includes(groupId)
                        )
                        
                        console.log(`🔐 Validation: source users=${sourceUsers.length}, valid=${validUsers.length}, source groups=${sourceGroups.length}, valid=${validGroups.length}`)
                        
                        if (validUsers.length > 0 || validGroups.length > 0) {
                          newValue = { users: validUsers, groups: validGroups }
                          console.log(`✅ Validated submission-access value:`, JSON.stringify(newValue))
                        } else {
                          console.log(`❌ No valid users or groups in submission-access value`)
                          results.push({
                            fieldId: update.targetFieldId,
                            fieldName: update.targetFieldName,
                            newValue: undefined,
                            success: false,
                            error: 'Invalid submission-access field value: no valid users or groups'
                          })
                          continue
                        }
                      } else {
                        console.log(`❌ Invalid submission-access value format`)
                        results.push({
                          fieldId: update.targetFieldId,
                          fieldName: update.targetFieldName,
                          newValue: undefined,
                          success: false,
                          error: 'Invalid submission-access field value format'
                        })
                        continue
                      }
                    }
                    
                    // Handle numeric type normalization from target field
                    const targetFieldType = targetField.field_type?.toLowerCase()
                    const numericTargetTypes = ['number', 'currency', 'slider', 'rating']
                    if (numericTargetTypes.includes(targetFieldType) && typeof newValue === 'string' && newValue.trim() !== '') {
                      const cleanedValue = newValue.replace(/[,$€£¥₹\s]/g, '').trim()
                      const parsedNumber = parseFloat(cleanedValue)
                      if (!isNaN(parsedNumber)) {
                        newValue = parsedNumber
                        console.log(`🔢 Normalized to number from target type: ${newValue}`)
                      }
                    }
                  }
                  
                  console.log(`📝 Final value for ${update.targetFieldName} (${update.targetFieldId}): ${JSON.stringify(newValue)}`)
                  fieldValueMap[update.targetFieldId] = newValue
                  results.push({
                    fieldId: update.targetFieldId,
                    fieldName: update.targetFieldName,
                    newValue,
                    success: true
                  })
                }
                
                console.log('📋 Field value map:', JSON.stringify(fieldValueMap))
                console.log('📋 Results:', JSON.stringify(results))
                
                const successfulUpdates = results.filter(r => r.success)
                if (successfulUpdates.length === 0) {
                  throw new Error(`All field updates failed: ${results.map(r => r.error).join('; ')}`)
                }
                
                console.log('💾 Field values determined:', fieldValueMap)
                
                // Check if target form is different from trigger form
                const isTargetFormDifferent = config.targetFormId !== triggerFormId
                console.log('📋 Trigger form:', triggerFormId, 'Target form:', config.targetFormId, 'Is different:', isTargetFormDifferent)
                
                if (hasRecordFilter(config.recordFilter)) {
                  const output = await updateFilteredRecords(supabase, config, fieldValueMap, {
                    submissionId: triggerSubmissionId,
                    config,
                    triggerData: {
                      ...execution.trigger_data,
                      formId: triggerFormId,
                      submissionData: execution.trigger_data?.submissionData || {},
                    },
                  })
                  nodeOutputData = { ...output, fieldDetails: results }
                } else if (isTargetFormDifferent) {
                  // Bulk update all submissions in target form for each field
                  console.log('🔄 Performing bulk update on target form:', config.targetFormId)
                  
                  let totalUpdated = 0
                  for (const [fieldId, newValue] of Object.entries(fieldValueMap)) {
                    const { data: rpcResult, error: rpcError } = await supabase.rpc('bulk_update_submission_field', {
                      _form_id: config.targetFormId,
                      _field_id: fieldId,
                      _new_value: newValue
                    })
                    
                    if (rpcError) {
                      console.error('❌ Bulk update error for field:', fieldId, rpcError)
                    } else {
                      totalUpdated = Math.max(totalUpdated, rpcResult || 0)
                    }
                  }
                  
                  console.log(`✅ Bulk updated ${totalUpdated} records with ${successfulUpdates.length} field(s)`)
                  nodeOutputData = {
                    updatedCount: totalUpdated,
                    targetFormId: config.targetFormId,
                    fieldsUpdated: successfulUpdates.length,
                    fieldDetails: results,
                    success: true
                  }
                } else {
                  // Update only the trigger submission
                  if (!triggerSubmissionId) {
                    throw new Error('Cannot update trigger submission: no submission ID')
                  }
                  
                  console.log('📝 Updating trigger submission:', triggerSubmissionId)
                  
                  // Get current submission data
                  const { data: currentSubmission, error: fetchError } = await supabase
                    .from('form_submissions')
                    .select('submission_data')
                    .eq('id', triggerSubmissionId)
                    .single()
                  
                  if (fetchError) {
                    throw new Error(`Failed to fetch submission: ${fetchError.message}`)
                  }
                  
                  const currentData = currentSubmission?.submission_data || {}
                  const updatedData = {
                    ...(typeof currentData === 'object' ? currentData : {}),
                    ...fieldValueMap
                  }
                  
                  // Update the submission
                  const { error: updateError } = await supabase
                    .from('form_submissions')
                    .update({ submission_data: updatedData })
                    .eq('id', triggerSubmissionId)
                  
                  if (updateError) {
                    throw new Error(`Failed to update submission: ${updateError.message}`)
                  }
                  
                  // Log field changes to record_field_history
                  try {
                    const workflowCreatorId = await getWorkflowCreatorId(supabase, execution.workflow_id)
                    const changedBy = formatWorkflowChangedBy(workflowCreatorId)
                    
                    const historyChanges: Array<{ fieldId: string; fieldLabel: string; oldValue: string | null; newValue: string | null }> = []
                    
                    for (const [fieldId, newValue] of Object.entries(fieldValueMap)) {
                      const oldValue = currentData[fieldId]
                      const oldStr = formatDisplayValue(oldValue)
                      const newStr = formatDisplayValue(newValue)
                      
                      if (oldStr !== newStr) {
                        // Find the field label from the results array
                        const fieldResult = results.find(r => r.fieldId === fieldId)
                        historyChanges.push({
                          fieldId,
                          fieldLabel: fieldResult?.fieldName || fieldId,
                          oldValue: oldStr,
                          newValue: newStr
                        })
                      }
                    }
                    
                    await logRecordFieldChanges(supabase, triggerSubmissionId, historyChanges, changedBy, 'updated')
                  } catch (historyError) {
                    console.error('Failed to log field changes to history:', historyError)
                    // Don't fail the action if history logging fails
                  }
                  
                  console.log(`✅ Successfully updated ${successfulUpdates.length} field(s) in trigger submission`)
                  nodeOutputData = {
                    submissionId: triggerSubmissionId,
                    fieldsUpdated: successfulUpdates.length,
                    fieldDetails: results,
                    success: true
                  }
                }
              } else if (actionType === 'create_record') {
                // Execute create record action
                console.log('📝 Executing create_record action in edge function')
                
                const triggerSubmissionData = execution.trigger_data?.submissionData || {}
                const triggerSubmissionId = execution.trigger_data?.submissionId
                const triggerFormId = execution.trigger_data?.formId
                const submitterId = execution.submitter_id || execution.trigger_data?.submitterId
                
                if (!config.targetFormId) {
                  throw new Error('Missing target form ID for create record action')
                }
                
                // Get record count (default to 1, max 100)
                const recordCount = Math.min(Math.max(config.recordCount || 1, 1), 100)
                const createdRecords: Array<{id: string, submission_ref_id: string}> = []
                
                console.log(`📊 Creating ${recordCount} records for form ${config.targetFormId}`)
                
                // Determine submitter
                let recordSubmitterId = submitterId
                if (config.setSubmittedBy === 'specific_user' && config.specificSubmitterId) {
                  recordSubmitterId = config.specificSubmitterId
                } else if (config.setSubmittedBy === 'system') {
                  recordSubmitterId = null
                }
                
                const initialStatus = config.initialStatus || 'pending'
                
                // Fetch trigger submission's ref_id for cross-reference if needed
                let triggerSubmissionRefId: string | null = null
                if (config.enableCrossRefLinking && config.crossReferenceFieldId && triggerSubmissionId) {
                  const { data: triggerSub } = await supabase
                    .from('form_submissions')
                    .select('submission_ref_id')
                    .eq('id', triggerSubmissionId)
                    .maybeSingle()
                  
                  triggerSubmissionRefId = triggerSub?.submission_ref_id || null
                }
                
                for (let i = 0; i < recordCount; i++) {
                  // Build submission data from config
                  const newSubmissionData: Record<string, any> = {}
                  
                  // Handle field_mapping mode (maps fields from trigger form to target form)
                  if (config.fieldConfigMode === 'field_mapping' && config.fieldMappings) {
                    for (const mapping of config.fieldMappings) {
                      if (mapping.sourceFieldId && mapping.targetFieldId) {
                        const value = triggerSubmissionData[mapping.sourceFieldId]
                        if (value !== undefined && value !== null && value !== '') {
                          newSubmissionData[mapping.targetFieldId] = value
                        }
                      }
                    }
                  }
                  
                  // Handle field_values mode OR apply fieldValues on top of mapping
                  // fieldValues can contain both static and dynamic values
                  if (config.fieldValues && Array.isArray(config.fieldValues)) {
                    for (const fieldValue of config.fieldValues) {
                      if (!fieldValue.fieldId) continue
                      
                      let value: any
                      if (fieldValue.valueType === 'static') {
                        value = fieldValue.staticValue
                      } else if (fieldValue.valueType === 'dynamic') {
                        // Try dynamicValuePath first (new format), then dynamicFieldId (legacy)
                        const dynamicPath = fieldValue.dynamicValuePath || fieldValue.dynamicFieldId
                        if (dynamicPath && dynamicPath in triggerSubmissionData) {
                          value = triggerSubmissionData[dynamicPath]
                        }
                      }
                      
                      if (value !== undefined && value !== null && value !== '') {
                        newSubmissionData[fieldValue.fieldId] = value
                      }
                    }
                  }
                  
                  // Handle cross-reference linking
                  if (config.enableCrossRefLinking && config.crossReferenceFieldId && triggerSubmissionRefId) {
                    newSubmissionData[config.crossReferenceFieldId] = [{
                      submission_ref_id: triggerSubmissionRefId,
                      form_id: triggerFormId
                    }]
                  }
                  
                  console.log(`📝 Creating record ${i + 1}/${recordCount} with ${Object.keys(newSubmissionData).length} fields`)
                  
                  const { data: newRecord, error: createError } = await supabase
                    .from('form_submissions')
                    .insert({
                      form_id: config.targetFormId,
                      submission_data: newSubmissionData,
                      submitted_by: recordSubmitterId,
                      approval_status: initialStatus
                    })
                    .select('id, submission_ref_id')
                    .single()
                  
                  if (createError) {
                    throw new Error(`Failed to create record ${i + 1}: ${createError.message}`)
                  }
                  
                  createdRecords.push(newRecord)
                  console.log(`✅ Created record ${i + 1}: ${newRecord.id}`)
                  
                  // Log creation to record_field_history
                  try {
                    const workflowCreatorId = await getWorkflowCreatorId(supabase, execution.workflow_id)
                    const changedBy = formatWorkflowChangedBy(workflowCreatorId)
                    
                    const historyChanges: Array<{ fieldId: string; fieldLabel: string; oldValue: string | null; newValue: string | null }> = []
                    
                    // Log all initial field values as created
                    for (const [fieldId, value] of Object.entries(newSubmissionData)) {
                      // Try to get field label from config
                      let fieldLabel = fieldId
                      if (config.fieldValues) {
                        const fieldConfig = config.fieldValues.find((f: any) => f.fieldId === fieldId)
                        if (fieldConfig?.fieldLabel) {
                          fieldLabel = fieldConfig.fieldLabel
                        }
                      }
                      if (config.fieldMappings) {
                        const mapping = config.fieldMappings.find((m: any) => m.targetFieldId === fieldId)
                        if (mapping?.targetFieldLabel) {
                          fieldLabel = mapping.targetFieldLabel
                        }
                      }
                      
                      historyChanges.push({
                        fieldId,
                        fieldLabel,
                        oldValue: null,
                        newValue: formatDisplayValue(value)
                      })
                    }
                    
                    await logRecordFieldChanges(supabase, newRecord.id, historyChanges, changedBy, 'created')
                  } catch (historyError) {
                    console.error('Failed to log record creation to history:', historyError)
                    // Don't fail the action if history logging fails
                  }
                }
                
                console.log(`✅ Successfully created ${createdRecords.length} records`)
                nodeOutputData = {
                  createdRecordIds: createdRecords.map(r => r.id),
                  createdRecords: createdRecords,
                  recordCount: createdRecords.length,
                  targetFormId: config.targetFormId,
                  success: true
                }
              } else if (actionType === 'create_linked_record') {
                // Execute create linked record action
                console.log('🔗 Executing create_linked_record action in edge function')
                console.log('📋 Create linked record config:', JSON.stringify(config))
                
                const triggerSubmissionData = execution.trigger_data?.submissionData || {}
                const triggerSubmissionId = execution.trigger_data?.submissionId
                const triggerFormId = execution.trigger_data?.formId
                const submitterId = execution.submitter_id || execution.trigger_data?.submitterId
                
                // Support both naming conventions: crossRefFieldId (edge) and crossReferenceFieldId (client)
                const crossRefFieldId = config.crossRefFieldId || config.crossReferenceFieldId
                const targetFormId = config.targetFormId
                
                console.log('📋 Resolved crossRefFieldId:', crossRefFieldId)
                console.log('📋 Resolved targetFormId:', targetFormId)
                
                if (!crossRefFieldId || !targetFormId) {
                  throw new Error(`Missing required configuration for create linked record. crossRefFieldId: ${crossRefFieldId}, targetFormId: ${targetFormId}`)
                }
                
                // Get trigger submission's ref ID
                const { data: triggerSub } = await supabase
                  .from('form_submissions')
                  .select('submission_ref_id')
                  .eq('id', triggerSubmissionId)
                  .single()
                
                if (!triggerSub?.submission_ref_id) {
                  throw new Error('Could not find trigger submission ref ID')
                }
                
                const recordCount = config.recordCount || 1
                const createdRecords: Array<{id: string, submission_ref_id: string}> = []
                
                for (let i = 0; i < recordCount; i++) {
                  // Build submission data for child record
                  const childSubmissionData: Record<string, any> = {}
                  
                  // Set the child cross-reference field to point back to parent
                  if (config.childCrossRefFieldId) {
                    childSubmissionData[config.childCrossRefFieldId] = [{
                      submission_ref_id: triggerSub.submission_ref_id,
                      form_id: triggerFormId
                    }]
                  }
                  
                  // Apply field mappings if any
                  if (config.fieldMappings) {
                    for (const mapping of config.fieldMappings) {
                      if (mapping.sourceFieldId && mapping.targetFieldId) {
                        const value = triggerSubmissionData[mapping.sourceFieldId]
                        if (value !== undefined) {
                          childSubmissionData[mapping.targetFieldId] = value
                        }
                      }
                    }
                  }
                  
                  // Apply field values if any
                  if (config.fieldValues) {
                    for (const fieldValue of config.fieldValues) {
                      if (!fieldValue.fieldId) continue
                      
                      if (fieldValue.valueType === 'static') {
                        childSubmissionData[fieldValue.fieldId] = fieldValue.staticValue
                      } else if (fieldValue.valueType === 'dynamic' && fieldValue.dynamicFieldId) {
                        const value = triggerSubmissionData[fieldValue.dynamicFieldId]
                        if (value !== undefined) {
                          childSubmissionData[fieldValue.fieldId] = value
                        }
                      }
                    }
                  }
                  
                  const initialStatus = config.initialStatus || 'pending'
                  
                  const { data: newRecord, error: createError } = await supabase
                    .from('form_submissions')
                    .insert({
                      form_id: targetFormId,
                      submission_data: childSubmissionData,
                      submitted_by: submitterId,
                      approval_status: initialStatus
                    })
                    .select('id, submission_ref_id')
                    .single()
                  
                  if (createError) {
                    console.error('❌ Error creating linked record:', createError)
                    continue
                  }
                  
                  createdRecords.push({
                    id: newRecord.id,
                    submission_ref_id: newRecord.submission_ref_id || ''
                  })
                  console.log(`✅ Linked record ${i + 1}/${recordCount} created:`, newRecord.id)
                }
                
                // Update parent's cross-reference field with created records
                if (createdRecords.length > 0 && crossRefFieldId) {
                  const { data: currentParent } = await supabase
                    .from('form_submissions')
                    .select('submission_data')
                    .eq('id', triggerSubmissionId)
                    .single()
                  
                  if (currentParent) {
                    const currentData = currentParent.submission_data || {}
                    const existingRefs = (currentData as any)[crossRefFieldId] || []
                    
                    let mergedRefs: any[] = Array.isArray(existingRefs) ? [...existingRefs] : []
                    
                    for (const record of createdRecords) {
                      mergedRefs.push({
                        submission_ref_id: record.submission_ref_id,
                        form_id: targetFormId
                      })
                    }
                    
                    const updatedData = {
                      ...(typeof currentData === 'object' ? currentData : {}),
                      [crossRefFieldId]: mergedRefs
                    }
                    
                    await supabase
                      .from('form_submissions')
                      .update({ submission_data: updatedData })
                      .eq('id', triggerSubmissionId)
                    
                    console.log(`✅ Updated parent cross-ref field with ${createdRecords.length} new records`)
                  }
                }
                
                nodeOutputData = {
                  createdCount: createdRecords.length,
                  requestedCount: recordCount,
                  createdRecordIds: createdRecords.map(r => r.id),
                  targetFormId: targetFormId,
                  success: true
                }
              } else if (actionType === 'update_linked_records') {
                // Execute update linked records action
                console.log('🔄 Executing update_linked_records action in edge function')
                
                const triggerSubmissionData = execution.trigger_data?.submissionData || {}
                const triggerSubmissionId = execution.trigger_data?.submissionId
                
                // Support both crossRefFieldId and crossReferenceFieldId (UI uses the latter)
                const crossRefFieldId = config.crossRefFieldId || config.crossReferenceFieldId
                
                const normalizeConfigArray = (value: any): any[] => {
                  if (Array.isArray(value)) return value
                  if (typeof value === 'string') {
                    try {
                      const parsed = JSON.parse(value)
                      return Array.isArray(parsed) ? parsed : []
                    } catch {
                      return []
                    }
                  }
                  return []
                }

                const fieldMappings = normalizeConfigArray(config.fieldMappings)
                const fieldValues = normalizeConfigArray(config.fieldValues)
                const mode = config.fieldConfigMode || 'field_mapping'
                const useMappings = mode === 'field_mapping' || mode === 'both' || (!config.fieldConfigMode && fieldMappings.length > 0)
                const useValues = mode === 'field_values' || mode === 'both' || (!config.fieldConfigMode && fieldValues.length > 0)

                console.log('📋 update_linked_records config summary:', JSON.stringify({
                  crossRefFieldId,
                  mode,
                  fieldMappingsCount: fieldMappings.length,
                  fieldValuesCount: fieldValues.length,
                  useMappings,
                  useValues,
                }))

                if (!crossRefFieldId || (!useMappings && !useValues) || (useMappings && fieldMappings.length === 0 && !useValues) || (useValues && fieldValues.length === 0 && !useMappings)) {
                  throw new Error('Missing required configuration for update linked records')
                }
                
                console.log(`📋 Cross-reference field ID: ${crossRefFieldId}`)
                
                // Get linked records from cross-reference field
                const crossRefValue = triggerSubmissionData[crossRefFieldId]
                if (!crossRefValue) {
                  console.log('⚠️ No linked records in cross-reference field')
                  nodeOutputData = { 
                    message: 'No linked records to update',
                    updatedCount: 0,
                    success: true
                  }
                } else {
                  // Extract submission ref IDs
                  let linkedRefIds: string[] = []
                  
                  if (Array.isArray(crossRefValue)) {
                    linkedRefIds = crossRefValue
                      .map(v => typeof v === 'string' ? v : v?.submission_ref_id)
                      .filter((v): v is string => !!v)
                  } else if (typeof crossRefValue === 'string') {
                    linkedRefIds = [crossRefValue]
                  } else if (crossRefValue?.submission_ref_id) {
                    linkedRefIds = [crossRefValue.submission_ref_id]
                  }
                  
                  console.log(`📋 Found ${linkedRefIds.length} linked records to potentially update`)
                  
                  const filter = config.linkedRecordFilter
                  const hasFilter = Boolean(filter && (filter.conditions?.length || filter.logic?.trim()))
                  let parentRef = execution.trigger_data?.submission_ref_id
                  if (hasFilter && triggerSubmissionId && !parentRef && (filter.conditions || []).some((c: any) => c.valueType === 'parent' && c.parentField === '__ref')) {
                    const { data: parent, error: parentError } = await supabase.from('form_submissions')
                      .select('submission_ref_id').eq('id', triggerSubmissionId).maybeSingle()
                    if (parentError) throw new Error(parentError.message)
                    parentRef = parent?.submission_ref_id
                  }
                  const filterIdentity = hasFilter && filterNeedsContext(filter)
                    ? await loadFilterIdentity(supabase, filter, { submissionId: triggerSubmissionId, workflowId: execution.workflow_id, triggerData: execution.trigger_data })
                    : {}
                  const matchesFilter = compileLinkedRecordFilter(filter, triggerSubmissionData, {
                    ...filterIdentity,
                    id: triggerSubmissionId,
                    submission_ref_id: parentRef || filterIdentity.submission_ref_id,
                  })

                  // Get linked submissions
                  let linkedQuery = supabase
                    .from('form_submissions')
                    .select('id, submission_ref_id, submission_data, form_id, approval_status, submitted_at, submitted_by')
                    .in('submission_ref_id', linkedRefIds)
                  if (hasFilter && config.targetFormId) linkedQuery = linkedQuery.eq('form_id', config.targetFormId)
                  const { data: linkedSubmissions, error: fetchError } = await linkedQuery

                  if (fetchError) {
                    throw new Error(`Failed to fetch linked submissions: ${fetchError.message}`)
                  }
                  
                  let updatedCount = 0
                  for (const linkedSub of linkedSubmissions || []) {
                    if (hasFilter && !matchesFilter(linkedSub)) continue
                    const currentData = linkedSub.submission_data || {}
                    const updatedData = { ...(typeof currentData === 'object' ? currentData : {}) }
                    
                    // Apply field mappings
                    if (useMappings) {
                      for (const mapping of fieldMappings) {
                        if (mapping.sourceFieldId && mapping.targetFieldId) {
                          const sourceValue = triggerSubmissionData[mapping.sourceFieldId]
                          if (sourceValue !== undefined) {
                            updatedData[mapping.targetFieldId] = sourceValue
                          }
                        }
                      }
                    }

                    // Apply static / dynamic field values
                    if (useValues) {
                      for (const fv of fieldValues) {
                        if (!fv?.fieldId) continue
                        let value: any = undefined
                        if (fv.valueType === 'static') {
                          value = fv.staticValue
                        } else if (fv.valueType === 'dynamic') {
                          const dynamicPath = fv.dynamicValuePath
                          if (dynamicPath && dynamicPath in triggerSubmissionData) {
                            value = triggerSubmissionData[dynamicPath]
                          }
                        }
                        if (value !== undefined) {
                          updatedData[fv.fieldId] = value
                        }
                      }
                    }
                    
                    const { error: updateError } = await supabase
                      .from('form_submissions')
                      .update({ submission_data: updatedData })
                      .eq('id', linkedSub.id)
                    
                    if (updateError) {
                      console.error(`❌ Error updating linked record ${linkedSub.id}:`, updateError)
                      continue
                    }
                    
                    updatedCount++
                    console.log(`✅ Updated linked record: ${linkedSub.id}`)
                  }
                  
                  nodeOutputData = {
                    updatedCount,
                    totalLinked: linkedRefIds.length,
                    success: true
                  }
                }
              } else {
                // For other action types, mark as completed since we can't execute them from edge function
                console.log(`⚠️ Action type ${actionType} not supported in edge function, marking as completed`)
                nodeOutputData = { 
                  message: `Action type ${actionType} executed via edge function resume`,
                  success: true
                }
              }
              
              // After action completion, fetch and queue the next connected nodes
              const { data: actionNextConns, error: actionConnError } = await supabase
                .from('workflow_connections')
                .select('target_node_id')
                .eq('source_node_id', nodeData.id)
              
              if (!actionConnError && actionNextConns && actionNextConns.length > 0) {
                const nextIds = actionNextConns.map(c => c.target_node_id)
                const { data: nextActionNodes, error: nextError } = await supabase
                  .from('workflow_nodes')
                  .select('*')
                  .in('id', nextIds)
                
                if (!nextError && nextActionNodes && nextActionNodes.length > 0) {
                  console.log(`➕ Queuing ${nextActionNodes.length} nodes after action node`)
                  for (const nextNode of nextActionNodes as WorkflowNode[]) {
                    if (!processedNodeIds.has(nextNode.id)) {
                      nodeQueue.push(nextNode)
                      console.log(`   ➕ Added: ${nextNode.label} (${nextNode.node_type})`)
                    }
                  }
                }
              }
            } else if (nodeData.node_type === 'condition') {
              // Execute condition node - evaluate conditions and determine next branch
              console.log('🔀 Evaluating condition node')
              
              const conditionConfig = nodeData.config as any
              const legacyConditions = conditionConfig?.conditions || []
              const enhancedCondition = conditionConfig?.enhancedCondition
              let triggerData = execution.trigger_data || {}
              let submissionData = triggerData.submissionData || {}
              
              console.log(`📋 Condition config:`, JSON.stringify(conditionConfig, null, 2))
              console.log(`📋 Has enhancedCondition: ${!!enhancedCondition}`)
              console.log(`📋 Legacy conditions count: ${legacyConditions.length}`)
              
              // *** LOOP-BACK SUPPORT: Fetch LATEST submission data ***
              // This is critical for loop-back scenarios where we need to detect manual changes
              const submissionId = execution.trigger_submission_id || triggerData.submissionId
              if (submissionId) {
                console.log(`🔄 Fetching latest submission data for: ${submissionId}`)
                const { data: latestSubmission, error: fetchSubError } = await supabase
                  .from('form_submissions')
                  .select('submission_data, submitted_at, approval_status')
                  .eq('id', submissionId)
                  .single()
                
                if (!fetchSubError && latestSubmission) {
                  const latestData = latestSubmission.submission_data as Record<string, any>
                  console.log(`✅ Got latest submission data, comparing with original...`)
                  
                  // Check if data has changed
                  const originalDataStr = JSON.stringify(submissionData)
                  const latestDataStr = JSON.stringify(latestData)
                  
                  if (originalDataStr !== latestDataStr) {
                    console.log(`🔄 Submission data has CHANGED since workflow started!`)
                    console.log(`   Original keys: ${Object.keys(submissionData).length}`)
                    console.log(`   Latest keys: ${Object.keys(latestData).length}`)
                    
                    // Log which fields changed
                    for (const key of Object.keys(latestData)) {
                      if (JSON.stringify(submissionData[key]) !== JSON.stringify(latestData[key])) {
                        console.log(`   📝 Field changed: ${key}`)
                        console.log(`      Original: ${JSON.stringify(submissionData[key])}`)
                        console.log(`      Latest: ${JSON.stringify(latestData[key])}`)
                      }
                    }
                  } else {
                    console.log(`ℹ️ Submission data unchanged`)
                  }
                  
                  // Use the latest data for condition evaluation
                  submissionData = latestData
                  
                  // Update trigger_data with latest submission data for subsequent nodes
                  triggerData = {
                    ...triggerData,
                    submissionData: latestData,
                    approvalStatus: latestSubmission.approval_status,
                    dataRefreshedAt: new Date().toISOString()
                  }
                  
                  // Update execution with refreshed trigger data
                  await supabase
                    .from('workflow_executions')
                    .update({
                      trigger_data: triggerData,
                      execution_data: {
                        ...execution.execution_data,
                        lastDataRefresh: new Date().toISOString(),
                        dataRefreshCount: ((execution.execution_data as any)?.dataRefreshCount || 0) + 1
                      }
                    })
                    .eq('id', execution.id)
                    
                } else if (fetchSubError) {
                  console.log(`⚠️ Could not fetch latest submission: ${fetchSubError.message}`)
                }
              }
              
              const preparedConditions = await prepareTypedConditions(() => supabase,
                enhancedCondition ? { enhancedCondition } : { conditions: legacyConditions }, {
                  formData: submissionData,
                  triggerData,
                  submissionId,
                  submitterId: execution.submitter_id,
                  workflowId: execution.workflow_id,
                  executionId: execution.id,
                })

              // Helper function to get field value from nested data
              const getFieldValue = (fieldPath: string, data: any): any => {
                if (!fieldPath || !data) return undefined
                
                // First check direct property
                if (data.hasOwnProperty(fieldPath)) {
                  return data[fieldPath]
                }
                
                // Check in submissionData
                if (data.submissionData && data.submissionData.hasOwnProperty(fieldPath)) {
                  return data.submissionData[fieldPath]
                }
                
                // Try nested path
                const parts = fieldPath.split('.')
                let value = data
                for (const part of parts) {
                  if (value && typeof value === 'object' && part in value) {
                    value = value[part]
                  } else {
                    return undefined
                  }
                }
                return value
              }
              
              // Normalize a single value for comparison
              const normalizeValue = (v: any): string => {
                if (v === null || v === undefined) return ''
                if (typeof v === 'boolean') return v.toString()
                if (typeof v === 'object' && !Array.isArray(v)) {
                  // For objects like {label, value}, extract the value
                  if ('value' in v) return String(v.value).toLowerCase().trim()
                  if ('id' in v) return String(v.id).toLowerCase().trim()
                  return JSON.stringify(v).toLowerCase()
                }
                return String(v).toLowerCase().trim()
              }
              
              // Helper to extract array of normalized values from a field value (handles arrays and submission-access objects)
              // Also strips "user:" and "group:" prefixes from condition values for comparison with raw UUIDs
              const getArrayValues = (v: any): string[] => {
                if (Array.isArray(v)) {
                  // Flatten nested objects in arrays - extract value/id if present
                  return v.map(item => {
                    if (typeof item === 'object' && item !== null) {
                      if ('value' in item) return String(item.value).toLowerCase().trim()
                      if ('id' in item) return String(item.id).toLowerCase().trim()
                    }
                    // Strip user:/group: prefix if present (condition format uses these prefixes)
                    const strVal = String(item).toLowerCase().trim()
                    if (strVal.startsWith('user:')) return strVal.substring(5)
                    if (strVal.startsWith('group:')) return strVal.substring(6)
                    return strVal
                  })
                }
                // Handle submission-access field format {users: [], groups: []}
                if (typeof v === 'object' && v !== null) {
                  const results: string[] = []
                  if ('users' in v && Array.isArray(v.users)) {
                    results.push(...v.users.map((u: any) => normalizeValue(u)))
                  }
                  if ('groups' in v && Array.isArray(v.groups)) {
                    results.push(...v.groups.map((g: any) => normalizeValue(g)))
                  }
                  if (results.length > 0) return results
                }
                // Handle single string value - strip prefix if present
                const strVal = normalizeValue(v)
                if (strVal.startsWith('user:')) return [strVal.substring(5)]
                if (strVal.startsWith('group:')) return [strVal.substring(6)]
                return [strVal]
              }
              
              // Check if value is an array-like type (array or submission-access object)
              const isArrayField = (v: any): boolean => {
                if (Array.isArray(v)) return true
                if (typeof v === 'object' && v !== null && ('users' in v || 'groups' in v)) return true
                return false
              }
              
              // Compare values with proper array handling and date/time operators
              const compareValues = (left: any, right: any, operator: string): boolean => {
                const isLeftArray = isArrayField(left)
                
                // Parse right operand if it's a JSON string (for multi-select conditions)
                // Note: This might already be parsed by the caller, but we parse again for safety
                let parsedRight = right
                if (typeof right === 'string' && (right.startsWith('[') || right.startsWith('{'))) {
                  try {
                    parsedRight = JSON.parse(right)
                  } catch {
                    // Keep as string if not valid JSON
                  }
                }
                // Check if right operand is array-like (including submission-access format)
                const isRightArray = isArrayField(parsedRight)
                
                const rightStr = normalizeValue(right)
                
                // Log comparison details for debugging
                console.log(`   🔍 compareValues: operator=${operator}, isLeftArray=${isLeftArray}, isRightArray=${isRightArray}`)
                if (isLeftArray || isRightArray) {
                  const leftVals = isLeftArray ? getArrayValues(left) : [normalizeValue(left)]
                  const rightVals = isRightArray ? getArrayValues(parsedRight) : [rightStr]
                  console.log(`   🔍 Left values: ${JSON.stringify(leftVals)}, Right values: ${JSON.stringify(rightVals)}`)
                }
                
                // Helper to parse date values - handles date-only strings properly
                const parseDateValue = (value: any): Date | null => {
                  if (!value) return null
                  if (value instanceof Date) return value
                  const strValue = String(value).trim()
                  if (!strValue) return null
                  
                  // Check if it's a date-only string (YYYY-MM-DD format)
                  // For date-only strings, parse as local date to avoid timezone issues
                  const dateOnlyMatch = strValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)
                  if (dateOnlyMatch) {
                    const year = parseInt(dateOnlyMatch[1], 10)
                    const month = parseInt(dateOnlyMatch[2], 10) - 1 // JS months are 0-indexed
                    const day = parseInt(dateOnlyMatch[3], 10)
                    const date = new Date(year, month, day)
                    if (!isNaN(date.getTime())) return date
                  }
                  
                  const date = new Date(strValue)
                  if (!isNaN(date.getTime())) return date
                  return null
                }
                
                // Helper to normalize time strings
                const normalizeTime = (timeStr: string): string => {
                  if (!timeStr) return ''
                  // Handle ISO datetime strings - extract time part
                  if (timeStr.includes('T')) {
                    const timePart = timeStr.split('T')[1]
                    if (timePart) {
                      const parts = timePart.split(':').map(p => p.replace(/[^\d]/g, '').padStart(2, '0'))
                      while (parts.length < 3) parts.push('00')
                      return parts.slice(0, 3).join(':')
                    }
                  }
                  const parts = timeStr.split(':').map(p => p.padStart(2, '0'))
                  while (parts.length < 3) parts.push('00')
                  return parts.slice(0, 3).join(':')
                }
                
                // Check if value is time format
                const isTimeValue = (value: any): boolean => {
                  if (typeof value !== 'string') return false
                  return /^\d{1,2}:\d{2}(:\d{2})?$/.test(value.trim())
                }
                
                // Get date ranges for relative operators
                const getDateRanges = () => {
                  const now = new Date()
                  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
                  const tomorrow = new Date(today.getTime() + 86400000)
                  return {
                    today: { start: today, end: tomorrow },
                    yesterday: { start: new Date(today.getTime() - 86400000), end: today },
                    tomorrow: { start: tomorrow, end: new Date(tomorrow.getTime() + 86400000) },
                    currentWeek: { start: new Date(today.getTime() - today.getDay() * 86400000), end: new Date(today.getTime() + (7 - today.getDay()) * 86400000) },
                    lastWeek: { start: new Date(today.getTime() - (today.getDay() + 7) * 86400000), end: new Date(today.getTime() - today.getDay() * 86400000) },
                    nextWeek: { start: new Date(today.getTime() + (7 - today.getDay()) * 86400000), end: new Date(today.getTime() + (14 - today.getDay()) * 86400000) },
                    currentMonth: { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now.getFullYear(), now.getMonth() + 1, 1) },
                    lastMonth: { start: new Date(now.getFullYear(), now.getMonth() - 1, 1), end: new Date(now.getFullYear(), now.getMonth(), 1) },
                    nextMonth: { start: new Date(now.getFullYear(), now.getMonth() + 1, 1), end: new Date(now.getFullYear(), now.getMonth() + 2, 1) },
                    currentYear: { start: new Date(now.getFullYear(), 0, 1), end: new Date(now.getFullYear() + 1, 0, 1) },
                    lastYear: { start: new Date(now.getFullYear() - 1, 0, 1), end: new Date(now.getFullYear(), 0, 1) }
                  }
                }
                
                switch (operator) {
                  case 'equals':
                  case '==':
                    // Handle time value comparison for equals
                    if (isTimeValue(left) || isTimeValue(right)) {
                      const leftTime = normalizeTime(String(left))
                      const rightTime = normalizeTime(String(right))
                      console.log(`   🕐 Time comparison: ${leftTime} === ${rightTime}`)
                      return leftTime === rightTime
                    }
                    if (isLeftArray && isRightArray) {
                      // Both are arrays - check if ALL right values are in left AND same length (exact match)
                      const leftValues = getArrayValues(left)
                      const rightValues = getArrayValues(parsedRight)
                      console.log(`   🔍 Array comparison: leftLen=${leftValues.length}, rightLen=${rightValues.length}`)
                      // For exact equality, lengths must match and all right values must be in left
                      if (leftValues.length !== rightValues.length) {
                        console.log(`   🔍 Length mismatch - returning FALSE`)
                        return false
                      }
                      const result = rightValues.every(rv => leftValues.includes(rv))
                      console.log(`   🔍 All values match: ${result}`)
                      return result
                    }
                    if (isLeftArray) {
                      // Left is array, right is single value - check if ONLY that value exists in array
                      const leftValues = getArrayValues(left)
                      // For equality, array should have exactly that one value
                      const result = leftValues.length === 1 && leftValues.includes(rightStr)
                      console.log(`   🔍 Left array vs single: result=${result}`)
                      return result
                    }
                    if (isRightArray) {
                      // Left is single value, right is array - check if left value is the ONLY value expected
                      const rightValues = getArrayValues(parsedRight)
                      const result = rightValues.length === 1 && rightValues.includes(normalizeValue(left))
                      console.log(`   🔍 Single vs right array: result=${result}`)
                      return result
                    }
                    return normalizeValue(left) === rightStr
                  case 'not_equals':
                  case '!=':
                    if (isLeftArray && isRightArray) {
                      // Both are arrays - NOT equal means different lengths or different values
                      const leftValues = getArrayValues(left)
                      const rightValues = getArrayValues(parsedRight)
                      if (leftValues.length !== rightValues.length) return true
                      return !rightValues.every(rv => leftValues.includes(rv))
                    }
                    if (isLeftArray) {
                      // For array fields with != single value, true if array has more/less than just that value
                      const leftValues = getArrayValues(left)
                      return leftValues.length !== 1 || !leftValues.includes(rightStr)
                    }
                    if (isRightArray) {
                      // Left is single value, right is array - not equal if not exactly that one value
                      const rightValues = getArrayValues(parsedRight)
                      return rightValues.length !== 1 || !rightValues.includes(normalizeValue(left))
                    }
                    return normalizeValue(left) !== rightStr
                  case 'contains':
                    if (isLeftArray) {
                      const leftValues = getArrayValues(left)
                      return leftValues.some(v => v.includes(rightStr))
                    }
                    return normalizeValue(left).includes(rightStr)
                  case 'not_contains':
                    if (isLeftArray) {
                      const leftValues = getArrayValues(left)
                      return !leftValues.some(v => v.includes(rightStr))
                    }
                    return !normalizeValue(left).includes(rightStr)
                  case 'greater_than':
                  case '>':
                    return parseFloat(normalizeValue(left)) > parseFloat(rightStr)
                  case 'less_than':
                  case '<':
                    return parseFloat(normalizeValue(left)) < parseFloat(rightStr)
                  case 'greater_than_or_equal':
                  case '>=':
                    return parseFloat(normalizeValue(left)) >= parseFloat(rightStr)
                  case 'less_than_or_equal':
                  case '<=':
                    return parseFloat(normalizeValue(left)) <= parseFloat(rightStr)
                  case 'exists':
                    if (isLeftArray) {
                      const leftValues = getArrayValues(left)
                      return leftValues.length > 0 && leftValues.some(v => v !== '')
                    }
                    return left !== undefined && left !== null && left !== ''
                  case 'not_exists':
                    if (isLeftArray) {
                      const leftValues = getArrayValues(left)
                      return leftValues.length === 0 || leftValues.every(v => v === '')
                    }
                    return left === undefined || left === null || left === ''
                  case 'starts_with':
                    if (isLeftArray) {
                      const leftValues = getArrayValues(left)
                      return leftValues.some(v => v.startsWith(rightStr))
                    }
                    return normalizeValue(left).startsWith(rightStr)
                  case 'ends_with':
                    if (isLeftArray) {
                      const leftValues = getArrayValues(left)
                      return leftValues.some(v => v.endsWith(rightStr))
                    }
                    return normalizeValue(left).endsWith(rightStr)
                  case 'in':
                  case 'not_in': {
                    const rightList = (isRightArray || Array.isArray(right))
                      ? getArrayValues(parsedRight)
                      : rightStr.split(',').map(s => s.trim().toLowerCase())
                    if (isLeftArray) {
                      const leftValues = getArrayValues(left)
                      const hasMatch = leftValues.some(lv => rightList.includes(lv))
                      return operator === 'in' ? hasMatch : !hasMatch
                    }
                    const leftNorm = normalizeValue(left)
                    const isIn = rightList.includes(leftNorm)
                    return operator === 'in' ? isIn : !isIn
                  }
                  // Date/Time operators
                  case 'after': {
                    console.log(`   📅 'after' operator: left=${left}, right=${right}`)
                    if (isTimeValue(left) && isTimeValue(right)) {
                      const result = normalizeTime(String(left)) > normalizeTime(String(right))
                      console.log(`   📅 Time comparison: ${normalizeTime(String(left))} > ${normalizeTime(String(right))} = ${result}`)
                      return result
                    }
                    const leftDate = parseDateValue(left), rightDate = parseDateValue(right)
                    console.log(`   📅 Date comparison: leftDate=${leftDate?.toISOString()}, rightDate=${rightDate?.toISOString()}`)
                    const result = leftDate && rightDate ? leftDate > rightDate : false
                    console.log(`   📅 Result: ${result}`)
                    return result
                  }
                  case 'before': {
                    console.log(`   📅 'before' operator: left=${left}, right=${right}`)
                    if (isTimeValue(left) && isTimeValue(right)) return normalizeTime(String(left)) < normalizeTime(String(right))
                    const leftDate = parseDateValue(left), rightDate = parseDateValue(right)
                    return leftDate && rightDate ? leftDate < rightDate : false
                  }
                  case 'on_or_after': {
                    console.log(`   📅 'on_or_after' operator: left=${left}, right=${right}`)
                    if (isTimeValue(left) && isTimeValue(right)) {
                      const result = normalizeTime(String(left)) >= normalizeTime(String(right))
                      console.log(`   📅 Time comparison: ${normalizeTime(String(left))} >= ${normalizeTime(String(right))} = ${result}`)
                      return result
                    }
                    const leftDate = parseDateValue(left), rightDate = parseDateValue(right)
                    console.log(`   📅 Date comparison: leftDate=${leftDate?.toISOString()}, rightDate=${rightDate?.toISOString()}`)
                    const result = leftDate && rightDate ? leftDate >= rightDate : false
                    console.log(`   📅 Result: ${result}`)
                    return result
                  }
                  case 'on_or_before': {
                    console.log(`   📅 'on_or_before' operator: left=${left}, right=${right}`)
                    if (isTimeValue(left) && isTimeValue(right)) return normalizeTime(String(left)) <= normalizeTime(String(right))
                    const leftDate = parseDateValue(left), rightDate = parseDateValue(right)
                    return leftDate && rightDate ? leftDate <= rightDate : false
                  }
                  case 'between': {
                    const parts = String(right).split(',').map(v => v.trim())
                    if (parts.length !== 2) return false
                    if (isTimeValue(left)) {
                      const lt = normalizeTime(String(left)), st = normalizeTime(parts[0]), et = normalizeTime(parts[1])
                      return lt >= st && lt <= et
                    }
                    const numVal = parseFloat(String(left))
                    if (!isNaN(numVal)) {
                      const ns = parseFloat(parts[0]), ne = parseFloat(parts[1])
                      if (!isNaN(ns) && !isNaN(ne)) return numVal >= ns && numVal <= ne
                    }
                    const ld = parseDateValue(left), sd = parseDateValue(parts[0]), ed = parseDateValue(parts[1])
                    return ld && sd && ed ? ld >= sd && ld <= ed : false
                  }
                  case 'is_today': { 
                    const d = parseDateValue(left)
                    console.log(`   📅 'is_today' operator: left=${left}, parsed=${d?.toISOString()}`)
                    if (!d) return false
                    const r = getDateRanges()
                    console.log(`   📅 Today range: ${r.today.start.toISOString()} to ${r.today.end.toISOString()}`)
                    const result = d >= r.today.start && d < r.today.end
                    console.log(`   📅 Result: ${result}`)
                    return result
                  }
                  case 'is_yesterday': { const d = parseDateValue(left); if (!d) return false; const r = getDateRanges(); return d >= r.yesterday.start && d < r.yesterday.end }
                  case 'is_tomorrow': { const d = parseDateValue(left); if (!d) return false; const r = getDateRanges(); return d >= r.tomorrow.start && d < r.tomorrow.end }
                  case 'is_current_week': { 
                    const d = parseDateValue(left)
                    console.log(`   📅 'is_current_week' operator: left=${left}, parsed=${d?.toISOString()}`)
                    if (!d) return false
                    const r = getDateRanges()
                    console.log(`   📅 Current week range: ${r.currentWeek.start.toISOString()} to ${r.currentWeek.end.toISOString()}`)
                    const result = d >= r.currentWeek.start && d < r.currentWeek.end
                    console.log(`   📅 Result: ${result}`)
                    return result
                  }
                  case 'is_last_week': { const d = parseDateValue(left); if (!d) return false; const r = getDateRanges(); return d >= r.lastWeek.start && d < r.lastWeek.end }
                  case 'is_next_week': { const d = parseDateValue(left); if (!d) return false; const r = getDateRanges(); return d >= r.nextWeek.start && d < r.nextWeek.end }
                  case 'is_current_month': { 
                    const d = parseDateValue(left)
                    console.log(`   📅 'is_current_month' operator: left=${left}, parsed=${d?.toISOString()}`)
                    if (!d) return false
                    const r = getDateRanges()
                    console.log(`   📅 Current month range: ${r.currentMonth.start.toISOString()} to ${r.currentMonth.end.toISOString()}`)
                    const result = d >= r.currentMonth.start && d < r.currentMonth.end
                    console.log(`   📅 Result: ${result}`)
                    return result
                  }
                  case 'is_last_month': { const d = parseDateValue(left); if (!d) return false; const r = getDateRanges(); return d >= r.lastMonth.start && d < r.lastMonth.end }
                  case 'is_next_month': { const d = parseDateValue(left); if (!d) return false; const r = getDateRanges(); return d >= r.nextMonth.start && d < r.nextMonth.end }
                  case 'is_current_year': { 
                    const d = parseDateValue(left)
                    console.log(`   📅 'is_current_year' operator: left=${left}, parsed=${d?.toISOString()}`)
                    if (!d) return false
                    const r = getDateRanges()
                    console.log(`   📅 Current year range: ${r.currentYear.start.toISOString()} to ${r.currentYear.end.toISOString()}`)
                    const result = d >= r.currentYear.start && d < r.currentYear.end
                    console.log(`   📅 Result: ${result}`)
                    return result
                  }
                  case 'is_last_year': { const d = parseDateValue(left); if (!d) return false; const r = getDateRanges(); return d >= r.lastYear.start && d < r.lastYear.end }
                  case 'last_n_days': {
                    const d = parseDateValue(left); if (!d) return false
                    const n = parseInt(String(right), 10); if (isNaN(n) || n <= 0) return false
                    const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
                    return d >= new Date(today.getTime() - n * 86400000) && d < new Date(today.getTime() + 86400000)
                  }
                  case 'next_n_days': {
                    const d = parseDateValue(left); if (!d) return false
                    const n = parseInt(String(right), 10); if (isNaN(n) || n <= 0) return false
                    const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
                    return d >= today && d < new Date(today.getTime() + (n + 1) * 86400000)
                  }
                  default:
                    if (isTypedWorkflowCondition({ operator })) {
                      return evaluateFallbackCondition(left, right, operator)
                    }
                    console.log(`⚠️ Unknown operator: ${operator}`)
                    return false
                }
              }
              
              // Check if a value is considered "empty" and should trigger waiting state
              const isEmptyValue = (v: any): boolean => {
                if (v === null || v === undefined) return true
                if (typeof v === 'string') {
                  const trimmed = v.trim().toLowerCase()
                  return trimmed === '' || trimmed === 'n/a' || trimmed === 'na' || trimmed === 'null' || trimmed === 'undefined'
                }
                if (Array.isArray(v) && v.length === 0) return true
                // Handle submission-access field format
                if (typeof v === 'object' && v !== null) {
                  if ('users' in v || 'groups' in v) {
                    const users = v.users || []
                    const groups = v.groups || []
                    return users.length === 0 && groups.length === 0
                  }
                }
                return false
              }
              
              // Result type for condition evaluation that includes waiting state
              type ConditionResult = { result: boolean; waiting: boolean; waitingField?: string }
              
              // Check if operator should bypass waiting logic (exists/not_exists are checking for emptiness intentionally)
              const shouldBypassWaiting = (operator: string): boolean => {
                return ['exists', 'not_exists'].includes(operator)
              }
              
              // Evaluate a single legacy condition with waiting support
              const evaluateLegacyConditionWithWaiting = (condition: any): ConditionResult => {
                const prepared = preparedConditions?.results.get(condition)
                if (prepared) return prepared
                const { field, operator, value } = condition
                
                // Try to get field value from submission data first, then trigger data
                let fieldValue = submissionData[field]
                if (fieldValue === undefined) {
                  fieldValue = getFieldValue(field, triggerData)
                }
                
                console.log(`📊 Evaluating legacy: ${field} ${operator} ${value} (actual: ${JSON.stringify(fieldValue)}, isArray: ${isArrayField(fieldValue)})`)
                
                // Check if field value is empty and should trigger waiting (unless operator is exists/not_exists)
                if (!shouldBypassWaiting(operator) && isEmptyValue(fieldValue)) {
                  console.log(`⏳ Field "${field}" has empty value, should wait for actual value`)
                  return { result: false, waiting: true, waitingField: field }
                }
                
                const result = compareValues(fieldValue, value, operator)
                console.log(`📊 Legacy condition result: ${result}`)
                
                return { result, waiting: false }
              }
              
              // Legacy wrapper for backward compatibility
              const evaluateLegacyCondition = (condition: any): boolean => {
                return evaluateLegacyConditionWithWaiting(condition).result
              }
              
              // Evaluate enhanced field-level condition with waiting support
              const evaluateFieldLevelConditionWithWaiting = (flc: any): ConditionResult => {
                const fieldId = flc?.fieldId
                const operator = flc?.operator
                const expectedValue = flc?.value
                const fieldType = flc?.fieldType
                
                // Empty/deferred conditions (e.g. AI Suggest Combination) pass through
                if (!fieldId || String(fieldId).trim() === '') {
                  console.log(`ℹ️ No fieldId in field-level condition — treating as always-true (deferred/unset)`)
                  return { result: true, waiting: false }
                }
                
                const prepared = preparedConditions?.results.get(flc)
                if (prepared) return prepared

                // Get field value from submission data using field ID
                let actualValue = submissionData[fieldId]
                
                // Parse expected value if it's a JSON string
                let parsedExpected = expectedValue
                if (typeof expectedValue === 'string' && (expectedValue.startsWith('[') || expectedValue.startsWith('{'))) {
                  try {
                    parsedExpected = JSON.parse(expectedValue)
                  } catch {
                    // Keep as string if not valid JSON
                  }
                }
                
                // Log detailed comparison info
                const actualArrayValues = isArrayField(actualValue) ? getArrayValues(actualValue) : null
                const expectedArrayValues = isArrayField(parsedExpected) ? getArrayValues(parsedExpected) : null
                console.log(`📊 Evaluating field-level: fieldId=${fieldId}, fieldType=${fieldType}, operator=${operator}`)
                console.log(`   Expected raw: ${JSON.stringify(expectedValue)}, parsed: ${JSON.stringify(parsedExpected)}, array values: ${JSON.stringify(expectedArrayValues)}`)
                console.log(`   Actual raw: ${JSON.stringify(actualValue)}, array values: ${JSON.stringify(actualArrayValues)}`)
                console.log(`   isActualArray: ${isArrayField(actualValue)}, isExpectedArray: ${isArrayField(parsedExpected)}`)
                
                // Check if field value is empty and should trigger waiting (unless operator is exists/not_exists)
                if (!shouldBypassWaiting(operator) && isEmptyValue(actualValue)) {
                  console.log(`⏳ Field "${fieldId}" has empty value, should wait for actual value`)
                  return { result: false, waiting: true, waitingField: fieldId }
                }
                
                // Use the unified compareValues function that handles arrays properly
                const resolvedExpected = parsedExpected && typeof parsedExpected === 'object' && !Array.isArray(parsedExpected)
                  && parsedExpected.__formFieldRef ? submissionData[parsedExpected.__formFieldRef] : parsedExpected
                const result = compareValues(actualValue, resolvedExpected, operator)
                console.log(`📊 Field-level condition result: ${result}`)
                
                return { result, waiting: false }
              }
              
              // Legacy wrapper for backward compatibility
              const evaluateFieldLevelCondition = (flc: any): boolean => {
                return evaluateFieldLevelConditionWithWaiting(flc).result
              }
              
              // Evaluate enhanced condition (new format) with waiting support
              const evaluateEnhancedConditionWithWaiting = (ec: any): ConditionResult => {
                if (!ec) return { result: true, waiting: false }
                
                const conditions = ec.conditions || []
                const useManualExpression = ec.useManualExpression
                const manualExpression = ec.manualExpression
                
                console.log(`📊 Enhanced condition: ${conditions.length} conditions, useManual=${useManualExpression}`)
                
                if (conditions.length === 0) {
                  // If single condition via fieldLevelCondition
                  if (ec.fieldLevelCondition) {
                    return evaluateFieldLevelConditionWithWaiting(ec.fieldLevelCondition)
                  }
                  console.log(`⚠️ No conditions in enhanced condition`)
                  return { result: true, waiting: false }
                }
                
                // Evaluate each condition and track waiting state
                const results: ConditionResult[] = []
                for (const cond of conditions) {
                  let condResult: ConditionResult = { result: false, waiting: false }
                  
                  if (cond.fieldLevelCondition) {
                    condResult = evaluateFieldLevelConditionWithWaiting(cond.fieldLevelCondition)
                  } else if (cond.fieldCondition) {
                    // Legacy field condition format
                    condResult = preparedConditions?.results.get(cond.fieldCondition) || evaluateLegacyConditionWithWaiting({
                      field: cond.fieldCondition.fieldId,
                      operator: cond.fieldCondition.operator,
                      value: cond.fieldCondition.value
                    })
                  }
                  
                  console.log(`   Condition ${cond.id}: result=${condResult.result}, waiting=${condResult.waiting}`)
                  results.push(condResult)
                }
                
                // Check if any condition is waiting for a value
                const waitingConditions = results.filter(r => r.waiting)
                if (waitingConditions.length > 0) {
                  // If any condition is waiting, the overall result is waiting
                  const waitingFields = waitingConditions.map(r => r.waitingField).filter(Boolean).join(', ')
                  console.log(`⏳ Enhanced condition has ${waitingConditions.length} conditions waiting for values: ${waitingFields}`)
                  return { result: false, waiting: true, waitingField: waitingFields }
                }
                
                // All conditions have actual values, evaluate normally
                const boolResults = results.map(r => r.result)
                
                // Handle manual expression like "1 AND 2" or "1 OR 2"
                if (useManualExpression && manualExpression) {
                  console.log(`📊 Evaluating manual expression: ${manualExpression}`)
                  try {
                    // Replace condition numbers with their results
                    let expr = manualExpression.toString()
                    for (let i = boolResults.length; i >= 1; i--) {
                      expr = expr.replace(new RegExp(`\\b${i}\\b`, 'g'), boolResults[i - 1] ? 'true' : 'false')
                    }
                    expr = expr.replace(/\bAND\b/gi, '&&').replace(/\bOR\b/gi, '||').replace(/\bNOT\b/gi, '!')
                    console.log(`   Parsed expression: ${expr}`)
                    const evalResult = Function('"use strict"; return (' + expr + ')')()
                    console.log(`   Expression result: ${evalResult}`)
                    return { result: Boolean(evalResult), waiting: false }
                  } catch (e) {
                    console.log(`⚠️ Error evaluating expression: ${e}`)
                    // Fall through to default AND logic
                  }
                }
                
                // Default: use logicalOperatorWithNext from conditions
                // Check if any condition has OR logic
                const hasOrLogic = conditions.some((c: any) => c.logicalOperatorWithNext === 'OR')
                if (hasOrLogic) {
                  return { result: boolResults.some(r => r), waiting: false }
                }
                return { result: boolResults.every(r => r), waiting: false }
              }
              
              // Legacy wrapper for backward compatibility
              const evaluateEnhancedCondition = (ec: any): boolean => {
                return evaluateEnhancedConditionWithWaiting(ec).result
              }
              
              // Evaluate all conditions with waiting support
              let conditionResult = true
              let isWaitingForValue = false
              let waitingFields: string[] = []
              const logicalOperator = conditionConfig?.logicalOperator || 'AND'
              
              // Check for enhanced condition format first
              if (enhancedCondition) {
                console.log(`📊 Using enhanced condition evaluation with waiting support`)
                const evalResult = evaluateEnhancedConditionWithWaiting(enhancedCondition)
                conditionResult = evalResult.result
                isWaitingForValue = evalResult.waiting
                if (evalResult.waitingField) {
                  waitingFields.push(evalResult.waitingField)
                }
              } else if (legacyConditions.length > 0) {
                console.log(`📊 Using legacy condition evaluation with waiting support`)
                const evalResults: ConditionResult[] = legacyConditions.map((c: any) => evaluateLegacyConditionWithWaiting(c))
                
                // Check if any condition is waiting
                const waitingResults = evalResults.filter(r => r.waiting)
                if (waitingResults.length > 0) {
                  isWaitingForValue = true
                  waitingFields = waitingResults.map(r => r.waitingField).filter(Boolean) as string[]
                }
                
                // Calculate result from non-waiting conditions
                const boolResults = evalResults.map(r => r.result)
                if (logicalOperator === 'OR') {
                  conditionResult = boolResults.some(r => r)
                } else {
                  conditionResult = boolResults.every(r => r)
                }
              } else {
                console.log(`⚠️ No conditions configured - defaulting to TRUE`)
              }
              
              console.log(`📊 Condition result: ${conditionResult}, waiting: ${isWaitingForValue} (operator: ${logicalOperator})`)
              
              // *** WAITING LOGIC: If condition would be FALSE and field values are empty, WAIT instead ***
              if (!conditionResult && isWaitingForValue) {
                console.log(`⏳ WAITING FOR VALUES: Condition is FALSE but field(s) "${waitingFields.join(', ')}" have empty values`)
                console.log(`⏳ Pausing workflow at condition node until actual values are provided`)
                
                // Set up wait state at this condition node (poll every 3 minutes)
                const pollIntervalMinutes = 3
                const newResumeAt = new Date(Date.now() + pollIntervalMinutes * 60 * 1000)
                
                // Track iteration for this condition node
                const loopIteration = nodeExecutionCounts.get(nodeData.id) || 1
                
                const currentExecutionData = execution.execution_data || {}
                const conditionWaitState = {
                  ...(currentExecutionData.conditionWaitState || {}),
                  [nodeData.id]: {
                    iteration: loopIteration,
                    lastCheckedAt: new Date().toISOString(),
                    waitingFields,
                    reason: 'Waiting for field values to be populated'
                  }
                }
                
                await supabase
                  .from('workflow_executions')
                  .update({
                    status: 'waiting',
                    current_node_id: nodeData.id,
                    scheduled_resume_at: newResumeAt.toISOString(),
                    wait_node_id: nodeData.id,
                    wait_config: {
                      waitType: 'condition_waiting_for_value',
                      waitingFields,
                      pollIntervalMinutes,
                      conditionNodeId: nodeData.id,
                      conditionNodeLabel: nodeData.label
                    },
                    execution_data: {
                      ...currentExecutionData,
                      resumedAt: new Date().toISOString(),
                      conditionWaitState,
                      isWaitingForConditionValue: true,
                      lastWaitingFields: waitingFields
                    }
                  })
                  .eq('id', execution.id)
                
                // Update log to waiting status
                if (logEntryId) {
                  await supabase
                    .from('workflow_instance_logs')
                    .update({
                      status: 'waiting',
                      output_data: {
                        scheduledResumeAt: newResumeAt.toISOString(),
                        waitType: 'condition_waiting_for_value',
                        waitingFields,
                        loopIteration,
                        message: `Waiting for field value(s): ${waitingFields.join(', ')}. Will check again in ${pollIntervalMinutes} minutes.`
                      }
                    })
                    .eq('id', logEntryId)
                }
                
                console.log(`⏳ Condition wait scheduled for: ${newResumeAt.toISOString()} (iteration: ${loopIteration})`)
                allNodesProcessed = false
                nodeOutputData = {
                  waiting: true,
                  waitingForValues: true,
                  waitingFields,
                  scheduledResumeAt: newResumeAt.toISOString(),
                  loopIteration,
                  message: `Waiting for field value(s): ${waitingFields.join(', ')}`,
                  success: true
                }
                // Skip branching logic - workflow is paused
                continue
              }
              
              // Determine which branch to take based on result (only if not waiting)
              const branchType = conditionResult ? 'true' : 'false'
              
              // Get the next nodes for this branch
              const { data: branchConnections, error: branchError } = await supabase
                .from('workflow_connections')
                .select('target_node_id, source_handle')
                .eq('source_node_id', nodeData.id)
              
              if (branchError) {
                console.error('❌ Error fetching branch connections:', branchError)
                throw branchError
              }
              
              console.log(`📊 Branch connections found:`, branchConnections)
              
              // Filter connections based on the branch result
              const matchingConnections = (branchConnections || []).filter((conn: any) => {
                const handle = conn.source_handle || ''
                // Match 'true'/'false' handles or condition types
                if (conditionResult) {
                  return handle === 'true' || handle === 'yes' || handle.includes('true') || handle === ''
                } else {
                  return handle === 'false' || handle === 'no' || handle.includes('false')
                }
              })
              
              console.log(`📊 Matching connections for branch '${branchType}':`, matchingConnections)
              
              // Execute the next nodes in the branch
              if (matchingConnections.length > 0) {
                const branchNodeIds = matchingConnections.map((c: any) => c.target_node_id)
                
                // Fetch branch nodes
                const { data: branchNodes, error: branchNodesError } = await supabase
                  .from('workflow_nodes')
                  .select('*')
                  .in('id', branchNodeIds)
                
                if (!branchNodesError && branchNodes && branchNodes.length > 0) {
                  console.log(`🔀 Adding ${branchNodes.length} nodes from ${branchType} branch to queue`)
                  
                  // Add branch nodes to the queue for execution
                  for (const branchNode of branchNodes as WorkflowNode[]) {
                    if (!processedNodeIds.has(branchNode.id)) {
                      nodeQueue.push(branchNode)
                      console.log(`   ➕ Added node to queue: ${branchNode.label} (${branchNode.node_type})`)
                    }
                  }
                  
                  // Update execution to track condition result and clear waiting flags
                  await supabase
                    .from('workflow_executions')
                    .update({
                      execution_data: {
                        ...execution.execution_data,
                        conditionResult,
                        branchTaken: branchType,
                        lastConditionNode: nodeData.id,
                        // Clear waiting state since we're proceeding
                        isWaitingForConditionValue: false,
                        resumedFromConditionWait: false
                      }
                    })
                    .eq('id', execution.id)
                }
                
                nodeOutputData = {
                  conditionResult,
                  branchTaken: branchType,
                  nextNodeIds: branchNodeIds,
                  conditionCount: enhancedCondition?.conditions?.length || legacyConditions.length || 0,
                  logicalOperator,
                  success: true
                }
              } else {
                console.log(`⚠️ No matching connections for branch '${branchType}'`)
                nodeOutputData = {
                  conditionResult,
                  branchTaken: branchType,
                  nextNodeIds: [],
                  message: `No connections for ${branchType} branch`,
                  success: true
                }
              }
            } else if (nodeData.node_type === 'end') {
              console.log('🏁 End node reached, marking workflow as completed')
              hasEndNode = true
              nodeOutputData = { message: 'Workflow completed' }
            } else if (nodeData.node_type === 'wait') {
              // Wait node - pause execution (supports loop-back)
              console.log('⏳ Wait node encountered, setting up wait')
              const waitConfig = nodeData.config as any
              
              // Track loop iteration for this wait node
              const loopIteration = nodeExecutionCounts.get(nodeData.id) || 1
              console.log(`🔄 Wait node loop iteration: ${loopIteration}`)
              
              // Calculate new resume time
              let newResumeAt: Date | null = null
              const waitType = waitConfig.waitType || 'duration'
              
              if (waitType === 'duration') {
                const duration = parseInt(waitConfig.durationValue) || 1
                const unit = waitConfig.durationUnit || 'minutes'
                const now = new Date()
                
                switch (unit) {
                  case 'minutes':
                    newResumeAt = new Date(now.getTime() + duration * 60 * 1000)
                    break
                  case 'hours':
                    newResumeAt = new Date(now.getTime() + duration * 60 * 60 * 1000)
                    break
                  case 'days':
                    newResumeAt = new Date(now.getTime() + duration * 24 * 60 * 60 * 1000)
                    break
                  default:
                    newResumeAt = new Date(now.getTime() + duration * 60 * 1000)
                }
              } else if (waitType === 'until_date' && waitConfig.untilDate) {
                newResumeAt = new Date(waitConfig.untilDate)
              } else if (waitType === 'until_submission_update') {
                // Wait until the submission is updated - check immediately next resume
                // Set a short duration to poll for changes
                const pollInterval = parseInt(waitConfig.pollIntervalMinutes) || 5
                newResumeAt = new Date(Date.now() + pollInterval * 60 * 1000)
                console.log(`⏳ Wait for submission update, polling in ${pollInterval} minutes`)
              }
              
              if (newResumeAt && newResumeAt > new Date()) {
                // Set up new wait with loop state tracking
                const currentExecutionData = execution.execution_data || {}
                const loopState = {
                  ...(currentExecutionData.loopState || {}),
                  [nodeData.id]: {
                    iteration: loopIteration,
                    lastExecutedAt: new Date().toISOString()
                  }
                }
                
                await supabase
                  .from('workflow_executions')
                  .update({
                    status: 'waiting',
                    current_node_id: nodeData.id,
                    scheduled_resume_at: newResumeAt.toISOString(),
                    wait_node_id: nodeData.id,
                    wait_config: waitConfig,
                    execution_data: {
                      ...currentExecutionData,
                      resumedAt: new Date().toISOString(),
                      loopState,
                      isInLoop: loopIteration > 1
                    }
                  })
                  .eq('id', execution.id)
                
                // Update log to waiting
                if (logEntryId) {
                  await supabase
                    .from('workflow_instance_logs')
                    .update({
                      status: 'waiting',
                      output_data: {
                        scheduledResumeAt: newResumeAt.toISOString(),
                        waitType,
                        loopIteration,
                        message: loopIteration > 1 
                          ? `Workflow looped back to wait (iteration ${loopIteration})`
                          : 'Workflow paused for wait period'
                      }
                    })
                    .eq('id', logEntryId)
                }
                
                console.log(`⏳ Wait scheduled for: ${newResumeAt.toISOString()} (loop iteration: ${loopIteration})`)
                allNodesProcessed = false
                nodeOutputData = {
                  waiting: true,
                  scheduledResumeAt: newResumeAt.toISOString(),
                  loopIteration,
                  success: true
                }
                // Skip the finally block update since we set to waiting
                continue
              } else {
                nodeOutputData = {
                  skipped: true,
                  reason: 'Wait time already passed',
                  success: true
                }
              }
            } else {
              // For other node types (notification, etc.), mark as completed
              console.log(`ℹ️ Node type ${nodeData.node_type} processed`)
              nodeOutputData = { 
                message: `Node ${nodeData.node_type} processed via edge function resume`,
                success: true
              }
            }
          } catch (nodeExecError) {
            console.error(`❌ Error executing node ${nodeData.id}:`, nodeExecError)
            nodeStatus = 'failed'
            nodeError = nodeExecError instanceof Error ? nodeExecError.message : 'Unknown error'
            nodeOutputData = { success: false, error: nodeError }
          } finally {
            // ALWAYS update the log entry to completed or failed
            if (logEntryId) {
              const duration = Date.now() - nodeStartTime
              try {
                await supabase
                  .from('workflow_instance_logs')
                  .update({
                    status: nodeStatus,
                    completed_at: new Date().toISOString(),
                    duration_ms: duration,
                    output_data: nodeOutputData,
                    action_result: nodeData.node_type === 'action' ? nodeOutputData : null,
                    error_message: nodeError
                  })
                  .eq('id', logEntryId)
                console.log(`✅ Updated log entry ${logEntryId} to status: ${nodeStatus}`)
              } catch (logUpdateError) {
                console.error(`❌ Error updating log entry in finally block:`, logUpdateError)
              }
            }
          }
        }

        // Workflow completion is now handled by checking if queue is empty and we hit an end node
        // or if all processed nodes have no further connections
        const shouldComplete = hasEndNode || (nodeQueue.length === 0 && allNodesProcessed)
        
        if (shouldComplete) {
          console.log('🏁 All nodes processed, marking workflow as completed')
          await supabase
            .from('workflow_executions')
            .update({
              status: 'completed',
              completed_at: new Date().toISOString()
            })
            .eq('id', execution.id)
        }

        console.log(`✅ Workflow execution ${execution.id} resumed and actions executed successfully`)
        
        resumedCount++
        resumedExecutions.push(execution.id)

      } catch (execError) {
        const errorMsg = execError instanceof Error ? execError.message : 'Unknown error'
        console.error(`❌ Error resuming execution ${execution.id}:`, execError)
        errors.push(`Execution ${execution.id}: ${errorMsg}`)

        // Mark as failed
        await supabase
          .from('workflow_executions')
          .update({
            status: 'failed',
            error_message: `Failed to resume: ${errorMsg}`,
            completed_at: new Date().toISOString()
          })
          .eq('id', execution.id)
      }
    }

    const response = {
      message: `Resumed ${resumedCount} of ${waitingExecutions.length} waiting workflow(s)`,
      resumedCount,
      totalWaiting: waitingExecutions.length,
      resumedExecutions,
      errors: errors.length > 0 ? errors : undefined
    }

    console.log('📊 Resume summary:', response)

    return new Response(
      JSON.stringify(response),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('❌ Error in resume-waiting-workflows:', error)
    return new Response(
      JSON.stringify({ 
        error: error instanceof Error ? error.message : 'Unknown error',
        resumedCount: 0 
      }),
      { 
        status: 500, 
        headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
      }
    )
  }
})