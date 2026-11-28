import crypto from 'node:crypto';
import type { AutopayStatus } from './types';

/**
 * Razorpay client: Subscriptions for autopay, Orders for one-off "Pay now", webhook and checkout signatures.
 * Written against Razorpay's published API (https://razorpay.com/docs/api). Test and live mode are decided by the key
 * itself (rzp_test_… or rzp_live_…), so there is no separate switch.
 *
 * Env: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET (the secret you type when adding the webhook),
 *      optional RAZORPAY_API_BASE (for tests).
 */
const base = () => process.env.RAZORPAY_API_BASE || 'https://api.razorpay.com/v1';
export const razorpayReady = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
export const razorpayMode = (): 'test' | 'live' => ((process.env.RAZORPAY_KEY_ID ?? '').startsWith('rzp_live_') ? 'live' : 'test');
export const razorpayKeyId = () => process.env.RAZORPAY_KEY_ID ?? '';
export const webhookSecretSet = () => Boolean(process.env.RAZORPAY_WEBHOOK_SECRET);

export class GatewayError extends Error {
  constructor(message: string, public status = 0, public code = '') {
    super(message);
  }
}

async function rz<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  if (!razorpayReady()) throw new GatewayError('Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.');
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch(`${base()}${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  }).catch((err: Error) => {
    throw new GatewayError(`Couldn’t reach Razorpay (${err.message}).`);
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) throw new GatewayError(json.error?.description || `Razorpay returned ${res.status}.`, res.status, json.error?.code || '');
  return json as T;
}

const minor = (n: number) => Math.round(n * 100); // Razorpay amounts are in the smallest unit (paise, cents, pence)
const major = (n: unknown) => Math.round(Number(n ?? 0)) / 100;

/* ---------------- plans ---------------- */

export async function createPlan(p: { name: string; currency: string; amount: number }) {
  const r = await rz<{ id: string }>('POST', '/plans', {
    period: 'monthly',
    interval: 1,
    item: { name: p.name.slice(0, 100), amount: minor(p.amount), currency: p.currency },
    notes: { created_by: 'portal' },
  });
  return r.id;
}

export async function fetchPlan(id: string) {
  const r = await rz<any>('GET', `/plans/${encodeURIComponent(id)}`);
  return { currency: String(r.item?.currency ?? ''), amount: Number(r.item?.amount ?? 0), period: String(r.period ?? ''), interval: Number(r.interval ?? 0) };
}

/* ---------------- autopay (subscriptions) ---------------- */

export async function createSubscription(p: { planId: string; startAt: Date; totalCount?: number; notes?: Record<string, string> }) {
  const r = await rz<{ id: string; status: string; short_url?: string }>('POST', '/subscriptions', {
    plan_id: p.planId,
    total_count: p.totalCount ?? 120, // ten years of months; it simply keeps going until cancelled
    quantity: 1,
    customer_notify: 1,
    start_at: Math.floor(p.startAt.getTime() / 1000),
    notes: p.notes ?? {},
  });
  return { id: r.id, status: r.status, shortUrl: r.short_url ?? '' };
}

export async function fetchSubscription(id: string) {
  const r = await rz<any>('GET', `/subscriptions/${encodeURIComponent(id)}`);
  return { status: String(r.status ?? ''), chargeAt: r.charge_at ? new Date(Number(r.charge_at) * 1000) : null, paidCount: Number(r.paid_count ?? 0) };
}

export async function cancelSubscription(id: string) {
  return rz<any>('POST', `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: 0 });
}

/**
 * Razorpay's states, folded into the few we show. `pending` means a charge failed and Razorpay is retrying by itself,
 * so autopay is still alive (the failure is announced separately); `halted` means the retries ran out.
 */
export function mapStatus(s: string): AutopayStatus {
  switch (s.toLowerCase()) {
    case 'authenticated':
    case 'active':
    case 'resumed':
    case 'pending':
      return 'active';
    case 'created':
      return 'pending';
    case 'halted':
      return 'failed';
    case 'paused':
      return 'paused';
    case 'cancelled':
    case 'completed':
    case 'expired':
      return 'cancelled';
    default:
      return 'pending';
  }
}

/* ---------------- one-off "Pay now" (orders) ---------------- */

export async function createOrder(p: { amount: number; currency: string; receipt: string; notes?: Record<string, string> }) {
  const r = await rz<{ id: string }>('POST', '/orders', { amount: minor(p.amount), currency: p.currency, receipt: p.receipt.slice(0, 40), notes: p.notes ?? {} });
  return r.id;
}

export async function fetchOrder(orderId: string) {
  const o = await rz<any>('GET', `/orders/${encodeURIComponent(orderId)}`);
  const paid = String(o.status) === 'paid';
  let paymentId = '';
  if (paid) {
    try {
      const pays = await rz<{ items: any[] }>('GET', `/orders/${encodeURIComponent(orderId)}/payments`);
      paymentId = String(pays.items?.find((x) => String(x.status) === 'captured')?.id ?? '');
    } catch {
      /* the order being paid is what matters */
    }
  }
  return { paid, status: String(o.status ?? ''), amount: major(o.amount_paid), paymentId };
}

/* ---------------- signatures ---------------- */

const hmacHex = (secret: string, data: string) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Razorpay signs the raw webhook body with the webhook secret you chose, hex in x-razorpay-signature. Fails closed without a secret. */
export function verifyWebhook(rawBody: string, signature: string | null) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  return same(hmacHex(secret, rawBody), signature);
}

/* ---------------- webhook events ---------------- */

export type GatewayEvent =
  | { kind: 'mandate_status'; subscriptionId: string; status: string; method: string; methodNote: string; nextChargeAt: Date | null; dedupe: string; type: string }
  | { kind: 'charge_success'; subscriptionId: string; paymentId: string; amount: number; currency: string; method: string; methodNote: string; nextChargeAt: Date | null; dedupe: string; type: string }
  | { kind: 'charge_failed'; subscriptionId: string; paymentId: string; amount: number; reason: string; dedupe: string; type: string }
  | { kind: 'order_paid'; orderId: string; paymentId: string; amount: number; dedupe: string; type: string }
  | { kind: 'ignored'; dedupe: string; type: string };

function describeMethod(pay: any) {
  const m = String(pay?.method ?? '');
  if (m === 'card') return { method: 'card', note: `${String(pay.card?.network ?? 'Card').toUpperCase()}${pay.card?.last4 ? ` •••• ${pay.card.last4}` : ''}` };
  if (m === 'upi') return { method: 'upi', note: 'UPI' };
  if (m === 'emandate' || m === 'enach') return { method: 'enach', note: 'eMandate' };
  return { method: m, note: '' };
}

/** Turns Razorpay's payload into one of a few events we act on. `eventId` is the x-razorpay-event-id header, unique per event. */
export function parseWebhook(body: any, eventId: string): GatewayEvent {
  const type = String(body?.event ?? '');
  const sub = body?.payload?.subscription?.entity;
  const pay = body?.payload?.payment?.entity;
  const ord = body?.payload?.order?.entity;
  const dedupe = `rzp:${eventId}`;
  const subscriptionId = String(sub?.id ?? '');
  const next = sub?.charge_at ? new Date(Number(sub.charge_at) * 1000) : null;
  const m = describeMethod(pay);

  switch (type) {
    case 'subscription.charged':
      return { kind: 'charge_success', subscriptionId, paymentId: String(pay?.id ?? ''), amount: major(pay?.amount), currency: String(pay?.currency ?? ''), method: m.method, methodNote: m.note, nextChargeAt: next, dedupe, type };
    case 'subscription.pending':
      return { kind: 'charge_failed', subscriptionId, paymentId: String(pay?.id ?? ''), amount: major(pay?.amount), reason: String(pay?.error_description || pay?.error_reason || 'The bank declined the payment'), dedupe, type };
    case 'subscription.authenticated':
    case 'subscription.activated':
    case 'subscription.resumed':
    case 'subscription.paused':
    case 'subscription.halted':
    case 'subscription.cancelled':
    case 'subscription.completed':
      return { kind: 'mandate_status', subscriptionId, status: type.replace('subscription.', '') === 'resumed' ? 'active' : String(sub?.status || type.replace('subscription.', '')), method: m.method, methodNote: m.note, nextChargeAt: next, dedupe, type };
    case 'order.paid':
      return { kind: 'order_paid', orderId: String(ord?.id ?? pay?.order_id ?? ''), paymentId: String(pay?.id ?? ''), amount: major(ord?.amount_paid ?? pay?.amount), dedupe, type };
    default:
      return { kind: 'ignored', dedupe, type };
  }
}
