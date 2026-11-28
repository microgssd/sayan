'use client';

import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import type { CheckoutResult } from '@/lib/actions/autopay';
import type { CheckoutSession } from '@/lib/checkout-types';
import { useI18n } from './i18n';
import { Button } from './ui';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

/** Loads Razorpay's checkout script on demand and opens its secure payment window. Afterwards Razorpay sends the customer back to us. */
export async function openCheckout(s: CheckoutSession, onDismiss: () => void) {
  if (!window.Razorpay) {
    await new Promise<void>((resolve, reject) => {
      const el = document.createElement('script');
      el.src = 'https://checkout.razorpay.com/v1/checkout.js';
      el.onload = () => resolve();
      el.onerror = () => reject(new Error('Could not load the payment window.'));
      document.head.appendChild(el);
    });
  }
  const prefill: Record<string, string> = { name: s.prefill.name, email: s.prefill.email };
  if (s.prefill.contact) prefill.contact = s.prefill.contact;
  const box = new window.Razorpay!({
    key: s.keyId,
    name: s.name,
    description: s.description,
    prefill,
    theme: { color: '#A855F7' },
    callback_url: s.callbackUrl,
    redirect: true,
    modal: { ondismiss: onDismiss },
    ...(s.kind === 'subscription' ? { subscription_id: s.id } : { order_id: s.id, amount: s.amount, currency: s.currency }),
  });
  box.open();
}

/** A button that asks the server for a payment session, then opens Razorpay. Shows its own error text. */
export function CheckoutButton({
  run,
  children,
  variant = 'primary',
  size = 'md',
  className,
}: {
  run: () => Promise<CheckoutResult>;
  children: React.ReactNode;
  variant?: 'primary' | 'outline';
  size?: 'sm' | 'md';
  className?: string;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await run();
      if (!r.ok) {
        setError(r.code === 'tooMany' || r.code === 'nothing' ? r.error : t.waas.errPay);
        setBusy(false);
        return;
      }
      await openCheckout(r.session, () => setBusy(false)); // stays busy until they finish or close the window
    } catch {
      setError(t.waas.errPay);
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant={variant} size={size} className={className} disabled={busy} onClick={() => void go()}>
        {busy && <Loader2 className="animate-spin" />}
        {busy ? t.waas.preparing : children}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-xs font-semibold text-danger">
          {error}
        </p>
      )}
    </>
  );
}
