/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { useMemo } from 'react';
import type { FormField } from '@/types/form';
import { getLifecycleFields } from '@/lib/lifecycleVisibility';
import { useFormConditionIdentity } from '@/components/form-fields/FormConditionContext';
import { isTypedCondition } from '@/lib/form-conditions';

export function useLifecycleFields(
  fields: FormField[] | undefined,
  formData: Record<string, any>,
  submissionId?: string,
): FormField[] {
  const conditions = useMemo(() => (Array.isArray(fields) ? fields : [])
    .map(f => f.customConfig?.lifecycleVisibilityCondition)
    .filter(isTypedCondition), [fields]);
  const { identity } = useFormConditionIdentity(conditions, undefined, submissionId);
  return useMemo(
    () => getLifecycleFields(fields, formData, {
      ...identity,
      ...(submissionId ? { recordId: submissionId } : {}),
    }),
    [fields, formData, identity, submissionId],
  );
}
