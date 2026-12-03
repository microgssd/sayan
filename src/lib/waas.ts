import crypto from 'node:crypto';
import { connectDB } from './db';
import { Payment } from './models/Payment';
import { Subscription } from './models/Subscription';
import { Project } from './models/Project';
import { logEvent } from './events';
import { monthKey } from './periods';
import { deriveSiteState } from './site-state';
import { buildPeriods } from './subscriptions';

const DAY = 86_400_000;
export const newKey = () => crypto.randomBytes(18).toString('base64url');
const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');


/* ---------------- state ---------------- */

export async function siteStateFor(subId: unknown, now = new Date()) {
  await connectDB();
  const sub: any = await Subscription.findById(subId).lean();
  if (!sub) return null;
  const payments = await Payment.find({ subscription: sub._id }).lean();
  const periods = buildPeriods(sub, payments, now);
  const state = deriveSiteState({
    periods,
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
 * Brings the stored site status in line with the administrator's manual override.
 * Safe to call after an admin action, daily check or guard request. Payment status is independent.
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

/* ---------------- manual admin actions ---------------- */

/** Admin manually suspends/unsuspends a site */
export async function suspendSite(subId: string, suspend: boolean) {
  await connectDB();
  await Subscription.updateOne({ _id: subId }, { siteOverride: suspend ? 'suspend' : 'none' });
  return syncSite(subId);
}

/* ---------------- daily job ---------------- */

async function once(subId: unknown, key: string) {
  const r = await Subscription.updateOne({ _id: subId, reminders: { $ne: key } }, { $push: { reminders: key } });
  return r.modifiedCount === 1;
}

/**
 * Runs once a day (Vercel Cron) to send subscription due/overdue reminders and synchronize manual website status.
 * It never suspends a website because a balance is overdue.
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

/** A manually recorded payment: update the client's ledger and subscription status feed. */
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

/** A payment record was removed or changed; synchronize the manual website override. */
export async function afterPaymentRemoved(subId: unknown) {
  if (subId) await syncSite(subId);
}