import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

/** The Razorpay plan created for a given name, currency and monthly price. Razorpay plans have a fixed price, so each one is made once and reused. */
const GatewayPlanSchema = new Schema(
  {
    key: { type: String, required: true, unique: true }, // `${name}|${currency}|${amountInSmallestUnit}`
    planId: { type: String, required: true },
  },
  { timestamps: true },
);

export type GatewayPlanDoc = InferSchemaType<typeof GatewayPlanSchema>;
export const GatewayPlan: Model<GatewayPlanDoc> = (models.GatewayPlan as Model<GatewayPlanDoc>) || model<GatewayPlanDoc>('GatewayPlan', GatewayPlanSchema);
