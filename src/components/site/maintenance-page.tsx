'use client';

import { useEffect, useState } from 'react';
import { MaintenancePage, MaintenancePageStatic } from './maintenance-page';

interface SiteGuardProps {
  children: React.ReactNode;
  siteKey: string;
  /** Fallback while checking */
  fallback?: React.ReactNode;
}

interface StatusResponse {
  status: 'active' | 'suspended' | 'unknown';
  payUrl?: string;
  maintenanceMessage?: string;
  siteOverride?: 'none' | 'suspend';
}

export function SiteGuard({ children, siteKey, fallback }: SiteGuardProps) {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();

    async function checkStatus() {
      try {
        const res = await fetch(`/api/waas/status/${siteKey}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          if (mounted) setStatus(data);
        } else {
          if (mounted) setError(true);
        }
      } catch {
        if (mounted) setError(true);
      }
    }

    checkStatus();
    // Re-check every 2 minutes
    const interval = setInterval(checkStatus, 120000);
    return () => {
      mounted = false;
      controller.abort();
      clearInterval(interval);
    };
  }, [siteKey]);

  // Still loading
  if (status === null && !error) {
    return fallback ?? (
      <div className="min-h-[100svh] flex items-center justify-center">
        <div className="animate-pulse text-center">
          <div className="h-8 w-48 bg-slate-200 rounded mx-auto mb-4" />
          <div className="h-4 w-32 bg-slate-200 rounded mx-auto" />
        </div>
      </div>
    );
  }

  // Error or unknown site key - show children (fail open for safety)
  if (error || status?.status === 'unknown') {
    return <>{children}</>;
  }

  // Site suspended - show maintenance page
  if (status?.status === 'suspended') {
    return <MaintenancePage message={status.maintenanceMessage} payUrl={status.payUrl} />;
  }

  // Site active
  return <>{children}</>;
}

/** Server-side helper for middleware/SSR */
export async function getSiteStatus(siteKey: string): Promise<StatusResponse | null> {
  try {
    const base = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
    const res = await fetch(`${base}/api/waas/status/${siteKey}`, {
      cache: 'no-store',
      headers: { 'User-Agent': 'SiteGuard/1.0' },
    });
    if (res.ok) return res.json();
  } catch {}
  return null;
}
