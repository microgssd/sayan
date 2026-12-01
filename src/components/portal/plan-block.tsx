'use client';

import { AlertTriangle, CheckCircle2, Globe, ShieldAlert, ShieldCheck, Clock, Link2 } from 'lucide-react';
import { formatMoney } from '@/lib/currency';
import type { SubscriptionRow } from '@/lib/types';
import { cn, formatDate } from '@/lib/utils';
import { useI18n } from '../i18n';
import { payLinkFor } from '@/lib/waas';

/** What a client sees for a website plan: its state, what's included, and payment alerts. */
export function PlanBlock({ sub, online }: { sub: SubscriptionRow; online: boolean }) {
  const { t, fmt, locale, lang } = useI18n();
  const W = t.waas;
  const w = sub.waas;
  if (sub.status !== 'active' || (!w.plan && !w.enabled)) return null;

  const money = (n: number) => formatMoney(n, sub.currency, { locale });
  const tr = lang !== 'en' ? w.plan?.translations?.[lang] : undefined;
  const features = tr?.features?.trim() ? tr.features.split('\n').filter(Boolean) : (w.plan?.features ?? []);
  const description = tr?.description?.trim() || w.plan?.description || '';
  const now = Date.now();
  const payable = Math.round(sub.periods.filter((p) => p.remaining > 0.009 && new Date(p.dueDate).getTime() <= now + 7 * 86_400_000).reduce((x, p) => x + p.remaining, 0) * 100) / 100;

  // Calculate days until next due
  const nextDuePeriod = sub.periods
    .filter((p) => p.remaining > 0.009 && new Date(p.dueDate) >= new Date(now))
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];
  const daysUntilDue = nextDuePeriod ? Math.ceil((new Date(nextDuePeriod.dueDate).getTime() - now) / 86_400_000) : null;
  const showDueAlert = daysUntilDue !== null && daysUntilDue <= 7 && daysUntilDue >= 0;

  return (
    <div className="mt-5 grid gap-4 rounded-xl border border-line bg-bg/40 p-4">
      {/* Site Status */}
      {w.enabled && w.siteStatus !== 'active' && (
        <div className="flex items-start gap-3 rounded-lg border border-danger/50 bg-danger/10 p-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
          <div className="min-w-0 text-sm">
            <p className="font-bold text-danger">{W.siteSuspended}</p>
            <p className="mt-0.5 text-muted">
              {w.override === 'suspend'
                ? 'This site was suspended by your developer.'
                : `${money(w.amountDue)} overdue. The site is offline until payment is made.`}
            </p>
            {online && w.payKey && (
              <div className="mt-3">
                <a
                  href={payLinkFor(w.payKey)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-heading hover:bg-surface"
                >
                  <Link2 className="h-3.5 w-3.5" /> View payment instructions
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pre-due alert (7 days before) */}
      {w.enabled && w.siteStatus === 'active' && showDueAlert && (
        <div className="flex items-start gap-3 rounded-lg border border-brass/50 bg-brass/10 p-3">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-brass" />
          <div className="min-w-0 text-sm">
            <p className="font-bold text-brass">Payment due in {daysUntilDue} day{daysUntilDue === 1 ? '' : 's'}</p>
            <p className="mt-0.5 text-muted">
              {money(nextDuePeriod!.remaining)} due on {formatDate(nextDuePeriod!.dueDate, { day: 'numeric', month: 'long', timeZone: 'UTC' }, locale)}.
              Please make payment to avoid suspension.
            </p>
          </div>
        </div>
      )}

      {/* Emergency grace period alert */}
      {w.enabled && w.siteStatus === 'active' && w.graceDays > 0 && w.lateDays > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-brass/50 bg-brass/10 p-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-brass" />
          <div className="min-w-0 text-sm">
            <p className="font-bold text-brass">Emergency grace period active</p>
            <p className="mt-0.5 text-muted">
              Your developer has granted a {w.graceDays}-day grace period.
              {w.graceUntil && ` Valid until ${formatDate(w.graceUntil, { day: 'numeric', month: 'long', timeZone: 'UTC' }, locale)}.`}
              Payment of {money(w.amountDue)} is overdue by {w.lateDays} day{w.lateDays === 1 ? '' : 's'}.
              Pay now to avoid suspension when grace ends.
            </p>
          </div>
        </div>
      )}

      {/* Status badges */}
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        {w.enabled && w.siteStatus === 'active' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-2.5 py-1 text-accent-fg">
            <ShieldCheck className="h-3.5 w-3.5" /> {W.siteOnline}
          </span>
        )}
        {w.siteUrl && (
          <a href={w.siteUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-heading hover:border-heading">
            <Globe className="h-3.5 w-3.5" /> {W.visit}
          </a>
        )}
      </div>

      {/* Plan details */}
      {w.plan && (
        <div>
          <p className="text-xs font-semibold text-muted">
            {W.planLabel}: <span className="text-heading">{w.plan.name}</span>
          </p>
          {description && <p className="mt-1 text-sm text-muted">{description}</p>}
          {features.length > 0 && (
            <ul className="mt-2 grid gap-1 text-sm">
              {features.map((f) => (
                <li key={f} className="flex gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent-fg" /> <span className="min-w-0">{f}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Helper to construct pay link (mirrors server-side) */
function payLinkFor(payKey: string) {
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  return `${base}/pay/${payKey}`;
}