/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { useEffect, useMemo, useRef } from 'react';
import type { Form } from '@/types/form';
import { CalculationCoordinator } from '@/lib/calculations/coordinator';
import { canCalculate, toCalcFields } from '@/lib/calculations/runtime';
import type { CalcRecord } from '@/lib/calculations/core/engine';

interface Options {
  form: Pick<Form, 'id' | 'fields'> & { layout?: any } | null | undefined;
  formData: Record<string, any>;
  setFormData: (update: (prev: Record<string, any>) => Record<string, any>) => void;
  record?: Omit<CalcRecord, 'submission_data'>;
  persist?: boolean;
  enabled?: boolean;
}

export function useFormCalculations({ form, formData, setFormData, record, persist = false, enabled = true }: Options): CalculationCoordinator | null {
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const setRef = useRef(setFormData);
  setRef.current = setFormData;
  const recordRef = useRef(record);
  recordRef.current = record;

  const formId = form?.id;
  const fields = form?.fields;
  const timezone = form?.layout?.calculationSchedule?.timezone as string | undefined;
  const dateOnRead = form?.layout?.calculationSchedule?.dateOnRead === true;
  const recordId = record?.id;

  const coordinator = useMemo(() => {
    if (!enabled || !formId || !Array.isArray(fields)) return null;
    if (!fields.some(f => f?.type === 'query-field' && canCalculate(f.customConfig?.query || ''))) return null;
    return new CalculationCoordinator(
      formId,
      toCalcFields(formId, fields),
      { ...(recordRef.current || {}), id: recordId },
      {
        apply: changes => setRef.current(prev => ({ ...prev, ...changes })),
        persist: () => persistRef.current,
      },
      timezone,
      dateOnRead,
    );
  }, [enabled, formId, fields, recordId, timezone, dateOnRead]);

  useEffect(() => {
    if (!coordinator) return;
    coordinator.resume();
    return () => coordinator.dispose();
  }, [coordinator]);

  useEffect(() => {
    coordinator?.observe(formData || {});
  }, [coordinator, formData]);

  return coordinator;
}
