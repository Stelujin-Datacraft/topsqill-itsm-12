/**
 * Trial and request rules for the org Billing storefront.
 *
 *   npx tsx test/entitlements/billing-offer.test.ts
 */
import assert from 'assert';
import { hadTrialFromRows, offerFor, trialEndsAt, TRIAL_DAYS } from '../../src/entitlements/billing-offer';

assert.equal(TRIAL_DAYS, 14);

assert.deepEqual(
  offerFor({ kind: 'module', level: 'none', source: null, pending: false, hadTrial: false }),
  { canTrial: true, canRequest: true, state: 'none' },
);
assert.deepEqual(
  offerFor({ kind: 'solution', level: 'none', source: null, pending: false, hadTrial: true }),
  { canTrial: false, canRequest: true, state: 'none' },
);
assert.deepEqual(
  offerFor({ kind: 'module', level: 'none', source: null, pending: true, hadTrial: false }),
  { canTrial: false, canRequest: false, state: 'pending' },
);
assert.deepEqual(
  offerFor({ kind: 'module', level: 'full', source: 'trial', pending: false, hadTrial: true }),
  { canTrial: false, canRequest: true, state: 'trial' },
);
assert.deepEqual(
  offerFor({ kind: 'module', level: 'full', source: 'plan', pending: false, hadTrial: false }),
  { canTrial: false, canRequest: false, state: 'included' },
);
assert.deepEqual(
  offerFor({ kind: 'module', level: 'grace', source: 'add_on', pending: false, hadTrial: false }),
  { canTrial: false, canRequest: false, state: 'included' },
);
assert.deepEqual(
  offerFor({ kind: 'module', level: 'read_only', source: 'trial', pending: false, hadTrial: false }),
  { canTrial: true, canRequest: true, state: 'read_only' },
);
assert.deepEqual(
  offerFor({ kind: 'plan', level: 'none', source: null, pending: false, hadTrial: false }),
  { canTrial: false, canRequest: true, state: 'none' },
);

assert.equal(hadTrialFromRows([{ source: 'trial' }]), true);
assert.equal(hadTrialFromRows([{ action: 'trial', status: 'approved' }]), true);
assert.equal(hadTrialFromRows([{ action: 'trial', status: 'cancelled' }]), false);
assert.equal(hadTrialFromRows([{ source: 'add_on' }]), false);
assert.equal(trialEndsAt(new Date('2026-12-03T00:00:00Z')).toISOString(), '2026-12-17T00:00:00.000Z');

console.log('billing offer tests passed');
