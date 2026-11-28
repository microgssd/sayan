'use client';

import { payByKeyAction } from '@/lib/actions/autopay';
import { CheckoutButton } from './gateway-checkout';

/** The pay-to-restore button. It lives in the browser, so it can call the server action itself. */
export function PayByKeyButton({ payKey, children, className }: { payKey: string; children: React.ReactNode; className?: string }) {
  return (
    <CheckoutButton run={() => payByKeyAction(payKey)} className={className}>
      {children}
    </CheckoutButton>
  );
}
