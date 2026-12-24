/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/components/dashboards/dashboardDrag.test.ts
 */
import assert from 'node:assert/strict';
import { DASHBOARD_DRAG_CANCEL_SELECTOR, DASHBOARD_DRAG_THROUGH_CLASS, isDashboardDragCancelled } from './dashboardDrag';

function fakeTarget(matches: string[]) {
  return {
    closest(selector: string) {
      return selector === DASHBOARD_DRAG_CANCEL_SELECTOR && matches.includes('cancel') ? {} : null;
    },
  } as unknown as EventTarget;
}

assert.match(DASHBOARD_DRAG_CANCEL_SELECTOR, new RegExp(`button:not\\(\\.${DASHBOARD_DRAG_THROUGH_CLASS}\\)`));
assert.equal(isDashboardDragCancelled(fakeTarget(['cancel'])), true);
assert.equal(isDashboardDragCancelled(fakeTarget([])), false);
assert.equal(isDashboardDragCancelled(null), false);

console.log('dashboard drag cancel checks passed');
