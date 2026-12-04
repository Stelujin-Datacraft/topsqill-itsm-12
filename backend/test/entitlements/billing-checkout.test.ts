/**
 * Pay → grant helpers for Billing checkout.
 *
 *   npx tsx test/entitlements/billing-checkout.test.ts
 */
import assert from 'assert';
import { createHmac } from 'crypto';
import {
  PAID_PERIOD_DAYS,
  canPayItem,
  checkoutModeFor,
  formatMoney,
  paidPeriodEnd,
  shouldSkipSettle,
} from '../../src/entitlements/billing-checkout';
import { paymentIdFromStripeEvent, stripeEventIsAuthentic } from '../../src/entitlements/billing-stripe';

assert.equal(PAID_PERIOD_DAYS, 30);
assert.equal(
  paidPeriodEnd(new Date('2026-12-04T00:00:00Z'), 30).toISOString(),
  '2027-01-03T00:00:00.000Z',
);

assert.equal(checkoutModeFor({ stripeSecret: 'sk', webhookSecret: 'whsec', environment: 'production' }), 'stripe');
assert.equal(checkoutModeFor({ environment: 'production' }), 'request');
assert.equal(checkoutModeFor({ environment: 'development' }), 'dev');
assert.equal(checkoutModeFor({ stripeSecret: 'sk', environment: 'development' }), 'dev', 'webhook secret required for Stripe');

assert.equal(canPayItem({ canRequest: true, priceCents: 499900, mode: 'dev' }), true);
assert.equal(canPayItem({ canRequest: true, priceCents: 499900, mode: 'stripe' }), true);
assert.equal(canPayItem({ canRequest: true, priceCents: 499900, mode: 'request' }), false);
assert.equal(canPayItem({ canRequest: false, priceCents: 499900, mode: 'dev' }), false);
assert.equal(canPayItem({ canRequest: true, priceCents: 0, mode: 'dev' }), false);

assert.equal(shouldSkipSettle('paid'), true);
assert.equal(shouldSkipSettle('pending'), false);

assert.match(formatMoney(499900, 'INR'), /4,999|4999/);

const secret = 'whsec_test';
const payload = JSON.stringify({
  type: 'checkout.session.completed',
  data: { object: { metadata: { paymentId: 'pay-1' }, client_reference_id: 'pay-1' } },
});
const timestamp = 1_701_667_200;
const signature = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
const header = `t=${timestamp},v1=${signature}`;
assert.equal(stripeEventIsAuthentic(payload, header, secret, timestamp * 1000), true);
assert.equal(stripeEventIsAuthentic(payload, header, 'wrong', timestamp * 1000), false);
assert.equal(stripeEventIsAuthentic(payload, header, secret, (timestamp + 400) * 1000), false, 'rejects stale signatures');
assert.equal(paymentIdFromStripeEvent(JSON.parse(payload)), 'pay-1');
assert.equal(paymentIdFromStripeEvent({ type: 'invoice.paid' }), null);

console.log('billing checkout tests passed');
