import { useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CalculationCoordinator } from '@/lib/calculations/coordinator';
import type { FormField } from '@/types/form';
import { calculationsWritingField } from '@/lib/calculationFieldDisplay';

const noSubscribe = () => () => undefined;

export function CalculationFieldError({
  fieldId,
  formFields,
  calculations,
}: {
  fieldId: string;
  formFields: FormField[];
  calculations?: CalculationCoordinator | null;
}) {
  const writers = calculationsWritingField(fieldId, formFields);
  const error = useSyncExternalStore(
    calculations?.subscribe || noSubscribe,
    () => writers.map((writer) => calculations?.state(writer.id)?.result?.error || '').find(Boolean) || '',
  );
  if (!error) return null;
  return <p className="text-sm text-destructive" role="alert">{error}</p>;
}

export function CalculationRefreshButton({
  fieldId,
  formFields,
  calculations,
}: {
  fieldId: string;
  formFields: FormField[];
  calculations?: CalculationCoordinator | null;
}) {
  const writers = calculationsWritingField(fieldId, formFields);
  const snapshot = useSyncExternalStore(
    calculations?.subscribe || noSubscribe,
    () => writers.map((writer) => {
      const state = calculations?.state(writer.id);
      return `${state?.running ? '1' : '0'}:${state?.result?.error || ''}`;
    }).join('|'),
  );

  if (!writers.length || !calculations) return null;

  const running = snapshot.split('|').some((part) => part.startsWith('1:'));

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-7 w-7"
      aria-label="Refresh result"
      title="Refresh result"
      disabled={running}
      onClick={() => {
        writers.forEach((writer) => {
          void calculations.run(writer.id);
        });
      }}
    >
      <RefreshCw className={`h-4 w-4 ${running ? 'animate-spin' : ''}`} />
    </Button>
  );
}
