import type { ReactElement } from 'react';
import { Legend } from 'recharts';

/** Room for the axis title above the plot, tick labels, and a balanced inset. */
export const cartesianChartMargin = { top: 32, right: 16, left: 8, bottom: 36 };

export const numericYAxisWidth = 52;
export const textYAxisWidth = 88;
export const categoryXAxisHeight = 72;
export const chartLegendHeight = 32;

type AxisLabelProps = {
  viewBox?: { x?: number; y?: number; width?: number };
};

/**
 * Draws the Y-axis title above the plot and fully to the left of the axis line,
 * so the title does not cross the axis or the top tick.
 * Recharts gives the axis label a viewBox whose x is the axis inset and whose
 * width is the axis width. The axis line sits at x + width.
 */
export function yAxisTitle(value: string) {
  return {
    value,
    content: ((props: AxisLabelProps) => {
      const inset = props.viewBox?.x ?? 0;
      const axisWidth = props.viewBox?.width ?? numericYAxisWidth;
      const axisX = inset + axisWidth;
      const axisY = props.viewBox?.y ?? 0;
      return (
        <text
          x={axisX - 8}
          y={Math.max(14, axisY - 12)}
          textAnchor="end"
          fill="hsl(var(--foreground))"
          fontSize={12}
          fontWeight={500}
        >
          {value}
        </text>
      );
    }) as unknown as ReactElement,
  };
}

/** Axis titles sit in the same band as the legend, so the legend carries the series name. */
export function xAxisTitle(value: string, showLegend: boolean) {
  if (showLegend || !value) return undefined;
  return { value, position: 'insideBottom' as const, offset: -5 };
}

export function chartLegend(show: boolean) {
  if (!show) return null;
  return (
    <Legend
      verticalAlign="bottom"
      align="center"
      height={chartLegendHeight}
      iconSize={10}
      wrapperStyle={{ fontSize: 12, paddingTop: 2 }}
      formatter={(value) => <span className="text-foreground">{value}</span>}
    />
  );
}

export function pieChartLayout(showLegend: boolean) {
  return {
    margin: { top: 12, right: 12, bottom: showLegend ? 8 : 12, left: 12 },
    cy: showLegend ? '46%' : '50%',
    outerRadius: showLegend ? '62%' : '70%',
  };
}
