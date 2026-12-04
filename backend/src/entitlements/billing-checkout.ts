export const PAID_PERIOD_DAYS = 30;

export type CheckoutMode = 'stripe' | 'dev' | 'request';

export function checkoutModeFor(input: {
  stripeSecret?: string | null;
  webhookSecret?: string | null;
  environment?: string | null;
}): CheckoutMode {
  const stripe = String(input.stripeSecret || '').trim();
  const webhook = String(input.webhookSecret || '').trim();
  if (stripe && webhook) return 'stripe';
  const env = String(input.environment || '').trim().toLowerCase();
  if (env === 'production') return 'request';
  return 'dev';
}

export function paidPeriodEnd(from: Date = new Date(), days: number = PAID_PERIOD_DAYS): Date {
  return new Date(from.getTime() + days * 86_400_000);
}

export function formatMoney(cents: number, currency = 'INR'): string {
  const amount = Number.isFinite(cents) ? cents / 100 : 0;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency.toUpperCase(),
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency.toUpperCase()} ${Math.round(amount)}`;
  }
}

export function canPayItem(input: { canRequest: boolean; priceCents: number; mode: CheckoutMode }): boolean {
  return input.canRequest && input.priceCents > 0 && input.mode !== 'request';
}

export function shouldSkipSettle(status: string | null | undefined): boolean {
  return status === 'paid';
}
