/** Everything the browser needs to open Razorpay's payment window. The key id is public by design; the secret never leaves the server. */
export type CheckoutSession = {
  kind: 'subscription' | 'order';
  keyId: string;
  id: string; // subscription_id or order_id
  amount?: number; // orders only, in the smallest unit
  currency?: string; // orders only
  name: string;
  description: string;
  prefill: { name: string; email: string; contact: string };
  callbackUrl: string; // where Razorpay sends the customer afterwards
};
