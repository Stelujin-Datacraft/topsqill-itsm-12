export const DASHBOARD_DRAG_THROUGH_CLASS = 'dashboard-drag-through';

export const DASHBOARD_DRAG_CANCEL_SELECTOR = [
  `button:not(.${DASHBOARD_DRAG_THROUGH_CLASS})`,
  'input',
  'select',
  'textarea',
  'a',
  `[role='button']:not(.${DASHBOARD_DRAG_THROUGH_CLASS})`,
  '.dashboard-no-drag',
  '.react-resizable-handle',
].join(', ');

export function isDashboardDragCancelled(target: EventTarget | null) {
  if (!target || typeof target !== 'object' || !('closest' in target)) return false;
  const element = target as { closest: (selector: string) => unknown };
  return Boolean(element.closest(DASHBOARD_DRAG_CANCEL_SELECTOR));
}
