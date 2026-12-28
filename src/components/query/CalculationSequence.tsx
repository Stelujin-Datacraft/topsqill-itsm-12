/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { calculationWarnings, tryAnalyze } from '@/lib/calculations/core/engine';
import { toCalcField, type CalcField } from '@/lib/calculations/core/fields';
import { buildPlan, cycleMessage, isCalculationQuery, type CalcPlan } from '@/lib/calculations/core/plan';

export interface CalculationReview {
  fields: Map<string, CalcField>;
  plan: CalcPlan;
  warnings: string[];
  errors: string[];
}

/** Review a form's calculations with one query field replaced by its unsaved settings. */
export function reviewCalculations(formId: string, formFields: any[], draft?: { id: string; label: string; config: Record<string, any> }): CalculationReview {
  const fields = new Map<string, CalcField>();
  for (const f of formFields) if (f?.id) fields.set(f.id, toCalcField(f, formId));
  const warnings: string[] = [];
  const errors: string[] = [];
  if (draft) fields.set(draft.id, toCalcField({ id: draft.id, type: 'query-field', label: draft.label, customConfig: draft.config }, formId));
  const plan = buildPlan(formId, fields.values());
  for (const c of plan.cycles) {
    if (!draft || c.some(s => s.id === draft.id)) errors.push(cycleMessage(c, fields));
  }
  const query = draft?.config.query;
  if (isCalculationQuery(query)) {
    const info = tryAnalyze(query);
    if (info) {
      if (info.calc.formId !== formId) warnings.push('This calculation writes to another form, so it will not run with this form.');
      warnings.push(...calculationWarnings(info, fields.get(info.calc.fieldId)));
      if (draft!.config.executeOn === 'linked-change' && !info.links.length) warnings.push('Use LINKED() in this query so changes to linked records can refresh it.');
    }
  }
  return { fields, plan, warnings, errors };
}

export function useCalculationReview(formId: string | undefined, formFields: any[] | undefined, draft?: { id: string; label: string; config: Record<string, any> }) {
  const key = draft ? JSON.stringify([draft.id, draft.label, draft.config.query, draft.config.executeOn, draft.config.targetFieldId, draft.config.calculationPriority]) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (formId ? reviewCalculations(formId, formFields || [], draft) : null), [formId, formFields, key]);
}

export function CalculationNotes({ review }: { review: CalculationReview | null }) {
  if (!review || (!review.errors.length && !review.warnings.length)) return null;
  return (
    <div className="space-y-1" data-testid="calculation-notes">
      {review.errors.map(e => (
        <p key={e} className="flex items-start gap-1.5 text-xs text-destructive"><AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />{e}</p>
      ))}
      {review.warnings.map(w => (
        <p key={w} className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />{w}</p>
      ))}
    </div>
  );
}

export function CalculationSequence({ review, activeId }: { review: CalculationReview | null; activeId?: string }) {
  if (!review || !review.plan.steps.length) return null;
  const { plan, fields } = review;
  const name = (id: string) => fields.get(id)?.label || 'Field';
  return (
    <ol className="space-y-1" aria-label="Calculation sequence">
      {plan.steps.map((s, i) => {
        const after = s.deps.map(d => plan.byId.get(d)).filter(Boolean).map(d => name(d!.target));
        return (
          <li key={s.id} className={`flex items-start gap-2 rounded px-2 py-1 text-xs ${s.id === activeId ? 'bg-primary/10 font-medium' : 'bg-muted/40'}`}>
            <span className="w-4 shrink-0 text-muted-foreground">{i + 1}.</span>
            <span className="min-w-0">
              {name(s.target)}
              {after.length > 0 && <span className="font-normal text-muted-foreground"> after {after.join(', ')}</span>}
              {!s.info.local && <span className="font-normal text-muted-foreground"> · reads other records</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
