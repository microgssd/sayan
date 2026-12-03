'use client';

import { Copy, ShieldCheck, ShieldOff, MessageSquare } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { suspendSite, setMaintenanceMessage } from '@/lib/actions/waas-admin';
import { GUARD_HELPER_JS, GUARD_MIDDLEWARE } from '@/lib/guard-snippet';
import type { SiteStatus, SubscriptionRow } from '@/lib/types';
import { cn } from '@/lib/utils';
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
  const [name, setName] = useState(sub.waas.displayName ?? '');
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <MessageSquare /> Maintenance page
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Maintenance page" description="What visitors see while this website is suspended. It reads as routine maintenance and never mentions payments.">
        <div className="grid gap-4">
          <Field label="Name shown to visitors" hint="Leave blank to show the website's domain, such as bojassportsagency.com.">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Bojas Sports Agency" maxLength={60} />
          </Field>
          <Field label="Message (optional)" hint="Blank uses: We’re making some careful improvements. Thank you for your patience.">
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="We're performing scheduled maintenance to improve your experience. The site will be back shortly."
              rows={3}
            />
          </Field>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {sub.waas.siteKey && (
              <a href={`/api/waas/page/${sub.waas.siteKey}`} target="_blank" rel="noreferrer" className="mr-auto text-sm font-semibold text-accent-fg underline-offset-4 hover:underline">
                Preview saved page
              </a>
            )}
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await setMaintenanceMessage(sub.id, message.trim() || '', name.trim());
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
      <Dialog open={open} onClose={() => setOpen(false)} wide title={`Site guard for ${sub.waas.projectName || sub.name}`} description="Add this to the client's Next.js website so the portal can apply your manual suspend/restore control.">
        <div className="grid gap-5 text-sm">
          <div>
            <p className="font-semibold">1. Add these two environment variables to the client&apos;s Vercel project</p>
            <pre className="mt-2 overflow-x-auto rounded-xl border border-line bg-bg p-3 text-xs">{env}</pre>
            <Button className="mt-2" size="sm" variant="outline" onClick={() => copy(env, 'Variables')}>
              <Copy /> Copy variables
            </Button>
          </div>
          <div>
            <p className="font-semibold">2. Add this file to the client&apos;s Next.js project as <code className="rounded bg-surface-2 px-1">middleware.ts</code></p>
            <p className="mt-1 text-xs text-muted">For a site with no middleware file yet. (On Next.js 16, name it <code>proxy.ts</code> and rename <code>middleware</code> to <code>proxy</code> inside.)</p>
            <pre className="mt-2 max-h-64 overflow-auto rounded-xl border border-line bg-bg p-3 text-xs">{GUARD_MIDDLEWARE}</pre>
            <Button className="mt-2" size="sm" variant="outline" onClick={() => copy(GUARD_MIDDLEWARE, 'middleware.ts')}>
              <Copy /> Copy middleware.ts
            </Button>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-muted">The site already has its own middleware (JavaScript)?</summary>
              <p className="mt-2 text-xs text-muted">
                Save this as <code>lib/waas-guard.js</code>, then add two lines at the top of the site&apos;s middleware function:{' '}
                <code>const blocked = await waasGuard(req); if (blocked) return blocked;</code> and make its matcher cover every page, as the file&apos;s first comment shows.
              </p>
              <pre className="mt-2 max-h-64 overflow-auto rounded-xl border border-line bg-bg p-3 text-xs">{GUARD_HELPER_JS}</pre>
              <Button className="mt-2" size="sm" variant="outline" onClick={() => copy(GUARD_HELPER_JS, 'waas-guard.js')}>
                <Copy /> Copy waas-guard.js
              </Button>
            </details>
          </div>
          <div>
            <p className="font-semibold">3. Redeploy and test</p>
            <p className="mt-1 text-muted">Press Suspend site on this card, wait up to two minutes, and open the client&apos;s website. It should show the maintenance page. Then press Restore site. If this portal is unreachable, the guard fails open and leaves the client&apos;s site online.</p>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** Website state and manual controls for a subscription. Billing status is managed separately. */
export function WaasStrip({ sub }: { sub: SubscriptionRow }) {
  const w = sub.waas;
  if (!w.enabled && !w.plan) return null;
  const active = sub.status === 'active';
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
          </Chip>
        )}
      </div>

      {w.enabled && active && w.siteStatus === 'suspended' && (
        <p className="text-xs text-danger">
          You suspended this site manually. Use Restore site when you want it online again.
        </p>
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
          {w.enabled && <GuardDialog sub={sub} />}
        </div>
      )}
    </div>
  );
}