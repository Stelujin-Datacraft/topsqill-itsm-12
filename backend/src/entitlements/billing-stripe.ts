import { createHmac, timingSafeEqual } from 'crypto';

export function parseStripeSignature(header: string): { t: string; v1: string[] } {
  const v1: string[] = [];
  let t = '';
  for (const part of String(header || '').split(',')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === 't') t = value;
    if (key === 'v1') v1.push(value);
  }
  return { t, v1 };
}

export function stripeEventIsAuthentic(
  rawBody: string,
  header: string,
  secret: string,
  nowMs: number = Date.now(),
  toleranceSec = 300,
): boolean {
  if (!rawBody || !header || !secret) return false;
  const { t, v1 } = parseStripeSignature(header);
  const timestamp = Number(t);
  if (!t || !Number.isFinite(timestamp) || v1.length === 0) return false;
  if (Math.abs(nowMs / 1000 - timestamp) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const expectedBuf = Buffer.from(expected);
  return v1.some((sig) => {
    const got = Buffer.from(sig);
    return got.length === expectedBuf.length && timingSafeEqual(got, expectedBuf);
  });
}

export async function createStripeCheckoutSession(input: {
  secretKey: string;
  successUrl: string;
  cancelUrl: string;
  paymentId: string;
  organizationId: string;
  name: string;
  amountCents: number;
  currency: string;
  customerEmail?: string;
}): Promise<{ id: string; url: string }> {
  const body = new URLSearchParams();
  body.set('mode', 'payment');
  body.set('success_url', input.successUrl);
  body.set('cancel_url', input.cancelUrl);
  body.set('client_reference_id', input.paymentId);
  body.set('metadata[paymentId]', input.paymentId);
  body.set('metadata[organizationId]', input.organizationId);
  body.set('line_items[0][quantity]', '1');
  body.set('line_items[0][price_data][currency]', input.currency.toLowerCase());
  body.set('line_items[0][price_data][unit_amount]', String(input.amountCents));
  body.set('line_items[0][price_data][product_data][name]', input.name);
  if (input.customerEmail) body.set('customer_email', input.customerEmail);

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const json = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !json.id || !json.url) {
    throw new Error(json.error?.message || 'Could not start Stripe Checkout');
  }
  return { id: json.id, url: json.url };
}

export function paymentIdFromStripeEvent(event: {
  type?: string;
  data?: { object?: { metadata?: Record<string, string>; client_reference_id?: string } };
}): string | null {
  if (event.type !== 'checkout.session.completed') return null;
  const session = event.data?.object;
  const fromMeta = String(session?.metadata?.paymentId || '').trim();
  if (fromMeta) return fromMeta;
  const fromRef = String(session?.client_reference_id || '').trim();
  return fromRef || null;
}
