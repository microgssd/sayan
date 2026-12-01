import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';
import { CURRENCIES } from '../currency';

/** A recurring monthly service, e.g. social media management. Each calendar month is one billing period. */
const SubscriptionSchema = new Schema(
  {
    client: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0.01 },
    currency: { type: String, enum: [...CURRENCIES], default: 'USD' },
    startMonth: { type: String, required: true }, // 'YYYY-MM'
    endMonth: { type: String, default: null }, // last billed month once ended
    dueDay: { type: Number, default: 5, min: 1, max: 28 },
    status: { type: String, enum: ['active', 'ended'], default: 'active', index: true },
    // Price changes apply from a given month onward, so months already billed keep their original price.
    translations: { type: Schema.Types.Mixed, default: {} }, // { fr: { description }, … }
    trSource: { type: Schema.Types.Mixed, default: {} },
    priceHistory: { type: [{ _id: false, from: String, amount: Number }], default: [] },

    // ---- Website as a service ----
    plan: { type: Schema.Types.ObjectId, ref: 'Plan', default: null },
    project: { type: Schema.Types.ObjectId, ref: 'Project', default: null }, // the website this pays for
    waas: { type: Boolean, default: false, index: true }, // enforce suspension for this client's site
    siteUrl: { type: String, default: '' },
    siteKey: { type: String, default: '', index: true }, // read by the client site's guard
    payKey: { type: String, default: '', index: true }, // public pay-to-restore link
    siteOverride: { type: String, enum: ['none', 'suspend'], default: 'none' }, // admin manual control
    siteStatus: { type: String, enum: ['active', 'suspended'], default: 'active' }, // last state we acted on
    siteStatusAt: { type: Date, default: null },
    // Admin can set a custom maintenance message (optional)
    maintenanceMessage: { type: String, default: '' },
    // Grace period fields (kept for emergency/exceptional use only; default = 0 = immediate suspension)
    graceDays: { type: Number, default: 0, min: 0, max: 60 },
    graceUntil: { type: Date, default: null }, // extend grace beyond normal period for exceptional cases
    reminders: { type: [String], default: [] }, // '2026-11:due7', so each reminder goes out once
    autopay: {
      status: { type: String, enum: ['none', 'pending', 'active', 'paused', 'cancelled', 'failed'], default: 'none' },
      attempt: { type: Number, default: 0 },
      gwId: { type: String, default: '', index: true }, // the Razorpay subscription id (sub_…)
      replaces: { type: String, default: '' }, // an older mandate to cancel once this one is active
      method: { type: String, default: '' }, // upi, card, enach
      methodNote: { type: String, default: '' }, // e.g. VISA •••• 4242
      nextChargeAt: { type: Date, default: null },
      activatedAt: { type: Date, default: null },
      lastFailureAt: { type: Date, default: null },
      lastFailure: { type: String, default: '' },
      retryCount: { type: Number, default: 0 }, // failed charges since the last success (Razorpay retries by itself)
    },
  },
  { timestamps: true },
);

export type SubscriptionDoc = InferSchemaType<typeof SubscriptionSchema>;
export const Subscription: Model<SubscriptionDoc> =
  (models.Subscription as Model<SubscriptionDoc>) || model<SubscriptionDoc>('Subscription', SubscriptionSchema);
