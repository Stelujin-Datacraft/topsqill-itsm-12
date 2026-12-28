/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service';
import { isProjectAdmin } from '../workflows/automation/trigger-action';
import { check, isUuid } from '../workflows/automation/workflow-runtime';
import { validateWorkflowFilter } from '../workflows/automation/workflow-filters';
import { loadFormPlan } from './core/linked';
import { nextCalculationRun, readSchedule, validateCalculationSchedule, type CalculationSchedule } from './core/schedule';
import { FieldCache } from './core/source';
import { CalculationQueueService } from './calculation-queue.service';
import { effectiveSchedule, isMissingSchema, runFormCalculations, scheduledForms, scheduleKey, type CalculationRun } from './calculation-runner';

interface State { form_id: string; schedule_key: string; next_run_at: string | null; last_run_at: string | null; last_status: string | null; running_since: string | null }

const STALE_RUN_MS = 6 * 3600_000;
const DISCOVERY_MS = 5 * 60_000;
const REFRESH_TTL_MS = 15_000;
const MAX_REFRESH = 500;

@Injectable()
export class CalculationsService {
  private readonly logger = new Logger(CalculationsService.name);
  private active = new Map<string, CalculationRun>();
  private memoryState = new Map<string, State>();
  private memoryRuns = new Map<string, CalculationRun[]>();
  private stored = true;
  private checkedAt = 0;
  private discovered: Awaited<ReturnType<typeof scheduledForms>> = [];
  private discoveredAt = 0;

  constructor(private readonly supabaseService: SupabaseService, private readonly queue: CalculationQueueService) {}
  private get db(): any { return this.supabaseService.getServiceClient(); }

  private async hasStorage(): Promise<boolean> {
    if (Date.now() - this.checkedAt < 5 * 60_000) return this.stored;
    const { error } = await this.db.from('form_calculation_schedules').select('form_id').limit(1);
    this.stored = !error;
    if (error && !isMissingSchema(error)) this.logger.warn(`Calculation schedules unavailable: ${error.message}`);
    this.checkedAt = Date.now();
    return this.stored;
  }

  private async states(formId?: string): Promise<Map<string, State>> {
    if (!(await this.hasStorage())) return new Map([...this.memoryState].filter(([k]) => !formId || k === formId));
    let q = this.db.from('form_calculation_schedules').select('*');
    if (formId) q = q.eq('form_id', formId);
    const rows: State[] = check(await q.limit(5000)) || [];
    return new Map(rows.map(r => [r.form_id, r]));
  }

  private async saveState(s: State) {
    if (!(await this.hasStorage())) { this.memoryState.set(s.form_id, s); return; }
    check(await this.db.from('form_calculation_schedules').upsert({ ...s, updated_at: new Date().toISOString() }, { onConflict: 'form_id' }));
  }

  private async saveRun(run: CalculationRun) {
    if (!(await this.hasStorage())) {
      const list = (this.memoryRuns.get(run.form_id) || []).filter(r => r.id !== run.id);
      this.memoryRuns.set(run.form_id, [{ ...run, errors: [...run.errors] }, ...list].slice(0, 10));
      return;
    }
    const { error } = await this.db.from('form_calculation_runs').upsert({ ...run, errors: run.errors });
    if (error) this.logger.warn(`Could not save calculation run: ${error.message}`);
  }

  private async runs(formId: string): Promise<CalculationRun[]> {
    if (!(await this.hasStorage())) return this.memoryRuns.get(formId) || [];
    return check(await this.db.from('form_calculation_runs').select('*').eq('form_id', formId).order('started_at', { ascending: false }).limit(10)) || [];
  }

  /** Start due schedules one at a time so they do not compete for the database. */
  async processDue() {
    if (Date.now() - this.discoveredAt > DISCOVERY_MS) {
      this.discovered = await scheduledForms(this.db);
      this.discoveredAt = Date.now();
      const states = await this.states();
      const keep = new Set(this.discovered.map(d => d.form.id));
      for (const [id, s] of states) {
        if (!keep.has(id) && s.next_run_at) await this.saveState({ ...s, next_run_at: null });
      }
    }
    if (!this.discovered.length) return;
    const states = await this.states();
    const now = new Date();
    for (const { form, schedule, mode } of this.discovered) {
      const key = scheduleKey(mode, schedule);
      let s = states.get(form.id);
      if (!s || s.schedule_key !== key || !s.next_run_at) {
        s = { form_id: form.id, schedule_key: key, next_run_at: nextCalculationRun(schedule, now).toISOString(), last_run_at: s?.last_run_at || null, last_status: s?.last_status || null, running_since: s?.running_since || null };
        await this.saveState(s);
        continue;
      }
      if (Date.parse(s.next_run_at) > now.getTime()) continue;
      const next = { ...s, next_run_at: nextCalculationRun(schedule, now).toISOString() };
      await this.saveState(next);
      if (this.isRunning(form.id, s)) continue;
      await this.execute(form, schedule, mode, mode === 'full' ? 'schedule' : 'daily', next);
    }
  }

  private isRunning(formId: string, s?: State) {
    return this.active.has(formId) || (!!s?.running_since && Date.now() - Date.parse(s.running_since) < STALE_RUN_MS);
  }

  private async execute(form: any, schedule: CalculationSchedule, mode: 'full' | 'daily', source: CalculationRun['source'], state?: State, actor?: string) {
    const run: CalculationRun = { id: randomUUID(), form_id: form.id, source, status: 'running', actor_id: actor || null, started_at: new Date().toISOString(), processed: 0, updated: 0, failed: 0, errors: [] };
    this.active.set(form.id, run);
    const base: State = state || { form_id: form.id, schedule_key: '', next_run_at: null, last_run_at: null, last_status: null, running_since: null };
    const previousRunAt = base.last_status === 'completed' ? base.last_run_at : null;
    try {
      await this.saveState({ ...base, running_since: run.started_at });
      await this.saveRun(run);
      let last = Date.now();
      await runFormCalculations(this.db, form, run, {
        mode, schedule, previousRunAt,
        onProgress: async r => { if (Date.now() - last > 5000) { last = Date.now(); await this.saveRun(r); } },
      });
      run.status = run.failed ? 'completed_with_errors' : 'completed';
    } catch (err) {
      run.status = 'failed';
      run.errors.push(err instanceof Error ? err.message : String(err));
      this.logger.error(`Calculation run for form ${form.id} failed: ${run.errors[run.errors.length - 1]}`);
    } finally {
      run.finished_at = new Date().toISOString();
      this.active.delete(form.id);
      await this.saveRun(run).catch(() => undefined);
      const current = (await this.states(form.id).catch(() => new Map<string, State>())).get(form.id) || base;
      await this.saveState({ ...current, last_run_at: run.started_at, last_status: run.status, running_since: null }).catch(() => undefined);
    }
    return run;
  }

  /** Records refreshed recently, so moving between pages or opening several lists does not repeat the work. */
  private refreshed = new Map<string, { at: number; job: Promise<Record<string, Record<string, any>>> }>();

  /** Update the calculated values of records a user is looking at. */
  private async refresh(userId: string, body: Record<string, any>, authHeader?: string) {
    const formId = body.formId;
    const requested: string[] = [...new Set((Array.isArray(body.ids) ? body.ids : []).filter(isUuid))].slice(0, MAX_REFRESH) as string[];
    // Reading through the user's own access decides which records they may refresh.
    const mine = this.supabaseService.getClientForUser(authHeader);
    const form = check(await this.db.from('forms').select('id, name, project_id, organization_id, created_by, status, layout').eq('id', formId).maybeSingle());
    if (!form) return { success: true, calculated: false, changes: {} };
    if (!(await this.queue.processor.hasCalculations(formId))) return { success: true, calculated: false, changes: {} };

    const visible: string[] = [];
    for (let i = 0; i < requested.length; i += 100) {
      const rows: any[] = check(await mine.from('form_submissions').select('id').eq('form_id', formId).in('id', requested.slice(i, i + 100))) || [];
      rows.forEach(r => visible.push(r.id));
    }
    const now = Date.now();
    if (this.refreshed.size > 50_000) this.refreshed.clear();
    const recent = visible.filter(id => now - (this.refreshed.get(id)?.at || 0) <= REFRESH_TTL_MS);
    const known = new Set(recent);
    const due = visible.filter(id => !known.has(id));
    const jobs = new Set(recent.map(id => this.refreshed.get(id)!.job));
    let changes: Record<string, Record<string, any>> = {};
    if (due.length) {
      const job = this.queue.processor.refresh(form, due, body.timezone).then(res => {
        if (res.followUp) void res.followUp().catch(err => this.logger.warn(`Linked records were not refreshed: ${err instanceof Error ? err.message : err}`));
        return res.changes;
      });
      due.forEach(id => this.refreshed.set(id, { at: now, job }));
      try { changes = await job; }
      catch (err) { due.forEach(id => this.refreshed.delete(id)); throw err; }
    }
    // The caller may have loaded these rows before the earlier refresh saved them.
    const earlier: Record<string, Record<string, any>> = {};
    for (const job of jobs) Object.assign(earlier, await job.catch(() => ({})));
    const reread = recent.filter(id => earlier[id]);
    for (let i = 0; i < reread.length; i += 100) {
      const rows: any[] = check(await this.db.from('form_submissions').select('id, submission_data').eq('form_id', formId).in('id', reread.slice(i, i + 100))) || [];
      for (const r of rows) changes[r.id] = Object.fromEntries(Object.keys(earlier[r.id]).map(k => [k, r.submission_data?.[k] ?? null]));
    }
    const canRun = await this.canManage(userId, form);
    const state = canRun ? (await this.states(formId)).get(formId) : undefined;
    return { success: true, calculated: true, changes, canRun, running: canRun && this.isRunning(formId, state) };
  }

  private async canManage(userId: string, form: any): Promise<boolean> {
    const profile = check(await this.db.from('user_profiles').select('organization_id, role').eq('id', userId).maybeSingle());
    if (!profile || profile.organization_id !== form.organization_id) return false;
    return form.created_by === userId || profile.role === 'admin' || (!!form.project_id && await isProjectAdmin(this.db, userId, form.project_id));
  }

  async handle(userId: string, body: Record<string, any>, authHeader?: string) {
    if (body.operation === 'capabilities') return { success: true, automatic: await this.queue.isAvailable() };
    const formId = body.formId;
    if (!isUuid(formId)) throw new Error('Select a valid form');
    if (body.operation === 'refresh') return this.refresh(userId, body, authHeader);
    const form = check(await this.db.from('forms').select('id, name, project_id, organization_id, created_by, status, layout').eq('id', formId).maybeSingle());
    if (!form) throw new Error('Save the form before running its calculations');
    if (!(await this.canManage(userId, form))) throw new Error('Only the form owner or an administrator can recalculate every record of this form');

    const state = (await this.states(formId)).get(formId);
    switch (body.operation) {
      case 'status': {
        const { plan } = await loadFormPlan(new FieldCache(this.db), formId);
        const eff = effectiveSchedule(formId, readSchedule(form.layout, formId), plan);
        let next: string | null = null;
        if (eff) {
          try {
            validateCalculationSchedule(eff.schedule);
            next = state?.schedule_key === scheduleKey(eff.mode, eff.schedule) && state.next_run_at ? state.next_run_at : nextCalculationRun(eff.schedule).toISOString();
          } catch { next = null; }
        }
        const active = this.active.get(formId);
        const runs = await this.runs(formId);
        return {
          success: true,
          mode: eff?.mode || null,
          nextRunAt: next,
          running: this.isRunning(formId, state),
          historyStored: this.stored,
          runs: active ? [active, ...runs.filter(r => r.id !== active.id)] : runs,
        };
      }
      case 'run': {
        if (this.isRunning(formId, state)) throw new Error('Calculations are already running for this form');
        const schedule = readSchedule(body.schedule ? { calculationSchedule: body.schedule } : form.layout, formId);
        if (body.scope === 'all') { schedule.filter = null; schedule.triggerWorkflows = false; }
        validateCalculationSchedule(schedule);
        validateWorkflowFilter(schedule.filter as any);
        const { plan } = await loadFormPlan(new FieldCache(this.db), formId);
        if (!plan.steps.length) throw new Error('This form has no saved calculations');
        void this.execute(form, schedule, 'full', 'manual', state, userId);
        return { success: true };
      }
      default: throw new Error('Unknown operation');
    }
  }
}
