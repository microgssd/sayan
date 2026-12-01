import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';
import { CURRENCIES } from '../currency';
import { PAYMENT_METHODS } from '../types';

/**
 * A payment is for either a project or one month of a subscription.
 * It's stored in the currency it was received in, plus the exchange rate into the item's own currency
 * AT THE TIME it was recorded (amountInProjectCurrency holds that converted amount for either kind),
 * so "paid / pending" never drifts when FX rates move later.
 */
const PaymentSchema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: 'Project', default: null, index: true },
    subscription: { type: Schema.Types.ObjectId, ref: 'Subscription', default: null, index: true },
    period: { type: String, default: null }, // 'YYYY-MM' for subscription payments
    client: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    currency: { type: String, enum: [...CURRENCIES], required: true },
    fxRate: { type: Number, required: true, default: 1 },
    amountInProjectCurrency: { type: Number, required: true },
    paidAt: { type: Date, required: true, index: true },
    method: { type: String, enum: [...PAYMENT_METHODS], default: 'bank' },
    reference: { type: String, default: '' },
    note: { type: String, default: '' },
    invoice: { type: Schema.Types.ObjectId, ref: 'Invoice', default: null },
    invoiceNumber: { type: String, default: '', index: true },

    // ---- Location tracking ----
    // Geo from IP headers (Vercel/Netlify/Cloudflare)
    geo: {
      city: { type: String, default: '' },
      region: { type: String, default: '' },
      country: { type: String, default: '' },
      timezone: { type: String, default: '' },
    },
    // Where the payer came from (referrer, UTM params, email, portal, direct)
    source: {
      referrer: { type: String, default: '' },
      utm_source: { type: String, default: '' },
      utm_medium: { type: String, default: '' },
      utm_campaign: { type: String, default: '' },
      utm_content: { type: String, default: '' },
      utm_term: { type: String, default: '' },
      // Derived: 'email' | 'portal' | 'pay-link' | 'direct' | 'admin' | 'webhook'
      channel: { type: String, default: 'direct' },
    },
    // Payment method location (card issuing country, UPI bank, etc.)
    paymentLocation: {
      method: { type: String, default: '' },
      methodNote: { type: String, default: '' },
      cardCountry: { type: String, default: '' },
      cardBrand: { type: String, default: '' },
      upiBank: { type: String, default: '' },
      raw: { type: Schema.Types.Mixed, default: {} }, // full Razorpay payment entity for audit
    },
  },
  { timestamps: true },
);
PaymentSchema.index({ subscription: 1, period: 1 });
// Unique partial index on non-empty references to prevent duplicate payments
// Empty strings are allowed multiple times (legacy records)
PaymentSchema.index(
  { reference: 1 },
  { unique: true, partialFilterExpression: { reference: { $exists: true, $gt: '' } } }
);

export type PaymentDoc = InferSchemaType<typeof PaymentSchema>;
export const Payment: Model<PaymentDoc> =
  (models.Payment as Model<PaymentDoc>) || model<PaymentDoc>('Payment', PaymentSchema);
