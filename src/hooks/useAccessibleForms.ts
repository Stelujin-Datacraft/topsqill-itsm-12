import { useMemo } from 'react';
import { useForm } from '@/contexts/FormContext';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';

export function useAccessibleForms() {
  const { forms, loading: formsLoading } = useForm();
  const { getVisibleResources, loading: unifiedLoading } = useUnifiedAccessControl();
  const loading = formsLoading || unifiedLoading;

  const accessibleForms = useMemo(
    () => (loading ? [] : getVisibleResources('forms', forms)),
    [forms, getVisibleResources, loading],
  );

  return {
    accessibleForms,
    loading,
  };
}