function savedOrderOf(item: unknown): number | null {
  if (!item || typeof item !== 'object') return null;
  const record = item as { sort_order?: number | null; sortOrder?: number | null };
  return record.sort_order ?? record.sortOrder ?? null;
}

export function compareSavedOrder<T>(
  a: T,
  b: T,
  fallback: (left: T, right: T) => number,
): number {
  const left = savedOrderOf(a);
  const right = savedOrderOf(b);
  if (left == null && right == null) return fallback(a, b);
  if (left == null) return 1;
  if (right == null) return -1;
  if (left !== right) return left - right;
  return fallback(a, b);
}

export function sortBySavedOrder<T>(
  items: T[],
  fallback: (left: T, right: T) => number,
): T[] {
  return [...items].sort((left, right) => compareSavedOrder(left, right, fallback));
}

export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (index < 0 || target < 0 || target >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}

/** Keep other ids in place and refill the moved subset in its new order. */
export function mergeMovedSubset(fullIds: string[], movedSubset: string[]): string[] {
  const subset = new Set(movedSubset);
  let index = 0;
  const merged = fullIds.map((id) => (subset.has(id) ? movedSubset[index++] : id));
  const missing = movedSubset.filter((id) => !fullIds.includes(id));
  return [...merged, ...missing];
}
