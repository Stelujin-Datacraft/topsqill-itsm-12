export interface DashboardReportBox {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DashboardReportRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const GRID_COLS = 12;
const SWAP_OVERLAP_RATIO = 0.25;

export function boxesOverlap(a: DashboardReportRect, b: DashboardReportRect) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function overlapArea(a: DashboardReportRect, b: DashboardReportRect) {
  const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (width <= 0 || height <= 0) return 0;
  return width * height;
}

function cloneLayout(layout: DashboardReportBox[]) {
  return layout.map((item) => ({ i: item.i, x: item.x, y: item.y, w: item.w, h: item.h }));
}

function clampBox(item: DashboardReportBox) {
  const w = Math.min(Math.max(item.w, 1), GRID_COLS);
  const x = Math.min(Math.max(item.x, 0), GRID_COLS - w);
  return { ...item, x, y: Math.max(item.y, 0), w, h: Math.max(item.h, 1) };
}

function overlapsAny(item: DashboardReportBox, layout: DashboardReportBox[]) {
  return layout.some((other) => other.i !== item.i && boxesOverlap(item, other));
}

/** Move one card down until it no longer covers another card. */
export function placeReportWithoutOverlap(layout: DashboardReportBox[], reportId: string) {
  const next = cloneLayout(layout).map(clampBox);
  const moved = next.find((item) => item.i === reportId);
  if (!moved) return next;

  let guard = 0;
  while (overlapsAny(moved, next) && guard < 200) {
    moved.y += 1;
    guard += 1;
  }
  return next;
}

/**
 * Dropping a card onto another card exchanges their places.
 * The dragged card takes the other card's box, and the other card takes the dragged card's previous box.
 */
export function settleDraggedReport(
  originLayout: DashboardReportBox[],
  dropped: DashboardReportBox,
  previous: DashboardReportRect,
) {
  const next = cloneLayout(originLayout).map(clampBox);
  const moved = next.find((item) => item.i === dropped.i);
  if (!moved) return next;

  const dropBox = clampBox({ ...dropped });
  let target: DashboardReportBox | null = null;
  let bestArea = 0;
  for (const other of next) {
    if (other.i === dropped.i) continue;
    const area = overlapArea(dropBox, other);
    if (area > bestArea) {
      bestArea = area;
      target = other;
    }
  }

  const dropArea = Math.max(dropBox.w * dropBox.h, 1);
  if (target && bestArea / dropArea >= SWAP_OVERLAP_RATIO) {
    moved.x = target.x;
    moved.y = target.y;
    moved.w = target.w;
    moved.h = target.h;
    target.x = previous.x;
    target.y = previous.y;
    target.w = previous.w;
    target.h = previous.h;
    return next.map(clampBox);
  }

  moved.x = dropBox.x;
  moved.y = dropBox.y;
  moved.w = dropBox.w;
  moved.h = dropBox.h;
  return placeReportWithoutOverlap(next, dropped.i);
}

/** Keep the resized card and move covered cards below it. */
export function settleResizedReport(layout: DashboardReportBox[], resizedId: string) {
  const next = cloneLayout(layout).map(clampBox);
  const resized = next.find((item) => item.i === resizedId);
  if (!resized) return next;

  const queue = [resizedId];
  const seen = new Set<string>();
  while (queue.length) {
    const currentId = queue.shift() as string;
    if (seen.has(currentId)) continue;
    seen.add(currentId);
    const current = next.find((item) => item.i === currentId);
    if (!current) continue;

    for (const other of next) {
      if (other.i === current.i || !boxesOverlap(current, other)) continue;
      other.y = current.y + current.h;
      queue.push(other.i);
    }
  }

  return next.map(clampBox);
}

export function nextOpenReportLayout(layout: DashboardReportBox[], index: number): DashboardReportRect {
  const fallback = {
    x: (index % 2) * 6,
    y: Math.floor(index / 2) * 8,
    w: 6,
    h: 8,
  };
  if (!overlapsAny({ i: '__new__', ...fallback }, layout)) return fallback;

  let y = 0;
  for (const item of layout) y = Math.max(y, item.y + item.h);
  return { x: 0, y, w: 6, h: 8 };
}
