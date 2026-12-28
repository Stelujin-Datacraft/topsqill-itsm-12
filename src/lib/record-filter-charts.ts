/* eslint-disable @typescript-eslint/no-explicit-any -- Chart configuration and form data are dynamic. */
import { evaluateFilterCondition, evaluateSubmissionFilters } from '@/utils/filterUtils';
import { evaluateRecordFilter, isTypedRecordFilter, rememberSubmission } from './record-filters';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';

function sqlText(value: any): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function evaluateChartFilters(
  submission: any,
  config: any,
  fieldTypes: Record<string, string>,
): boolean {
  rememberSubmission(submission);
  const data = submission?.submission_data || {};
  const filters: any[] = config.filters || [];
  const evaluate = (filter: any): boolean => {
    const fieldType = fieldTypes[filter.field] || '';
    if (isTypedRecordFilter(filter)) {
      return evaluateRecordFilter(submission, filter, { fieldType: fieldType || undefined });
    }
    return evaluateFilterCondition(data[filter.field], filter.operator, filter.value, fieldType);
  };
  if (config.useManualFilterLogic && config.filterLogicExpression && filters.length > 1) {
    // The database chart function applies all filters with AND; client charts honor manual logic.
    if (filters.some(isTypedRecordFilter)) {
      const context: Record<string, boolean> = {};
      filters.forEach((f, i) => { context[String(i + 1)] = evaluate(f); });
      try {
        return ExpressionEvaluator.evaluate(config.filterLogicExpression, context);
      } catch {
        return filters.every(evaluate);
      }
    }
    return evaluateSubmissionFilters(data, filters, true, config.filterLogicExpression, fieldTypes);
  }
  return filters.every(evaluate);
}

/** Aggregate drilldown charts when filters cannot be evaluated by the existing database function. */
export function aggregateFilteredDrilldown(
  submissions: any[],
  config: any,
  fieldTypes: Record<string, string>,
  drilldownLevels: string[],
  drilldownValues: string[],
): any[] {
  const level = drilldownValues.length;
  const dimension = level > 0 && level < drilldownLevels.length
    ? drilldownLevels[level]
    : (drilldownLevels[level] || drilldownLevels[0]);
  const metric = config.metricAggregations?.[0];
  const metrics: string[] = config.metrics || [];
  let aggregation: string;
  let metricField: string | undefined;
  if (metric) {
    aggregation = metric.aggregation || 'count';
    metricField = metric.fieldId;
    if (!metricField) aggregation = 'count';
  } else {
    aggregation = config.aggregation || 'count';
    metricField = metrics[0];
    if (!metrics.length) aggregation = 'count';
  }
  if (!['count', 'sum', 'avg', 'max', 'min'].includes(aggregation)) aggregation = 'count';

  const groups = new Map<string | null, { count: number; values: number[] }>();
  for (const submission of submissions) {
    if (!evaluateChartFilters(submission, config, fieldTypes)) continue;
    const data = submission.submission_data || {};
    let matchesDrilldown = true;
    for (let i = 0; i < drilldownLevels.length && i < drilldownValues.length; i++) {
      if (drilldownValues[i] !== null && drilldownValues[i] !== undefined
        && sqlText(data[drilldownLevels[i]]) !== String(drilldownValues[i])) {
        matchesDrilldown = false;
        break;
      }
    }
    if (!matchesDrilldown) continue;
    const key = dimension ? sqlText(data[dimension]) : null;
    let group = groups.get(key);
    if (!group) {
      group = { count: 0, values: [] };
      groups.set(key, group);
    }
    group.count++;
    if (aggregation !== 'count' && metricField) {
      const raw = data[metricField];
      const candidate = raw && typeof raw === 'object' ? (raw.amount ?? raw.value) : raw;
      if (candidate === undefined || candidate === null || candidate === '') {
        group.values.push(0);
      } else {
        const text = typeof candidate === 'string' ? candidate.replace(/^[A-Z]{3}:/, '') : candidate;
        const n = Number(text);
        if (Number.isFinite(n)) group.values.push(n);
      }
    }
  }

  const result = [...groups.entries()].map(([key, group]) => {
    let value = 0;
    const values = group.values;
    switch (aggregation) {
      case 'sum': value = values.reduce((a, b) => a + b, 0); break;
      case 'avg': value = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0; break;
      case 'max': value = values.length ? values.reduce((a, b) => Math.max(a, b)) : 0; break;
      case 'min': value = values.length ? values.reduce((a, b) => Math.min(a, b)) : 0; break;
      default: value = group.count;
    }
    return { name: dimension ? (key ?? 'Unknown') : 'Total', value, additional_data: {} };
  });
  return result.sort((a, b) => a.name.localeCompare(b.name));
}
