import crypto from 'node:crypto';
import { connectDB } from './db';
import { Payment } from './models/Payment';
import { Subscription } from './models/Subscription';
import { Project } from './models/Project';
import { logEvent } from './events';
import { monthKey, priceFor } from './periods';
import { deriveSiteState } from './site-state';
import { buildPeriods } from './subscriptions';

const DAY = 86_400_000;
export const newKey = () => crypto.randomBytes(18).toString('base64url');
const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
const brandName = () => process.env.CONTACT_FROM_NAME || 'Sayan Dhar';

export class UserFacingError extends Error {
  constructor(message: string, public code = '') {
    super(message);
  }
}

/* ---------------- state ---------------- */

export async function siteStateFor(subId: unknown, now = new Date()) {
  await connectDB();
  const sub: any = await Subscription.findById(subId).lean();
  if (!sub) return null;
  const payments = await Payment.find({ subscription: sub._id }).lean();
  const periods = buildPeriods(sub, payments, now);
  const state = deriveSiteState({
    periods,
    graceDays: sub.graceDays ?? 0,
    graceUntil: sub.graceUntil ?? null,
    override: sub.siteOverride ?? 'none',
    now,
  });
  if (!sub.waas || sub.status !== 'active') state.status = 'active';
  return { sub, periods, state };
}

async function siteName(sub: any) {
  if (sub.project) {
    const p: any = await Project.findById(sub.project).select('name').lean();
    if (p?.name) return p.name as string;
  }
  return sub.name as string;
}

/**
 * Brings the stored site status in line with what's unpaid, and tells the client (and you) when it changes.
 * Safe to call any time: after a payment, an admin action, the daily job or a guard check.
 */
export async function syncSite(subId: unknown, now = new Date()) {
  await connectDB();
  const loaded = await siteStateFor(subId, now);
  if (!loaded) return null;
  const { sub, state } = loaded;
  const prev = sub.siteStatus ?? 'active';
  if (state.status === prev) return state;
  // only one caller wins the change, so notices are never sent twice
  const res = await Subscription.updateOne({ _id: sub._id, siteStatus: prev }, { siteStatus: state.status, siteStatusAt: now });
  if (res.modifiedCount !== 1) return state;
  const name = await siteName(sub);
  const base = {
    client: sub.client,
    subscription: sub._id,
    project: sub.project ?? null,
    data: { name, amount: state.amountDue, currency: sub.currency, dueDate: state.dueAt ? state.dueAt.toISOString() : null },
  };
  if (state.status === 'suspended') await logEvent({ ...base, type: 'site_suspended' });
  else if (prev === 'suspended') await logEvent({ ...base, type: 'site_restored', cta: { kind: 'portal', url: `${siteUrl()}/portal` } });
  return state;
}

/* ---------------- recording money ---------------- */

/** Which month a payment belongs to: the oldest one still owing (or due within a week), else this month. */
function pickPeriod(periods: { period: string; dueDate: string; remaining: number }[], now: Date) {
  const open = periods
    .filter((p) => p.remaining > 0.009 && new Date(p.dueDate).getTime() <= now.getTime() + 7 * DAY)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  return open?.period ?? monthKey(now);
}

/** Records a manual payment: payment row, invoice (marked sent so the client can download it), update, site check. */
export async function recordManualPayment(p: {
  subId: unknown;
  period?: string;
  amount: number;
  paymentId: string; // manual reference
  note: string;
  paidAt?: Date;
}) {
  await connectDB();
  const reference = `manual:${p.paymentId}`;
  if (await Payment.exists({ reference })) return null; // duplicate reference
  const loaded = await siteStateFor(p.subId);
  if (!loaded) throw new Error('Subscription not found');
  const { sub, periods } = loaded;
  const period = p.period ?? pickPeriod(periods, new Date());
  const amount = Math.round(p.amount * 100) / 100;
  if (!(amount > 0)) throw new Error('Payment amount missing');

  const pay = await Payment.create({
    subscription: sub._id,
    period,
    client: sub.client,
    amount,
    currency: sub.currency,
    fxRate: 1,
    amountInProjectCurrency: amount,
    paidAt: p.paidAt ?? new Date(),
    method: 'manual',
    reference,
    note: p.note,
  });

  // Create invoice
  const { createInvoiceForPayment } = await import('./invoices');
  const inv = await createInvoiceForPayment(pay._id);
  if (inv) await inv.updateOne({ status: 'sent', sentAt: new Date(), sentTo: 'Manual receipt' });

  await Subscription.updateOne({ _id: sub._id }, { 'autopay.lastFailure': '', 'autopay.retryCount': 0 });
  await logEvent({
    client: sub.client,
    subscription: sub._id,
    project: sub.project ?? null,
    type: 'payment_received',
    data: { amount, currency: sub.currency, period, name: await siteName(sub) },
  });
  await syncSite(sub._id);
  return pay;
}

/* ---------------- manual admin actions ---------------- */

/** Admin manually suspends/unsuspends a site */
export async function suspendSite(subId: string, suspend: boolean) {
  await connectDB();
  await Subscription.updateOne({ _id: subId }, { siteOverride: suspend ? 'suspend' : 'none' });
  return syncSite(subId);
}

/** Admin extends grace period (emergency override) */
export async function setGracePeriod(subId: string, days: number, until?: Date) {
  await connectDB();
  await Subscription.updateOne({ _id: subId }, { graceDays: days, graceUntil: until ?? null });
  return syncSite(subId);
}

/* ---------------- daily job ---------------- */

async function once(subId: unknown, key: string) {
  const r = await Subscription.updateOne({ _id: subId, reminders: { $ne: key } }, { $push: { reminders: key } });
  return r.modifiedCount === 1;
}

/**
 * Runs once a day (Vercel Cron). Checks every website-as-a-service plan: sends reminders and makes sure the site
 * status is right.
 */
export async function runDailyJob(now = new Date()) {
  await connectDB();
  const subs: any[] = await Subscription.find({ waas: true, status: 'active' }).lean();
  const out = { checked: subs.length, suspended: 0, reminders: 0, errors: [] as string[] };
  for (const s of subs) {
    try {
      const st = await syncSite(s._id, now);
      const loaded = await siteStateFor(s._id, now);
      if (!st || !loaded) continue;
      const { sub, periods, state } = loaded;
      if (state.status === 'suspended') out.suspended++;
      const name = await siteName(sub);

      // 1. Pre-due alert: 7 days before due date
      if (!state.isOverdue && state.daysUntilDue === 7) {
        const period = periods.find((p) => p.remaining > 0.009 && new Date(p.dueDate).getTime() - now.getTime() <= 8 * DAY);
        if (period && (await once(sub._id, `${period.period}:due7`))) {
          await logEvent({
            client: sub.client,
            subscription: sub._id,
            project: sub.project ?? null,
            type: 'payment_due',
            data: { name, amount: period.remaining, currency: sub.currency, date: period.dueDate },
          });
          out.reminders++;
        }
      }

      // 2. Due today alert
      if (state.isOverdue && state.daysUntilDue === 0) {
        const period = state.overduePeriods[0];
        if (period && (await once(sub._id, `${period}:overdue0`))) {
          await logEvent({
            client: sub.client,
            subscription: sub._id,
            project: sub.project ?? null,
            type: 'payment_due',
            data: { name, amount: state.amountDue, currency: sub.currency, date: state.dueAt ? state.dueAt.toISOString() : null },
          });
          out.reminders++;
        }
      }

      // 3. 3 days overdue reminder
      if (state.isOverdue && state.lateDays === 3) {
        const period = state.overduePeriods[0];
        if (period && (await once(sub._id, `${period}:overdue3`))) {
          await logEvent({
            client: sub.client,
            subscription: sub._id,
            project: sub.project ?? null,
            type: 'payment_reminder',
            data: { name, amount: state.amountDue, currency: sub.currency },
          });
          out.reminders++;
        }
      }
    } catch (err) {
      out.errors.push(`${String(s._id)}: ${(err as Error).message}`);
    }
  }
  return out;
}

/** A payment you recorded by hand (bank transfer, cash…): tell the client, and let it restore a suspended site. */
export async function afterAdminPayment(paymentId: unknown) {
  await connectDB();
  const pay: any = await Payment.findById(paymentId).lean();
  if (!pay?.client) return;
  let name = '';
  if (pay.subscription) {
    const sub: any = await Subscription.findById(pay.subscription).lean();
    name = sub ? await siteName(sub) : '';
  } else if (pay.project) {
    const p: any = await Project.findById(pay.project).select('name').lean();
    name = p?.name ?? '';
  }
  await logEvent({
    client: pay.client,
    subscription: pay.subscription ?? null,
    project: pay.project ?? null,
    type: 'payment_received',
    data: { amount: pay.amount, currency: pay.currency, period: pay.period ?? null, name },
  });
  if (pay.subscription) await syncSite(pay.subscription);
}

/** A payment was removed or changed: the site may need to go back to suspension. */
export async function afterPaymentRemoved(subId: unknown) {
  if (subId) await syncSite(subId);
}