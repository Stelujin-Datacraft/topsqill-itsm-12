/** Implemented by the calculation queue once the server has started. */
export interface CalculationSettler {
  settle(since: number, submissionId?: string): Promise<void>;
  calculatedValues(formId: string, submissionId: string): Promise<Record<string, unknown> | null>;
}

let settler: CalculationSettler | null = null;

export function setCalculationSettler(next: CalculationSettler | null) { settler = next; }

const MAX_WAIT_MS = 5000;

interface StepContext {
  submissionId?: string;
  triggerData?: { formId?: string; submissionData?: Record<string, unknown> } & Record<string, unknown>;
}

/**
 * Wait until calculations for records written since the given time are saved, so the next workflow step
 * reads current values. Calculated fields in the step context are brought up to date as well. Gives up
 * after a few seconds; the background worker then finishes the rest.
 */
export async function settleCalculations(context: StepContext, since: number, onlyThisRecord = false): Promise<void> {
  if (!settler) return;
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      settler.settle(since, onlyThisRecord ? context.submissionId : undefined),
      new Promise<void>(r => { timer = setTimeout(r, MAX_WAIT_MS); }),
    ]);
    const { submissionId, triggerData } = context;
    if (!submissionId || !triggerData?.formId || !triggerData.submissionData || typeof triggerData.submissionData !== 'object') return;
    const values = await settler.calculatedValues(triggerData.formId, submissionId);
    if (values) context.triggerData = { ...triggerData, submissionData: { ...triggerData.submissionData, ...values } };
  } catch (err) {
    console.warn('Calculations could not be refreshed:', err instanceof Error ? err.message : err);
  } finally {
    clearTimeout(timer);
  }
}
