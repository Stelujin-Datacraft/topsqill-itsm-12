/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { CalcRunner, type CalcRecord } from './core/engine';
import type { CalcField } from './core/fields';
import {
  buildPlan, cycleMessage, isAutomatic, runPlan, stepsForChanges, stepsOnOpen, withDependents,
  type CalcPlan, type CalcStep, type StepResult,
} from './core/plan';
import { sameValue } from './core/values';
import { browserClock, fieldCache, identityResolver, newSource, notifyRecordChanged, writeChanges } from './runtime';

export interface StepState {
  running: boolean;
  result?: StepResult;
  at?: string;
}

interface Host {
  apply: (changes: Record<string, any>) => void;
  /** Whether results should be saved right away. */
  persist: () => boolean;
}

/** Runs every calculation of one open form in dependency order. */
export class CalculationCoordinator {
  readonly plan: CalcPlan;
  private values: Record<string, any> = {};
  private seen: Record<string, any> = {};
  private states = new Map<string, StepState>();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private opened = false;
  private disposed = false;
  private generation = 0;
  private watched: string[];
  private intervals: Array<ReturnType<typeof setInterval>> = [];
  private needsUser: boolean;
  /** Results applied to the form that it has not rendered yet. */
  private unseen = new Map<string, { before: any; after: any }>();

  constructor(
    readonly formId: string,
    readonly fields: Map<string, CalcField>,
    private record: Omit<CalcRecord, 'submission_data'>,
    private host: Host,
    private timezone?: string,
    private dateOnRead = false,
  ) {
    this.plan = buildPlan(formId, fields.values());
    this.watched = [...new Set(this.plan.steps.flatMap(s => s.inputs))];
    this.needsUser = this.plan.steps.some(s => s.info.usesUser);
    fieldCache.set(formId, fields);
    for (const cycle of this.plan.cycles) {
      const error = cycleMessage(cycle, fields);
      for (const s of cycle) this.states.set(s.id, { running: false, result: { stepId: s.id, fieldId: s.target, error } });
    }
    for (const id of this.plan.blocked) {
      if (this.states.has(id)) continue;
      const s = this.plan.byId.get(id)!;
      this.states.set(id, { running: false, result: { stepId: id, fieldId: s.target, skipped: true, error: 'Skipped because it depends on a circular calculation' } });
    }
  }

  handles(fieldId: string) { return this.plan.byId.has(fieldId); }
  state(fieldId: string) { return this.states.get(fieldId); }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() { this.listeners.forEach(fn => fn()); }
  private setState(id: string, s: StepState) { this.states.set(id, s); }

  /** Called whenever the form values change. */
  observe(values: Record<string, any>) {
    if (this.unseen.size) {
      let merged = values;
      for (const [k, u] of this.unseen) {
        if (sameValue(values[k], u.before)) {
          if (merged === values) merged = { ...values };
          merged[k] = u.after;
        } else this.unseen.delete(k);
      }
      values = merged;
    }
    this.values = values;
    if (this.disposed) return;
    if (!this.opened) {
      this.opened = true;
      this.snapshot(values);
      const start = stepsOnOpen(this.plan, values);
      if (this.dateOnRead) for (const s of this.plan.steps) if (s.info.usesDate && isAutomatic(s) && (s.dailyRefresh || s.executeOn !== 'field-change')) start.add(s.id);
      if (start.size) void this.enqueue(start);
      for (const s of this.plan.steps) {
        const every = Number(this.fields.get(s.id)?.config.refreshInterval) || 0;
        if (every > 0 && s.executeOn !== 'submit') this.intervals.push(setInterval(() => void this.enqueue(new Set([s.id])), Math.max(every, 5) * 1000));
      }
      return;
    }
    const changed: string[] = [];
    for (const id of this.watched) {
      if (!sameValue(this.seen[id], values[id])) { changed.push(id); this.seen[id] = values[id]; }
    }
    if (!changed.length) return;
    const start = stepsForChanges(this.plan, changed);
    if (!start.size) return;
    start.forEach(id => this.pending.add(id));
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flushPending(), 150);
  }

  private snapshot(values: Record<string, any>) {
    for (const id of this.watched) this.seen[id] = values[id];
  }

  private flushPending() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.pending.size) return;
    const start = this.pending;
    this.pending = new Set();
    void this.enqueue(start);
  }

  run(fieldId: string) { return this.enqueue(new Set([fieldId])); }

  private enqueue(start: Set<string>) {
    const next = this.queue.then(() => this.execute(start));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async execute(start: Set<string>, follow: (s: CalcStep) => boolean = isAutomatic) {
    if (this.disposed) return;
    const generation = this.generation;
    const input = this.values;
    const involved = withDependents(this.plan, start);
    const steps = this.plan.steps.filter(s => involved.has(s.id));
    const remote = steps.some(s => !s.info.local);
    if (remote) {
      for (const id of start) this.setState(id, { ...this.states.get(id), running: true });
      this.emit();
    }
    try {
      const clock = await browserClock(this.needsUser, this.timezone);
      const source = newSource(this.formId, clock);
      const runner = new CalcRunner(source, clock);
      const rec: CalcRecord = { ...this.record, form_id: this.formId, submission_data: input };
      await runner.loadForm(this.formId);
      if (remote) await runner.prefetch(steps.map(s => s.query), [rec]);
      const res = await runPlan(this.plan, runner, rec, { start, follow, identities: identityResolver() });
      if (this.disposed || generation !== this.generation) return;
      const at = new Date().toISOString();
      for (const r of res.results) this.setState(r.stepId, { running: false, result: r, at });
      for (const id of start) { const s = this.states.get(id); if (s?.running) this.setState(id, { ...s, running: false }); }
      this.emit();
      const keys = Object.keys(res.changes);
      if (!keys.length) return;
      // Remember our own writes so they are not treated as new input.
      for (const k of keys) {
        if (k in this.seen || this.watched.includes(k)) this.seen[k] = res.changes[k];
        const prior = this.unseen.get(k);
        const before = prior ? prior.before : this.values[k];
        if (sameValue(before, res.changes[k])) this.unseen.delete(k);
        else this.unseen.set(k, { before, after: res.changes[k] });
      }
      this.values = { ...this.values, ...res.changes };
      this.host.apply(res.changes);
      if (this.record.id && this.host.persist()) {
        await writeChanges(this.record.id, this.formId, res.changes);
        notifyRecordChanged({ ...rec, submission_data: this.values });
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      for (const id of start) {
        const s = this.plan.byId.get(id);
        if (s) this.setState(id, { running: false, result: { stepId: id, fieldId: s.target, error } });
      }
      this.emit();
    }
  }

  /** Finish pending work and run submit calculations. Returns the values to save. */
  async beforeSave(values: Record<string, any>): Promise<Record<string, any>> {
    this.observe(values);
    await this.settle();
    const submit = new Set(this.plan.steps.filter(s => s.executeOn === 'submit').map(s => s.id));
    if (submit.size) {
      const next = this.queue.then(() => this.execute(submit, s => isAutomatic(s) || s.executeOn === 'submit'));
      this.queue = next.catch(() => undefined);
      await this.settle();
    }
    return this.values;
  }

  private async settle() {
    do {
      this.flushPending();
      const q = this.queue;
      await q;
      if (q === this.queue && !this.pending.size) return;
    } while (!this.disposed);
  }

  dispose() {
    this.disposed = true;
    this.generation++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.intervals.forEach(clearInterval);
    this.intervals = [];
  }

  /** React may unmount and remount the same form. */
  resume() {
    if (!this.disposed) return;
    this.disposed = false;
    this.opened = false;
    this.pending.clear();
    this.unseen.clear();
  }
}
