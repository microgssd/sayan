import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

/** A website-as-a-service plan. Prices are set per currency, so a Canadian client pays in CAD and a UK client in GBP. */
const PlanSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    features: { type: [String], default: [] },
    prices: { type: Schema.Types.Mixed, default: {} }, // { INR: 2999, CAD: 49, USD: 39, GBP: 31 } per month
    active: { type: Boolean, default: true },
    // Homepage pricing section
    showOnSite: { type: Boolean, default: false }, // listed in the "Plans" section of your homepage
    featured: { type: Boolean, default: false }, // highlighted as "Most popular"
    group: { type: String, enum: ['website', 'addon'], default: 'website' }, // website plans are cards; add-ons (social media…) are strips below
    sortOrder: { type: Number, default: 0 },
    translations: { type: Schema.Types.Mixed, default: {} }, // { fr: { description, features }, … }
    trSource: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

export type PlanDoc = InferSchemaType<typeof PlanSchema>;
export const Plan: Model<PlanDoc> = (models.Plan as Model<PlanDoc>) || model<PlanDoc>('Plan', PlanSchema);
