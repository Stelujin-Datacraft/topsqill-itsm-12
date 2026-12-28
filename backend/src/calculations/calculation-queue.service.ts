import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service';
import { ChangeProcessor, type QueuedChange } from './calculation-queue';
import { isMissingSchema } from './calculation-runner';
import { setCalculationSettler } from './settle';

const POLL_MS = 1000;
const ERROR_POLL_MS = 15_000;
const MISSING_POLL_MS = 60_000;
const BATCH = 200;
const MAX_ATTEMPTS = 3;

/** Recalculates dependent fields shortly after any record changes. */
@Injectable()
export class CalculationQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CalculationQueueService.name);
  private readonly owner = randomUUID();
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private lane: Promise<unknown> = Promise.resolve();
  private available?: boolean;
  private changes?: ChangeProcessor;

  constructor(private readonly supabaseService: SupabaseService) {}

  get processor(): ChangeProcessor {
    return (this.changes ??= new ChangeProcessor(this.supabaseService.getServiceClient()));
  }

  onModuleInit() {
    setCalculationSettler({
      settle: (since, id) => this.settle(since, id),
      calculatedValues: (formId, id) => this.processor.calculatedValues(formId, id),
    });
    this.schedule(POLL_MS);
  }

  onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    setCalculationSettler(null);
  }

  /** Whether changes to records are picked up from the database. */
  async isAvailable(): Promise<boolean> {
    if (this.available === undefined) {
      const { error } = await this.supabaseService.getServiceClient().from('form_calculation_queue').select('submission_id').limit(1);
      this.available = !error;
    }
    return this.available;
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.poll(), ms);
    this.timer.unref?.();
  }

  private async poll() {
    let next = POLL_MS;
    try {
      while (!this.stopped && (await this.batch()) >= BATCH);
      this.available = true;
    } catch (err) {
      if (isMissingSchema(err)) {
        if (this.available !== false) this.logger.warn('Automatic recalculation is off until the form calculation queue migration is applied');
        this.available = false;
        next = MISSING_POLL_MS;
      } else {
        this.logger.error(`Recalculation after changes failed: ${err instanceof Error ? err.message : String(err)}`);
        next = ERROR_POLL_MS;
      }
    }
    this.schedule(next);
  }

  /** Finish the changes made since a time, waiting for work that is already running. */
  private async settle(since: number, submissionId?: string) {
    if (this.available === false) return;
    const db = this.supabaseService.getServiceClient();
    const from = new Date(since).toISOString();
    for (;;) {
      let q = db.from('form_calculation_queue').select('submission_id').gte('queued_at', from);
      if (submissionId) q = q.eq('submission_id', submissionId);
      const { data, error } = await q.limit(1);
      if (error || !data?.length) return;
      if (!(await this.batch())) await new Promise(r => setTimeout(r, 200));
    }
  }

  /** Calculate one batch. Batches run one after another so results never overwrite each other. */
  private batch(): Promise<number> {
    const run = this.lane.then(() => this.runBatch());
    this.lane = run.catch(() => undefined);
    return run;
  }

  private async runBatch(): Promise<number> {
    const db = this.supabaseService.getServiceClient();
    const { data, error } = await db.rpc('claim_form_calculations', { p_owner: this.owner, p_limit: BATCH });
    if (error) throw error;
    const rows = (data || []) as QueuedChange[];
    if (!rows.length) return 0;
    let done = rows;
    let failure: unknown;
    try {
      const res = await this.processor.process(rows);
      if (res.errors.length) this.logger.warn(`Some fields could not be calculated: ${[...new Set(res.errors)].slice(0, 5).join('; ')}`);
    } catch (err) {
      failure = err;
      // Failed batches are retried once their claim expires, up to a limit.
      done = rows.filter(r => r.attempts >= MAX_ATTEMPTS);
    }
    const finished = await db.rpc('finish_form_calculations', { p_owner: this.owner, p_done: done.map(r => ({ id: r.submission_id, version: r.version })) });
    if (failure) throw failure;
    if (finished.error) throw finished.error;
    return rows.length;
  }
}
