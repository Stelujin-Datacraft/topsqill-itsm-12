// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { tryAnalyze, type CalcRecord, type CalcRunner, type CalculationInfo } from './engine';
import { type CalcField } from './fields';
import type { IdentityResolver } from './identities';
import { coerceValue } from './validate';
import { isBlank, sameValue } from './values';

export type ExecuteOn = 'load' | 'field-change' | 'submit' | 'manual' | 'linked-change';

export interface CalcStep {
  /** The query field that holds this calculation. */
  id: string;
  label: string;
  query: string;
  info: CalculationInfo;
  target: string;
  inputs: string[];
  executeOn: ExecuteOn;
  priority: number;
  order: number;
  keepOnEmpty: boolean;
  dailyRefresh: boolean;
  /** Steps whose results this step reads. */
  deps: string[];
}

export interface CalcPlan {
  formId: string;
  steps: CalcStep[];
  byId: Map<string, CalcStep>;
  /** Steps that could not be ordered because they depend on each other. */
  cycles: CalcStep[][];
  /** Every step that cannot run because of a cycle. */
  blocked: string[];
  /** Query fields left to the legacy engine. */
  unsupported: string[];
}

const CURRENT = /^\s*UPDATE\s+FORM\s[\s\S]*\bsubmission_id\s*=\s*@submission_id\b/i;

export function isCalculationQuery(query: unknown): query is string {
  return typeof query === 'string' && CURRENT.test(query);
}

export function buildPlan(formId: string, fields: Iterable<CalcField>): CalcPlan {
  const steps: CalcStep[] = [];
  const unsupported: string[] = [];
  let order = 0;
  for (const f of fields) {
    order++;
    if (f.type !== 'query-field') continue;
    const cfg = f.config;
    if (!isCalculationQuery(cfg.query)) continue;
    const info = tryAnalyze(cfg.query);
    if (!info) { unsupported.push(f.id); continue; }
    if (info.calc.formId !== formId) continue;
    const target = info.calc.fieldId;
    const inputs = new Set(info.inputs);
    if (cfg.targetFieldId && cfg.executeOn === 'field-change') inputs.add(cfg.targetFieldId);
    inputs.delete(target);
    steps.push({
      id: f.id, label: f.label, query: cfg.query, info, target, inputs: [...inputs],
      executeOn: (cfg.executeOn || 'load') as ExecuteOn,
      priority: Number(cfg.calculationPriority) || 0,
      order, keepOnEmpty: cfg.emptyResult === 'keep', dailyRefresh: cfg.dailyRefresh === true, deps: [],
    });
  }
  const writers = new Map<string, CalcStep[]>();
  for (const s of steps) { const w = writers.get(s.target); if (w) w.push(s); else writers.set(s.target, [s]); }
  for (const s of steps) {
    const deps = new Set<string>();
    for (const i of s.inputs) for (const w of writers.get(i) || []) if (w.id !== s.id) deps.add(w.id);
    s.deps = [...deps];
  }

  const byId = new Map(steps.map(s => [s.id, s]));
  const rank = (a: CalcStep, b: CalcStep) => a.priority - b.priority || a.order - b.order;
  const remaining = new Map(steps.map(s => [s.id, s.deps.length]));
  const dependents = new Map<string, string[]>();
  for (const s of steps) for (const d of s.deps) { const l = dependents.get(d); if (l) l.push(s.id); else dependents.set(d, [s.id]); }
  const ready = steps.filter(s => !s.deps.length).sort(rank);
  const sorted: CalcStep[] = [];
  while (ready.length) {
    const s = ready.shift()!;
    sorted.push(s);
    for (const d of dependents.get(s.id) || []) {
      const n = remaining.get(d)! - 1;
      remaining.set(d, n);
      if (n === 0) { ready.push(byId.get(d)!); ready.sort(rank); }
    }
  }
  const cycles: CalcStep[][] = [];
  const left = new Set(steps.filter(s => remaining.get(s.id)! > 0).map(s => s.id));
  const blocked = [...left];
  while (left.size) {
    // Walk dependencies until a step repeats to name one cycle.
    const path: string[] = [];
    let cur: string | undefined = left.values().next().value;
    while (cur && !path.includes(cur)) {
      path.push(cur);
      cur = byId.get(cur)!.deps.find(d => left.has(d));
    }
    if (!cur) { path.forEach(id => left.delete(id)); continue; }
    const loop = path.slice(path.indexOf(cur)).reverse().map(id => byId.get(id)!);
    cycles.push(loop);
    path.forEach(id => left.delete(id));
  }
  return { formId, steps: sorted, byId, cycles, blocked, unsupported };
}

export function cycleMessage(cycle: CalcStep[], fields: Map<string, CalcField>): string {
  const names = cycle.map(s => fields.get(s.target)?.label || s.label);
  return `Circular calculation: ${[...names, names[0]].join(' → ')}`;
}

/** The given steps and everything that depends on them. */
export function withDependents(plan: CalcPlan, ids: Iterable<string>): Set<string> {
  const out = new Set(ids);
  const targets = new Set<string>();
  for (const s of plan.steps) {
    if (out.has(s.id) || s.inputs.some(i => targets.has(i))) { out.add(s.id); targets.add(s.target); }
  }
  return out;
}

export interface StepResult {
  stepId: string;
  fieldId: string;
  value?: any;
  error?: string;
  skipped?: boolean;
}

export interface RunResult {
  values: Record<string, any>;
  changes: Record<string, any>;
  results: StepResult[];
}

export interface RunOptions {
  /** Steps to run. Dependents of a changed result also run when `follow` allows them. */
  start: Set<string>;
  follow?: (step: CalcStep) => boolean;
  identities?: IdentityResolver;
}

export async function runPlan(plan: CalcPlan, runner: CalcRunner, record: CalcRecord, opts: RunOptions): Promise<RunResult> {
  const values = { ...record.submission_data };
  const rec: CalcRecord = { ...record, submission_data: values };
  const changes: Record<string, any> = {};
  const results: StepResult[] = [];
  const failed = new Map<string, string>();
  const changed = new Set<string>();

  const runStep = async (step: CalcStep) => {
    const blocked = step.inputs.find(i => failed.has(i));
    if (blocked) {
      failed.set(step.target, failed.get(blocked)!);
      results.push({ stepId: step.id, fieldId: step.target, skipped: true, error: `Skipped because ${failed.get(blocked)} could not be calculated` });
      return;
    }
    try {
      const compiled = await runner.prepare(step.query);
      const field = runner.field(step.target);
      const raw = step.info.local ? runner.evaluateLocal(step.query, rec, compiled) : await runner.evaluate(step.query, rec);
      let value = coerceValue(field, raw, values[step.target]);
      if (step.keepOnEmpty && isBlank(value)) {
        results.push({ stepId: step.id, fieldId: step.target, value: values[step.target] });
        return;
      }
      if (opts.identities && !sameValue(values[step.target], value)) value = await opts.identities.check(field, value);
      if (!sameValue(values[step.target], value)) {
        values[step.target] = value;
        changes[step.target] = value;
        changed.add(step.target);
      }
      results.push({ stepId: step.id, fieldId: step.target, value });
    } catch (err) {
      const label = runner.field(step.target)?.label || step.label;
      failed.set(step.target, label);
      results.push({ stepId: step.id, fieldId: step.target, error: err instanceof Error ? err.message : String(err) });
    }
  };

  // Run independent steps of the same level together.
  const steps = plan.steps;
  for (let i = 0; i < steps.length;) {
    const wave: CalcStep[] = [];
    const inWave = new Set<string>();
    const writing = new Set<string>();
    while (i < steps.length) {
      const s = steps[i];
      if (s.deps.some(d => inWave.has(d)) || writing.has(s.target)) break;
      inWave.add(s.id);
      writing.add(s.target);
      if (opts.start.has(s.id) || (opts.follow && s.inputs.some(x => changed.has(x) || failed.has(x)) && opts.follow(s))) wave.push(s);
      i++;
    }
    if (wave.length === 1) await runStep(wave[0]);
    else if (wave.length) await Promise.all(wave.map(runStep));
  }
  return { values, changes, results };
}

/** Steps that should run when a record is opened. */
export function stepsOnOpen(plan: CalcPlan, values: Record<string, any>): Set<string> {
  const out = new Set<string>();
  for (const s of plan.steps) {
    if (s.executeOn === 'load' || s.executeOn === 'linked-change') out.add(s.id);
    else if (s.executeOn === 'field-change' && isBlank(values[s.target])) out.add(s.id);
  }
  return out;
}

export function stepsForChanges(plan: CalcPlan, changedFields: Iterable<string>): Set<string> {
  const changed = new Set(changedFields);
  const out = new Set<string>();
  for (const s of plan.steps) {
    if (!isAutomatic(s)) continue;
    if (s.inputs.some(i => changed.has(i))) out.add(s.id);
  }
  return out;
}

/** Record columns a query can read besides form fields. */
const COLUMNS = ['approval_status', 'submitted_by', 'submitted_at', 'submission_ref_id'];

/**
 * Steps to run after a record was written outside its form. `changed` maps each changed field or
 * column to when it changed. A result that was typed in at the same time as its inputs is kept
 * for calculations that only run when a field changes.
 */
export function stepsForWrite(plan: CalcPlan, values: Record<string, any>, changed: Record<string, number>, isNew: boolean): Set<string> {
  const out = isNew ? stepsOnOpen(plan, values) : new Set<string>();
  for (const s of plan.steps) {
    if (!isAutomatic(s) || out.has(s.id)) continue;
    const times = s.inputs.filter(i => i in changed).map(i => changed[i]);
    for (const c of COLUMNS) if (c in changed && s.query.includes(c)) times.push(changed[c]);
    if (!times.length) continue;
    if (s.executeOn === 'field-change' && s.target in changed && changed[s.target] >= Math.max(...times)) continue;
    out.add(s.id);
  }
  return out;
}

export const isAutomatic = (s: CalcStep) => s.executeOn === 'load' || s.executeOn === 'field-change' || s.executeOn === 'linked-change';
