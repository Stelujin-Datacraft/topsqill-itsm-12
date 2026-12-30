import { ExpressionEvaluator } from '@/utils/expressionEvaluator';
import {
  evaluateRecordFilter,
  isRecordFilterComplete,
  isTypedRecordFilter,
  type RecordFilter,
} from '@/lib/record-filters';

type ConfiguredFilter = RecordFilter & { logic?: string };

/** True when a cross-reference row satisfies the filters saved on the field. */
export function recordMatchesConfiguredFilters(
  row: Record<string, unknown>,
  filters: ConfiguredFilter[] | undefined,
  filterLogic?: string,
  currentData?: Record<string, unknown>,
): boolean {
  const active = (filters || []).filter((filter) => filter?.field);
  if (active.length === 0) return true;

  const results = active.map((filter) => {
    if (isTypedRecordFilter(filter) && !isRecordFilterComplete(filter)) return true;
    if (!isTypedRecordFilter(filter) && filter.operator !== 'exists' && filter.operator !== 'not_exists' && (filter.value === undefined || filter.value === '')) {
      return true;
    }
    return evaluateRecordFilter(row, filter, { currentData });
  });

  const logic = (filterLogic || '').trim();
  if (logic) {
    const context: Record<string, boolean> = {};
    results.forEach((matched, index) => {
      context[String(index + 1)] = matched;
    });
    try {
      return ExpressionEvaluator.evaluate(logic, context);
    } catch {
      // A bad expression falls back to AND, matching the record query.
    }
  }

  return results.reduce((result, matched, index) => {
    if (index === 0) return matched;
    return (active[index].logic || 'AND').toUpperCase() === 'OR' ? result || matched : result && matched;
  }, true);
}
