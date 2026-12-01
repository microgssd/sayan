'use server';

import { isValidObjectId } from 'mongoose';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '../auth';
import { connectDB, withTransaction } from '../db';
import { CURRENCIES, round2 } from '../currency';
import { getRates } from '../rates';
import { createInvoiceForPayment, refreshInvoiceForPayment, voidInvoiceForPayment } from '../invoices';
import { afterAdminPayment, afterPaymentRemoved } from '../waas';
import { Invoice } from '../models/Invoice';
import { Payment } from '../models/Payment';
import { Project } from '../models/Project';
import { Subscription } from '../models/Subscription';
import { PAYMENT_METHODS, type ActionResult } from '../types';

const schema = z.object({
  projectId: z.string().default(''),
  subscriptionId: z.string().default(''),
  period: z.string().regex(/^\d{4}-\d{2}$/).or(z.literal('')).default(''),
  amount: z.coerce.number({ invalid_type_error: 'Amount must be a number.' }).positive('Amount must be more than zero.'),
  currency: z.enum(CURRENCIES),
  fxRate: z
    .string()
    .default('')
    .transform((v) => (v.trim() ? Number(v) : null))
    .refine((v) => v === null || (Number.isFinite(v) && v > 0), 'Exchange rate must be a positive number.'),
  paidAt: z.coerce.date({ invalid_type_error: 'Pick the payment date.' }),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(120).default(''),
  note: z.string().trim().max(1000).default(''),
  // Location fields (optional, for admin manual entry)
  geoCity: z.string().default(''),
  geoRegion: z.string().default(''),
  geoCountry: z.string().default(''),
  geoTimezone: z.string().default(''),
  sourceReferrer: z.string().default(''),
  sourceUtmSource: z.string().default(''),
  sourceUtmMedium: z.string().default(''),
  sourceUtmCampaign: z.string().default(''),
  sourceUtmContent: z.string().default(''),
  sourceUtmTerm: z.string().default(''),
  sourceChannel: z.string().default('admin'),
  paymentMethod: z.string().default(''),
  paymentMethodNote: z.string().default(''),
  paymentCardCountry: z.string().default(''),
  paymentCardBrand: z.string().default(''),
  paymentUpiBank: z.string().default(''),
});

const fail = (error: string): ActionResult => ({ ok: false, error });

/** Works out the payment's target (a project, or a subscription month) and the snapshot exchange rate. */
async function build(fd: FormData) {
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message } as const;
  const { projectId, subscriptionId, period, fxRate, ...d } = parsed.data;

  let target: { currency: string; client: unknown; refs: Record<string, unknown> };
  if (subscriptionId) {
    if (!isValidObjectId(subscriptionId) || !period) return { error: 'Choose the subscription month.' } as const;
    const sub = await Subscription.findById(subscriptionId).lean();
    if (!sub) return { error: 'Subscription not found.' } as const;
    target = { currency: sub.currency, client: sub.client, refs: { subscription: sub._id, period, project: null } };
  } else {
    if (!isValidObjectId(projectId)) return { error: 'Choose a project.' } as const;
    const project = await Project.findById(projectId).lean();
    if (!project) return { error: 'Project not found.' } as const;
    target = { currency: project.currency, client: project.client ?? null, refs: { project: project._id, subscription: null, period: null } };
  }

  let rate = 1;
  if (d.currency !== target.currency) {
    if (fxRate) rate = fxRate;
    else {
      const { rates } = await getRates();
      rate = rates[target.currency as keyof typeof rates] / rates[d.currency];
    }
  }

  // Build location objects
  const geo = {
    city: d.geoCity ?? '',
    region: d.geoRegion ?? '',
    country: d.geoCountry ?? '',
    timezone: d.geoTimezone ?? '',
  };

  const source = {
    referrer: d.sourceReferrer ?? '',
    utm_source: d.sourceUtmSource ?? '',
    utm_medium: d.sourceUtmMedium ?? '',
    utm_campaign: d.sourceUtmCampaign ?? '',
    utm_content: d.sourceUtmContent ?? '',
    utm_term: d.sourceUtmTerm ?? '',
    channel: d.sourceChannel ?? 'admin',
  };

  const paymentLocation = {
    method: d.paymentMethod ?? '',
    methodNote: d.paymentMethodNote ?? '',
    cardCountry: d.paymentCardCountry ?? '',
    cardBrand: d.paymentCardBrand ?? '',
    upiBank: d.paymentUpiBank ?? '',
    raw: {},
  };

  return { data: { ...d, ...target.refs, client: target.client, fxRate: rate, amountInProjectCurrency: round2(d.amount * rate), geo, source, paymentLocation } } as const;
}

const refresh = () => {
  revalidatePath('/admin', 'layout');
  revalidatePath('/portal');
};

export async function createPayment(fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const r = await build(fd);
  if ('error' in r) return fail(r.error!);

  type TransactionResult =
    | { kind: 'duplicate' }
    | { kind: 'created'; payment: any; invoice: any };

  try {
    const result = await withTransaction<TransactionResult>(async (session) => {
      const reference = r.data.reference || `manual:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      const existing = await Payment.findOne({ reference }).session(session).lean();
      if (existing) return { kind: 'duplicate' };

      const [payment] = await Payment.create([{ ...r.data, reference }], { session });
      if (!payment) throw new Error('Payment record could not be created.');

      const invoice = await createInvoiceForPayment(payment._id, session);
      if (invoice) {
        await Invoice.updateOne(
          { _id: invoice._id },
          { status: 'sent', sentAt: new Date(), sentTo: 'Recorded manually by administrator' },
        ).session(session);
      }
      return { kind: 'created', payment, invoice };
    });

    if (result.kind === 'duplicate') return fail('A payment with this reference already exists.');
    await afterAdminPayment(result.payment._id).catch((e) => console.error('[waas]', e.message));
    refresh();
    return {
      ok: true,
      message: result.invoice ? `Payment recorded. Invoice ${result.invoice.number} is available in the client portal.` : 'Payment recorded.',
    };
  } catch (err) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? (err as { code?: unknown }).code : undefined;
    if (code === 11000) return fail('A payment with this reference already exists.');
    console.error('[createPayment]', err);
    return fail('Failed to record payment.');
  }
}

export async function updatePayment(id: string, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  if (!isValidObjectId(id)) return fail('Payment not found.');
  await connectDB();
  const r = await build(fd);
  if ('error' in r) return fail(r.error!);
  const res = await Payment.updateOne({ _id: id }, r.data);
  if (!res.matchedCount) return fail('Payment not found.');
  await refreshInvoiceForPayment(id);
  refresh();
  return { ok: true, message: 'Payment updated.' };
}

export async function deletePayment(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isValidObjectId(id)) return fail('Payment not found.');
  await connectDB();
  await voidInvoiceForPayment(id);
  const gone: any = await Payment.findById(id).select('subscription').lean();
  await Payment.deleteOne({ _id: id });
  await afterPaymentRemoved(gone?.subscription).catch((e) => console.error('[waas]', e.message));
  refresh();
  return { ok: true, message: 'Payment deleted. Its invoice was marked void.' };
}
