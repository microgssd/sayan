'use client';

import { CalendarPlus, Copy, Link2, ShieldCheck, ShieldOff, ShieldAlert, Wrench, MessageSquare, AlertTriangle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { suspendSite, setMaintenanceMessage, setGracePeriod } from '@/lib/actions/waas-admin';
import { formatMoney } from '@/lib/currency';
import { GUARD_MIDDLEWARE } from '@/lib/guard-snippet';
import type { SiteStatus, SubscriptionRow } from '@/lib/types';
import { cn, formatDate } from '@/lib/utils';
import { ActionButton, Button, Dialog, Field, Input, Textarea } from '../ui';

const SITE: Record<SiteStatus, { label: string; cls: string }> = {
  active: { label: 'Website online', cls: 'border-accent/40 bg-accent/10 text-accent-fg' },
  suspended: { label: 'Website suspended', cls: 'border-danger/60 bg-danger/10 text-danger' },
};

export function Chip({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold', cls)}>{children}</span>;
}

function copy(text: string, what: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(`${what} copied.`),
    () => toast.error('Couldn\'t copy. Select it and copy by hand.'),
  );
}

function MaintenanceMessageDialog({ sub }: { sub: SubscriptionRow }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState(sub.waas.maintenanceMessage ?? '');
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <MessageSquare /> Maintenance message
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Custom maintenance message" description="Shown on the neutral maintenance page when the site is suspended.">
        <div className="grid gap-4">
          <Field label="Message (optional)">
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="We're performing scheduled maintenance to improve your experience. The site will be back shortly."
              rows={3}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await setMaintenanceMessage(sub.id, message.trim() || '');
                  if (r.ok) {
                    toast.success(r.message ?? 'Done.');
                    setOpen(false);
                    router.refresh();
                  } else toast.error(r.error);
                })
              }
            >
              Save
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

function GracePeriodDialog({ sub }: { sub: SubscriptionRow }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(sub.waas.graceDays ?? 0);
  const [until, setUntil] = useState(sub.waas.graceUntil ? new Date(sub.waas.graceUntil).toISOString().slice(0, 16) : '');
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CalendarPlus /> Emergency grace
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Emergency grace period (exceptional use only)" description="Default is 0 days (immediate suspension). Use only for exceptional circumstances - client hospitalization, banking crisis, etc.">
        <div className="grid gap-4">
          <div className="rounded-xl border border-line bg-surface/30 p-3 text-sm text-muted">
            <p className="font-semibold text-heading mb-2">⚠️ Emergency use only</p>
            <p>Setting grace days greater than 0 delays suspension. The client&apos;s site stays online during grace. This should be rare &mdash; prefer manual suspend/restore instead.</p>
          </div>
          <Field label="Grace days (0 = immediate suspension)">
            <Input type="number" min={0} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} />
          </Field>
          <Field label="Or extend until specific date/time (optional)">
            <Input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await setGracePeriod(sub.id, days, until ? new Date(until) : null);
                  if (r.ok) {
                    toast.success(r.message ?? 'Done.');
                    setOpen(false);
                    router.refresh();
                  } else toast.error(r.error);
                })
              }
            >
              Save
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

function GuardDialog({ sub }: { sub: SubscriptionRow }) {
  const [open, setOpen] = useState(false);
  const [origin, setOrigin] = useState('');
  const env = `WAAS_PORTAL_URL=${origin}\nWAAS_SITE_KEY=${sub.waas.siteKey}`;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setOrigin(window.location.origin);
          setOpen(true);
        }}
      >
        <ShieldCheck /> Site guard
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} wide title={`Site guard for ${sub.waas.projectName || sub.name}`} description="Three steps, once per client website. After that it's automatic.">
        <div className="grid gap-5 text-sm">
          <div>
            <p className="font-semibold">1. Add these two environment variables on the client&apos;s Vercel project</p>
            <pre className="mt-2 overflow-x-auto rounded-xl border border-line bg-bg p-3 text-xs">{env}</pre>
            <Button className="mt-2" size="sm" variant="outline" onClick={() => copy(env, 'Variables')}>
              <Copy /> Copy variables
            </Button>
          </div>
          <div>
            <p className="font-semibold">2. Add this file to the client&apos;s Next.js project, as <code className="rounded bg-surface-2 px-1">middleware.ts</code></p>
            <p className="mt-1 text-xs text-muted">Already have a middleware.ts? Keep yours and call <code>waasGuard(req)</code> at its top, as explained in the file&apos;s first comment.</p>
            <pre className="mt-2 max-h-64 overflow-auto rounded-xl border border-line bg-bg p-3 text-xs">{GUARD_MIDDLEWARE}</pre>
            <Button className="mt-2" size="sm" variant="outline" onClick={() => copy(GUARD_MIDDLEWARE, 'middleware.ts')}>
              <Copy /> Copy middleware.ts
            </Button>
          </div>
          <div>
            <p className="font-semibold">3. Redeploy, then test</p>
            <p className="mt-1 text-muted">
              Press <b>Suspend site</b> on this card, wait a minute, and open the client&apos;s website: it should show the neutral maintenance page. Then press <b>Restore site</b>.
              The guard keeps working if this portal is ever unreachable (it fails open), and it never touches the client&apos;s data.
            </p>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** Plan, website state for a subscription, plus the actions you need when a client doesn't pay. */
export function WaasStrip({ sub }: { sub: SubscriptionRow }) {
  const w = sub.waas;
  if (!w.enabled && !w.plan) return null;
  const active = sub.status === 'active';
  const inGrace = w.graceDays > 0 && w.siteStatus === 'active' && w.lateDays > 0;
  return (
    <div className="mt-4 grid gap-3 rounded-xl border border-line bg-bg/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {w.plan && <Chip cls="border-line text-heading">Plan: {w.plan.name}</Chip>}
        {w.projectName && <Chip cls="border-line text-heading">Site: {w.projectName}</Chip>}
        {w.enabled && active && (
          <Chip cls={SITE[w.siteStatus].cls}>
            {w.siteStatus === 'suspended' ? <ShieldOff className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            {SITE[w.siteStatus].label}
            {w.override === 'suspend' && ' (by you)'}
            {inGrace && ` · Grace: ${w.graceDays}d`}
          </Chip>
        )}
      </div>

      {w.enabled && active && w.siteStatus === 'suspended' && (
        <p className="text-xs text-danger">
          {w.override === 'suspend' ? 'You suspended this site by hand.' : `${formatMoney(w.amountDue, sub.currency)} overdue.`} Recording the payment brings it back online within a minute.
        </p>
      )}
      {inGrace && (
        <div className="flex items-center gap-2 rounded-lg border border-brass/50 bg-brass/10 p-3">
          <AlertTriangle className="h-4 w-4 shrink-0 text-brass" />
          <div className="text-xs">
            <p className="font-semibold text-brass">Emergency grace period active</p>
            <p className="text-muted">
              {w.graceDays > 0 && `${w.graceDays} day grace period `}
              {w.graceUntil && `until ${formatDate(w.graceUntil, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`}
              {w.lateDays > 0 && ` · ${w.lateDays} day${w.lateDays === 1 ? '' : 's'} overdue`}
            </p>
          </div>
        </div>
      )}

      {active && (
        <div className="flex flex-wrap gap-1.5">
          {w.enabled && w.override === 'suspend' ? (
            <ActionButton variant="outline" size="sm" action={suspendSite.bind(null, sub.id, false)}>
              <ShieldCheck /> Restore site
            </ActionButton>
          ) : (
            <ActionButton variant="outline" size="sm" confirm confirmLabel="Take site offline?" action={suspendSite.bind(null, sub.id, true)}>
              <ShieldOff /> Suspend site
            </ActionButton>
          )}
          {w.enabled && w.siteStatus === 'suspended' && <MaintenanceMessageDialog sub={sub} />}
          {inGrace && <GracePeriodDialog sub={sub} />}
          {w.enabled && w.payKey && (
            <Button variant="ghost" size="sm" onClick={() => copy(`${window.location.origin}/pay/${w.payKey}`, 'Pay link')}>
              <Link2 /> Copy pay link
            </Button>
          )}
          {w.enabled && <GuardDialog sub={sub} />}
        </div>
      )}
    </div>
  );
}