import { canUse, type AccessLevel } from '@/lib/entitlements/modules';

export const TRIAL_DAYS = 14;
export const PAID_PERIOD_DAYS = 30;

export type BillingKind = 'module' | 'solution' | 'plan';
export type BillingAction = 'trial' | 'subscribe';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export type OfferState = 'included' | 'trial' | 'read_only' | 'none' | 'pending';

export interface Offer {
  canTrial: boolean;
  canRequest: boolean;
  state: OfferState;
}

/** What the organisation admin may do for one module or catalog solution. Plans never self-serve a trial. */
export function offerFor(input: {
  kind: BillingKind;
  level: AccessLevel;
  source: string | null;
  pending: boolean;
  hadTrial: boolean;
}): Offer {
  if (input.pending) return { canTrial: false, canRequest: false, state: 'pending' };
  if (input.kind === 'plan') {
    return { canTrial: false, canRequest: true, state: canUse(input.level) ? 'included' : 'none' };
  }
  if (input.level === 'full' || input.level === 'grace') {
    if (input.source === 'trial') return { canTrial: false, canRequest: true, state: 'trial' };
    return { canTrial: false, canRequest: false, state: 'included' };
  }
  if (input.level === 'read_only') {
    return { canTrial: !input.hadTrial, canRequest: true, state: 'read_only' };
  }
  return { canTrial: !input.hadTrial, canRequest: true, state: 'none' };
}

export function trialEndsAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + TRIAL_DAYS * 86_400_000);
}

export function hadTrialFromRows(
  rows: Array<{ source?: string | null; action?: string | null; status?: string | null }>,
): boolean {
  return rows.some((row) => row.source === 'trial' || (row.action === 'trial' && row.status === 'approved'));
}

export const OFFER_LABEL: Record<OfferState, string> = {
  included: 'Included',
  trial: 'Trial',
  read_only: 'Ended',
  none: 'Not included',
  pending: 'Requested',
};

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
