/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/components/reports/chartFitOverflow.test.ts
 */
import assert from 'node:assert/strict';
import { labelOverflowBoost } from './chartFitOverflow';

assert.deepEqual(
  labelOverflowBoost({ left: 0, right: 0, top: 0, bottom: 0 }, 1),
  { width: 0, height: 0 },
);

// A label clipped by 45px on the left of a half-size chart needs about 90 drawing pixels.
assert.deepEqual(
  labelOverflowBoost({ left: 45, right: 0, top: 0, bottom: 0 }, 0.5),
  { width: 188, height: 0 },
);

assert.deepEqual(
  labelOverflowBoost({ left: 0, right: 0, top: 10, bottom: 0 }, 1),
  { width: 0, height: 28 },
);

console.log('chartFitOverflow tests passed');
