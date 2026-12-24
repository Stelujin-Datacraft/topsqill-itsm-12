/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/components/dashboards/dashboardLayout.test.ts
 */
import assert from 'node:assert/strict';
import {
  boxesOverlap,
  nextOpenReportLayout,
  settleDraggedReport,
  settleResizedReport,
} from './dashboardLayout';

const sideBySide = [
  { i: 'a', x: 0, y: 0, w: 6, h: 8 },
  { i: 'b', x: 6, y: 0, w: 6, h: 8 },
];

const swapped = settleDraggedReport(
  [
    { i: 'a', x: 6, y: 0, w: 6, h: 8 },
    { i: 'b', x: 6, y: 0, w: 6, h: 8 },
  ],
  'a',
  { x: 0, y: 0, w: 6, h: 8 },
);
assert.deepEqual(
  swapped.find((item) => item.i === 'a'),
  { i: 'a', x: 6, y: 0, w: 6, h: 8 },
);
assert.deepEqual(
  swapped.find((item) => item.i === 'b'),
  { i: 'b', x: 0, y: 0, w: 6, h: 8 },
);

const droppedBelow = settleDraggedReport(
  [
    { i: 'a', x: 0, y: 8, w: 6, h: 8 },
    { i: 'b', x: 6, y: 0, w: 6, h: 8 },
  ],
  'a',
  { x: 0, y: 0, w: 6, h: 8 },
);
assert.equal(droppedBelow.find((item) => item.i === 'a')?.y, 8);
assert.equal(droppedBelow.find((item) => item.i === 'b')?.x, 6);

const resized = settleResizedReport(
  [
    { i: 'a', x: 0, y: 0, w: 6, h: 4 },
    { i: 'b', x: 3, y: 0, w: 3, h: 4 },
    { i: 'c', x: 6, y: 0, w: 3, h: 4 },
  ],
  'a',
);
assert.equal(resized.find((item) => item.i === 'a')?.w, 6);
assert.equal(resized.find((item) => item.i === 'b')?.y, 4);
assert.equal(boxesOverlap(resized[0], resized[1]), false);
assert.equal(boxesOverlap(resized[0], resized[2]), false);

const open = nextOpenReportLayout(sideBySide, 2);
assert.equal(open.y, 8);
assert.equal(boxesOverlap(open, sideBySide[0]), false);

console.log('dashboard layout checks passed');
