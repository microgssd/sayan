'use server';

import { isValidObjectId } from 'mongoose';
import { revalidatePath } from 'next/cache';
import { requireClient } from '../auth';
import type { CheckoutSession } from '../checkout-types';
import { connectDB } from '../db';
import { ClientEvent } from '../models/ClientEvent';
import { Subscription } from '../models/Subscription';
import { razorpayReady } from '../razorpay';
import { createOverdueOrder, startAutopay, UserFacingError } from '../waas';

export type CheckoutResult = { ok: true; session: CheckoutSession } | { ok: false; error: string; code?: string };

const fail = (err: unknown): CheckoutResult => {
  if (err instanceof UserFacingError) return { ok: false, error: err.message, code: err.code };
  console.error('[checkout]', (err as Error).message);
  return { ok: false, error: 'We couldn’t start the payment.', code: 'failed' };
};
const off: CheckoutResult = { ok: false, error: 'Online payments aren’t switched on yet.', code: 'off' };

/** A client sets up (or changes) autopay for their own plan. */
export async function startAutopayAction(subId: string): Promise<CheckoutResult> {
  const session = await requireClient();
  if (!isValidObjectId(subId)) return fail(new UserFacingError('Subscription not found.'));
  if (!razorpayReady()) return off;
  try {
    return { ok: true, session: await startAutopay(subId, session.sub) };
  } catch (err) {
    return fail(err);
  }
}

/** A signed-in client pays everything that's due. */
export async function payNowAction(subId: string): Promise<CheckoutResult> {
  const session = await requireClient();
  if (!isValidObjectId(subId)) return fail(new UserFacingError('Subscription not found.'));
  if (!razorpayReady()) return off;
  try {
    return { ok: true, session: (await createOverdueOrder(subId, { clientId: session.sub }, 'portal')).session };
  } catch (err) {
    return fail(err);
  }
}

/** The public pay-to-restore page: no login, just the private link from the suspended-site page or an email. */
export async function payByKeyAction(payKey: string): Promise<CheckoutResult> {
  if (!/^[\w-]{20,40}$/.test(payKey)) return fail(new UserFacingError('This payment link isn’t valid.'));
  if (!razorpayReady()) return off;
  try {
    await connectDB();
    const sub: any = await Subscription.findOne({ payKey, status: 'active' }).select('_id').lean();
    if (!sub) return fail(new UserFacingError('This payment link isn’t valid.'));
    return { ok: true, session: (await createOverdueOrder(sub._id, { payKey }, 'pay')).session };
  } catch (err) {
    return fail(err);
  }
}

/** The client has seen their updates. */
export async function markEventsRead(): Promise<void> {
  const session = await requireClient();
  await connectDB();
  await ClientEvent.updateMany({ client: session.sub, readAt: null }, { readAt: new Date() });
  revalidatePath('/portal');
}
