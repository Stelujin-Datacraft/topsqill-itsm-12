export type LabelOverflow = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

/**
 * Extra drawing size needed so SVG labels that spill past the chart stay visible
 * after the drawing is scaled into the report card. Overflow is measured in
 * screen pixels; the pie is centered, so each side needs the overflow added twice.
 */
export function labelOverflowBoost(overflow: LabelOverflow, scale: number) {
  const safeScale = scale > 0 ? scale : 1;
  const horizontal = Math.max(overflow.left, overflow.right, 0) / safeScale;
  const vertical = Math.max(overflow.top, overflow.bottom, 0) / safeScale;
  return {
    width: horizontal > 0.5 ? Math.ceil(horizontal * 2 + 8) : 0,
    height: vertical > 0.5 ? Math.ceil(vertical * 2 + 8) : 0,
  };
}

export function measureLabelOverflow(root: ParentNode): LabelOverflow {
  const overflow = { left: 0, right: 0, top: 0, bottom: 0 };
  const labels = root.querySelectorAll('svg text');
  for (const label of labels) {
    const svg = label.closest('svg');
    if (!svg) continue;
    const textBox = label.getBoundingClientRect();
    const svgBox = svg.getBoundingClientRect();
    if (textBox.width === 0 && textBox.height === 0) continue;
    overflow.left = Math.max(overflow.left, svgBox.left - textBox.left);
    overflow.right = Math.max(overflow.right, textBox.right - svgBox.right);
    overflow.top = Math.max(overflow.top, svgBox.top - textBox.top);
    overflow.bottom = Math.max(overflow.bottom, textBox.bottom - svgBox.bottom);
  }
  return overflow;
}
