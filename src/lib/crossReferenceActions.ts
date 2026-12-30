import { recordMatchesConfiguredFilters } from '@/lib/crossReferenceRecordFilters';

type ActionFilter = {
  field?: string;
  operator?: string;
  value?: unknown;
  logic?: string;
  typed?: boolean;
};

/** A cross-reference button stays visible unless the admin hides it or its conditions do not match the current record. */
export function crossReferenceActionVisible(
  enabled: boolean | undefined,
  filters: ActionFilter[] | undefined,
  filterLogic: string | undefined,
  currentData: Record<string, unknown> | undefined,
): boolean {
  if (enabled === false) return false;
  return recordMatchesConfiguredFilters(currentData || {}, filters as never, filterLogic, currentData);
}
