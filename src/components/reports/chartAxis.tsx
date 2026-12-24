import type { ReactElement } from 'react';
import { Legend } from 'recharts';

/** Room for the axis title above the plot, tick labels, and a balanced inset. */
export function cartesianMargin(showLegend: boolean) {
  return { top: 32, right: 16, left: 8, bottom: showLegend ? 4 : 28 };
}

/** @deprecated Use cartesianMargin so the legend and axis title share the bottom band. */
export const cartesianChartMargin = cartesianMargin(true);

export const numericYAxisWidth = 52;
export const textYAxisWidth = 88;
export const categoryXAxisHeight = 72;
export const chartLegendHeight = 32;

type AxisLabelProps = {
  viewBox?: { x?: number; y?: number; width?: number };
};

/**
 * Size the category axis to the longest label so short names do not leave a
 * large empty band under the plot. Long labels stay readable and ChartFit
 * grows the drawing if a label still spills past the card.
 */
export function categoryAxisHeight(
  labels: Array<string | number | null | undefined>,
  options?: { angled?: boolean; title?: boolean },
) {
  const angled = options?.angled !== false;
  const longest = labels.reduce<number>((max, label) => Math.max(max, String(label ?? '').trim().length), 0);
  const tickRoom = angled ? Math.ceil(Math.min(longest, 18) * 4.6) + 18 : 28;
  const titleRoom = options?.title ? 16 : 0;
  return Math.min(84, Math.max(angled ? 40 : 28, tickRoom + titleRoom));
}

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
