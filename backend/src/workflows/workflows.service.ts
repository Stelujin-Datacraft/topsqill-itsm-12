import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { runWithConcurrency } from '../common/utils/concurrency.util';
import { SupabaseService } from '../supabase/supabase.service';
import { WorkflowExecutorService } from './workflow-executor.service';
import { WorkflowQueueService, QueueJob } from '../queue/workflow-queue.service';
import { EngineHostService } from '../engines/engine-host.service';
import { setWorkflowAutomationRuntime } from './automation/workflow-runtime';
import { processWorkflowSchedules } from './automation/workflow-scheduler';

interface QueueItem {
  id: string;
  workflow_id: string;
  submission_id?: string;
  trigger_data?: unknown;
  retry_count?: number;
  max_retries?: number;
}

@Injectable()
export class WorkflowsService {
  private readonly logger = new Logger(WorkflowsService.name);
  private queueProcessing = false;
  private queueRequested = false;
  private readonly queueBatchSize: number;
  private readonly queueConcurrency: number;

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly configService: ConfigService,
    private readonly workflowExecutor: WorkflowExecutorService,
    @Inject(forwardRef(() => WorkflowQueueService))
    private readonly workflowQueueService: WorkflowQueueService,
    private readonly engineHost: EngineHostService,
  ) {
    this.queueBatchSize = Number(this.configService.get('WORKFLOW_QUEUE_BATCH_SIZE', 20));
    this.queueConcurrency = Number(this.configService.get('WORKFLOW_QUEUE_CONCURRENCY', 10));
  }

  private automationTimer: NodeJS.Timeout | null = null;
  private automationRunning = false;

  onModuleInit() {
    setWorkflowAutomationRuntime({
      notifyQueue: async (job) => {
        // Database polling processes batches; Redis needs each job dispatched directly.
        if (this.workflowQueueService.isRedisEnabled()) {
          await this.workflowQueueService.enqueueJob(job as QueueJob);
        } else {
          this.processQueueAsync();
        }
      },
      notifyFailure: (body) => this.notifyFailure(body),
    });
    this.automationTimer = setInterval(() => {
      void this.runAutomationTick();
    }, 10000);
    this.automationTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.automationTimer) clearInterval(this.automationTimer);
  }

  private async runAutomationTick() {
    if (this.automationRunning) return;
    this.automationRunning = true;
    try {
      await processWorkflowSchedules(this.supabaseService.getServiceClient());
      // Pick up jobs added while another queue batch was still processing.
      if (!this.workflowQueueService.isRedisEnabled()) {
        this.processQueueAsync();
      }
    } catch (error) {
      this.logger.error('Workflow scheduler error', error instanceof Error ? error.stack : String(error));
    } finally {
      this.automationRunning = false;
    }
  }

  async enqueue(body: Record<string, unknown>) {
    const supabase = this.supabaseService.getServiceClient();
    const {
      workflow_id, submission_id, trigger_data, trigger_source,
      trigger_ref, priority, organization_id, project_id, skip_enrollment_check,
    } = body as Record<string, unknown>;

    if (!workflow_id) {
      return { success: false, error: 'workflow_id is required' };
    }

    const { data: workflow } = await supabase
      .from('workflows')
      .select('enrollment_mode, enrollment_cooldown_hours, status')
      .eq('id', workflow_id)
      .single();

    if (workflow?.status && workflow.status !== 'active') {
      return { success: false, enrollment_blocked: true, error: `Workflow is ${workflow.status}` };
    }

    if (!skip_enrollment_check && submission_id) {
      const enrollmentCheck = await this.checkEnrollment(
        workflow_id as string,
        submission_id as string,
        workflow,
      );
      if (!enrollmentCheck.allowed) {
        return {
          success: false,
          enrollment_blocked: true,
          enrollment_reason: enrollmentCheck.reason,
        };
      }
    }

    if (trigger_ref) {
      // Prefer refreshing a pending item for the same workflow+submission with latest data
      if (submission_id) {
        const { data: pendingItems } = await supabase
          .from('workflow_queue')
          .select('id, trigger_source')
          .eq('workflow_id', workflow_id)
          .eq('submission_id', submission_id)
          .eq('status', 'pending');
        const existingPending = (pendingItems || []).find(
          (item: any) => !['workflow', 'schedule', 'restart', 'node_change', 'node_skip'].includes(item.trigger_source),
        );
        if (existingPending) {
          await supabase
            .from('workflow_queue')
            .update({
              trigger_data,
              trigger_ref,
              priority: priority || 5,
            })
            .eq('id', existingPending.id);
          return { success: true, deduplicated: true, queue_id: existingPending.id };
        }
      }

      const { data: existing } = await supabase
        .from('workflow_queue')
        .select('id')
        .eq('workflow_id', workflow_id)
        .eq('trigger_ref', trigger_ref)
        .in('status', ['pending', 'processing'])
        .maybeSingle();

      if (existing) {
        return { success: true, deduplicated: true, queue_id: existing.id };
      }
    }

    // Supersede waiting executions so Draft→Closed resubmits re-evaluate cleanly
    if (submission_id && workflow_id) {
      await supabase
        .from('workflow_executions')
        .update({
          status: 'cancelled',
          completed_at: new Date().toISOString(),
          error_message: 'Superseded by a newer form submission / update',
        })
        .eq('workflow_id', workflow_id)
        .eq('trigger_submission_id', submission_id)
        .eq('status', 'waiting');
    }

    const { data: queueItem, error } = await supabase
      .from('workflow_queue')
      .insert({
        workflow_id,
        submission_id,
        trigger_data,
        trigger_source: trigger_source || 'manual',
        trigger_ref,
        priority: priority || 5,
        organization_id,
        project_id,
        status: 'pending',
      })
      .select('id')
      .single();

    if (error) return { success: false, error: error.message };

    await this.workflowQueueService.enqueueJob({
      queueId: queueItem.id,
      workflowId: workflow_id as string,
      submissionId: submission_id as string | undefined,
      triggerData: trigger_data,
    });

    return { success: true, queue_id: queueItem.id };
  }

  processQueueAsync() {
    setImmediate(() => {
      this.processQueue().catch((err) => {
        this.logger.error('Workflow queue processing failed', err);
      });
    });
  }

  async processQueueItem(job: QueueJob) {
    const supabase = this.supabaseService.getServiceClient();
    try {
      const { data: stored, error: storedError } = await supabase
        .from('workflow_queue')
        .select('status, trigger_data, trigger_source, workflow_id')
        .eq('id', job.queueId)
        .maybeSingle();
      if (storedError) throw new Error(storedError.message);
      if (stored?.status === 'cancelled') return;

      let triggerData = job.triggerData;
      if (stored && Array.isArray((stored.trigger_data as any)?.skipNodeIds)) {
        triggerData = stored.trigger_data;
      }
      if (stored && ['workflow', 'schedule', 'restart', 'node_change', 'node_skip'].includes(stored.trigger_source)) {
        triggerData = stored.trigger_data;
        const { data: workflow } = await supabase.from('workflows')
          .select('status').eq('id', stored.workflow_id).maybeSingle();
        if (workflow?.status !== 'active') {
          await supabase.from('workflow_queue').update({
            status: 'cancelled',
            completed_at: new Date().toISOString(),
            last_error: `Workflow is ${workflow?.status || 'unavailable'}`,
            next_retry_at: null,
          }).eq('id', job.queueId);
          return;
        }
      }

      const result = await this.executeWorkflow(
        job.workflowId,
        job.queueId,
        job.submissionId,
        triggerData,
      );
      if (result.success) {
        await supabase
          .from('workflow_queue')
          .update({
            status: 'completed',
            completed_at: new Date().toISOString(),
            last_error: null,
            next_retry_at: null,
          })
          .eq('id', job.queueId);
        return;
      }

      await this.markQueueItemFailure(
        supabase,
        job.queueId,
        result.error || 'Workflow execution failed',
      );
    } catch (err) {
      await this.markQueueItemFailure(
        supabase,
        job.queueId,
        err instanceof Error ? err.message : String(err),
      );
      throw err;
    }
  }

  /**
   * Persist queue failures to `last_error` (schema column). Retries when under max_retries.
   * Do not write `error_message` — that column does not exist on workflow_queue.
   */
  private async markQueueItemFailure(
    supabase: ReturnType<SupabaseService['getServiceClient']>,
    queueId: string,
    errorMessage: string,
  ) {
    const { data: row } = await supabase
      .from('workflow_queue')
      .select('retry_count, max_retries')
      .eq('id', queueId)
      .maybeSingle();

    const retryCount = Number(row?.retry_count ?? 0) + 1;
    const maxRetries = Number(row?.max_retries ?? 3);
    const truncated = String(errorMessage || 'Workflow execution failed').slice(0, 2000);

    if (retryCount < maxRetries) {
      const backoffMinutes = Math.min(60, Math.pow(2, Math.max(0, retryCount - 1)));
      const nextRetryAt = new Date(Date.now() + backoffMinutes * 60_000).toISOString();
      await supabase
        .from('workflow_queue')
        .update({
          status: 'failed',
          retry_count: retryCount,
          last_error: truncated,
          next_retry_at: nextRetryAt,
          started_at: null,
          completed_at: null,
        })
        .eq('id', queueId);
      return;
    }

    await supabase
      .from('workflow_queue')
      .update({
        status: 'failed',
        retry_count: retryCount,
        last_error: `Max retries exceeded: ${truncated}`,
        next_retry_at: null,
        completed_at: new Date().toISOString(),
        started_at: null,
      })
      .eq('id', queueId);
  }

  async processQueue() {
    if (this.workflowQueueService.isRedisEnabled()) {
      return { success: true, skipped: true, reason: 'redis_worker_active' };
    }

    if (this.queueProcessing) {
      this.queueRequested = true;
      return { success: true, skipped: true, reason: 'already_processing' };
    }

    this.queueProcessing = true;
    const supabase = this.supabaseService.getServiceClient();

    try {
      const claimed = await this.claimPendingItems(supabase, this.queueBatchSize);
      if (!claimed.length) {
        return { success: true, processed: 0 };
      }

      let completed = 0;
      let failed = 0;

      await runWithConcurrency(claimed, this.queueConcurrency, async (item) => {
        try {
          await this.processQueueItem({
            queueId: item.id,
            workflowId: item.workflow_id,
            submissionId: item.submission_id,
            triggerData: item.trigger_data,
          });
          completed += 1;
        } catch {
          failed += 1;
        }
      });

      // Continue with remaining jobs and workflows triggered by this batch.
      this.queueRequested = true;
      return { success: true, processed: claimed.length, completed, failed };
    } finally {
      this.queueProcessing = false;
      if (this.queueRequested) {
        this.queueRequested = false;
        this.processQueueAsync();
      }
    }
  }

  private async claimPendingItems(
    supabase: ReturnType<SupabaseService['getServiceClient']>,
    limit: number,
  ): Promise<QueueItem[]> {
    const { data: rpcClaimed, error: rpcError } = await supabase.rpc('claim_workflow_queue_batch', {
      batch_size: limit,
    });

    if (!rpcError && Array.isArray(rpcClaimed) && rpcClaimed.length) {
      return rpcClaimed as QueueItem[];
    }

    if (rpcError) {
      this.logger.warn(`claim_workflow_queue_batch RPC unavailable, using fallback claim: ${rpcError.message}`);
    }

    const { data: pending } = await supabase
      .from('workflow_queue')
      .select('id, workflow_id, submission_id, trigger_data, retry_count, max_retries')
      .eq('status', 'pending')
      .order('priority', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(limit);

    const claimed: QueueItem[] = [];

    for (const item of pending || []) {
      const { data: updated } = await supabase
        .from('workflow_queue')
        .update({ status: 'processing', started_at: new Date().toISOString() })
        .eq('id', item.id)
        .eq('status', 'pending')
        .select('id, workflow_id, submission_id, trigger_data, retry_count, max_retries')
        .maybeSingle();

      if (updated) claimed.push(updated as QueueItem);
    }

    return claimed;
  }

  async executeWorkflow(
    workflowId: string,
    queueId?: string,
    submissionId?: string,
    triggerData?: unknown,
  ) {
    return this.workflowExecutor.runExecution(workflowId, submissionId, triggerData, queueId);
  }

  async resumeWaiting(body?: Record<string, unknown>) {
    const executionId = body?.execution_id as string | undefined;
    const { resumed } = await this.workflowExecutor.resumeWaiting(executionId);
    return { success: true, resumed };
  }

  private async checkEnrollment(workflowId: string, submissionId: string, workflow: any) {
    const supabase = this.supabaseService.getServiceClient();
    const { enrollment_mode, enrollment_cooldown_hours } = workflow || {};

    if (enrollment_mode === 'allow_always' || !enrollment_mode) {
      return { allowed: true };
    }

    const { data: existingExecutions } = await supabase
      .from('workflow_executions')
      .select('id, status, started_at, completed_at')
      .eq('workflow_id', workflowId)
      .eq('trigger_submission_id', submissionId)
      .in('status', ['completed', 'running', 'waiting'])
      .order('started_at', { ascending: false })
      .limit(1);

    if (!existingExecutions?.length) return { allowed: true };

    const lastExecution = existingExecutions[0];

    if (enrollment_mode === 'once_per_record') {
      return { allowed: false, reason: 'Record already enrolled in this workflow' };
    }

    if (enrollment_mode === 'cooldown') {
      const cooldownHours = enrollment_cooldown_hours || 24;
      const lastTime = new Date(lastExecution.completed_at || lastExecution.started_at).getTime();
      const hoursSince = (Date.now() - lastTime) / (1000 * 60 * 60);
      if (hoursSince < cooldownHours) {
        return { allowed: false, reason: `Cooldown period active (${Math.ceil(cooldownHours - hoursSince)}h remaining)` };
      }
    }

    return { allowed: true };
  }

  async notifyFailure(body: { entity_type: string; entity_id: string; error: string; context?: unknown }) {
    return this.engineHost.notifyFailure(body);
  }

  /**
   * Authenticated manual retry for a failed/cancelled queue item.
   * Uses service_role for the write (RLS is SELECT-only for authenticated on workflow_queue)
   * after verifying the caller is an org admin or project member for the item.
   */
  async retryQueueItem(userId: string, queueId: string) {
    if (!userId || !queueId) {
      return { success: false, error: 'userId and queueId are required' };
    }

    const supabase = this.supabaseService.getServiceClient();
    const { data: item, error } = await supabase
      .from('workflow_queue')
      .select('id, status, organization_id, project_id, retry_count, max_retries')
      .eq('id', queueId)
      .maybeSingle();

    if (error) {
      this.logger.error(`retryQueueItem load failed: ${error.message}`);
      return { success: false, error: 'Failed to load queue item' };
    }
    if (!item) {
      return { success: false, error: 'Queue item not found' };
    }

    const allowed = await this.userCanManageQueueItem(supabase, userId, item);
    if (!allowed) {
      return { success: false, error: 'Forbidden' };
    }

    if (!['failed', 'cancelled'].includes(String(item.status))) {
      return {
        success: false,
        error: `Only failed or cancelled items can be retried (current status: ${item.status})`,
      };
    }

    const { error: updateError } = await supabase
      .from('workflow_queue')
      .update({
        status: 'pending',
        retry_count: 0,
        last_error: null,
        next_retry_at: null,
        started_at: null,
        completed_at: null,
      })
      .eq('id', queueId)
      .in('status', ['failed', 'cancelled']);

    if (updateError) {
      this.logger.error(`retryQueueItem update failed: ${updateError.message}`);
      return { success: false, error: 'Failed to reset queue item' };
    }

    return { success: true, queue_id: queueId, status: 'pending' };
  }

  private async userCanManageQueueItem(
    supabase: ReturnType<SupabaseService['getServiceClient']>,
    userId: string,
    item: { organization_id?: string | null; project_id?: string | null },
  ): Promise<boolean> {
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('organization_id, role')
      .eq('id', userId)
      .maybeSingle();

    if (!profile) return false;

    if (
      profile.role === 'admin' &&
      item.organization_id &&
      profile.organization_id === item.organization_id
    ) {
      return true;
    }

    if (item.project_id) {
      const { data: membership } = await supabase
        .from('project_users')
        .select('id, role')
        .eq('project_id', item.project_id)
        .eq('user_id', userId)
        .maybeSingle();
      if (membership) return true;
    }

    return false;
  }
}
