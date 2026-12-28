/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import React, { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import type { FormField } from '@/types/form';
import {
  formConditionIdentityVersion, loadFormConditionIdentity, subscribeFormConditionIdentity,
  typedConditions,
} from '@/lib/form-condition-identity';
import type { FilterIdentity } from '@/lib/typed-filters';

export interface FormConditionContextValue {
  fields?: FormField[];
  formData?: Record<string, any>;
  submissionId?: string;
}

export const FormConditionContext = createContext<FormConditionContextValue>({});

export function useFormConditionContext() {
  return useContext(FormConditionContext);
}

export function useFormConditionIdentity(conditions: unknown, userId?: string, submissionId?: string): {
  version: number;
  identity?: FilterIdentity;
} {
  const context = useFormConditionContext();
  const record = submissionId || context.submissionId;
  const version = useSyncExternalStore(
    subscribeFormConditionIdentity,
    formConditionIdentityVersion,
    formConditionIdentityVersion,
  );
  const [identity, setIdentity] = React.useState<FilterIdentity>();
  const relevant = typedConditions(conditions);
  const key = JSON.stringify(relevant.map(c => [c.operator, c.compareToField, c.compareToFieldTo]));

  useEffect(() => {
    let cancelled = false;
    if (!relevant.length) {
      setIdentity(undefined);
      return;
    }
    void loadFormConditionIdentity(relevant, userId, record).then(value => {
      if (!cancelled) setIdentity(value);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, userId, record]);

  return { version, identity };
}
