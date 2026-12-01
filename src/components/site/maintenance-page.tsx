'use client';

import { Wrench, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

interface MaintenancePageProps {
  /** Optional custom message from admin */
  message?: string;
  /** Optional client payment link shown while the site is suspended */
  payUrl?: string;
  /** Retry interval in ms */
  retryInterval?: number;
}

export function MaintenancePage({ message, payUrl, retryInterval = 60000 }: MaintenancePageProps) {
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      setChecking(true);
      // The page will reload automatically when site is restored
      window.location.reload();
    }, retryInterval);
    return () => clearInterval(interval);
  }, [retryInterval]);

  return (
    <main className="grid min-h-[100svh] place-items-center px-5 py-10" style={{ background: '#f8fafc' }}>
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-slate-100">
          <Wrench className="h-8 w-8 text-slate-600" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Scheduled Maintenance
        </h1>
        <p className="mt-3 text-slate-600">
          {message || 'We\'re performing scheduled maintenance to improve your experience. The site will be back shortly.'}
        </p>

        {payUrl && (
          <a
            href={payUrl}
            className="mt-5 inline-flex items-center justify-center rounded-lg bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-700"
          >
            View payment instructions
          </a>
        )}

        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5 text-left">
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            <span>Checking for restoration automatically...</span>
          </div>
          <p className="mt-3 text-xs text-slate-400">
            This page will refresh automatically when the site is back online.
          </p>
        </div>
      </div>
    </main>
  );
}

/** Server-side version for middleware/SSR */
export function MaintenancePageStatic({ message }: { message?: string }) {
  return (
    <main className="grid min-h-[100svh] place-items-center px-5 py-10" style={{ background: '#f8fafc' }}>
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-slate-100">
          <Wrench className="h-8 w-8 text-slate-600" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Scheduled Maintenance
        </h1>
        <p className="mt-3 text-slate-600">
          {message || 'We\'re performing scheduled maintenance to improve your experience. The site will be back shortly.'}
        </p>
        <p className="mt-6 text-xs text-slate-400">
          Please check back in a few minutes.
        </p>
      </div>
    </main>
  );
}
