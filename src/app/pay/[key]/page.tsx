import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandMark } from '@/components/brand-mark';
import { connectDB } from '@/lib/db';
import { formatMoney, type Currency } from '@/lib/currency';
import { fmt, LANG_META } from '@/lib/i18n';
import { getDict, getLang } from '@/lib/i18n/server';
import { Subscription } from '@/lib/models/Subscription';
import { Project } from '@/lib/models/Project';
import { siteStateFor } from '@/lib/waas';
import { payLinkFor } from '@/lib/waas';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Payment', robots: { index: false, follow: false } };

/** Payment instructions page. Reached from a suspended website or a reminder email; no login needed, just the private link. */
export default async function PayPage({ params, searchParams }: { params: { key: string }; searchParams: { utm_source?: string; utm_medium?: string; utm_campaign?: string; utm_content?: string; utm_term?: string } }) {
  const t = getDict();
  const locale = LANG_META[getLang()].locale;
  const valid = /^[\w-]{20,40}$/.test(params.key);
  await connectDB();
  const sub: any = valid ? await Subscription.findOne({ payKey: params.key, status: 'active' }).lean() : null;

  const loaded = sub ? await siteStateFor(sub._id) : null;
  const dueNow = (loaded?.periods ?? []).filter((p) => p.remaining > 0.009 && new Date(p.dueDate).getTime() <= Date.now() + 7 * 86_400_000);
  const amount = Math.round(dueNow.reduce((x, p) => x + p.remaining, 0) * 100) / 100;
  const project: any = sub?.project ? await Project.findById(sub.project).select('name').lean() : null;
  const name = project?.name || sub?.name || '';

  // Build UTM params for tracking
  const utmParams = new URLSearchParams();
  if (searchParams.utm_source) utmParams.set('utm_source', searchParams.utm_source);
  if (searchParams.utm_medium) utmParams.set('utm_medium', searchParams.utm_medium);
  if (searchParams.utm_campaign) utmParams.set('utm_campaign', searchParams.utm_campaign);
  if (searchParams.utm_content) utmParams.set('utm_content', searchParams.utm_content);
  if (searchParams.utm_term) utmParams.set('utm_term', searchParams.utm_term);

  // Build bank details from env
  const bankDetails = {
    accountName: process.env.BANK_ACCOUNT_NAME || 'Sayan Dhar',
    accountNumber: process.env.BANK_ACCOUNT_NUMBER || '',
    ifsc: process.env.BANK_IFSC || '',
    bankName: process.env.BANK_NAME || '',
    upiId: process.env.BANK_UPI_ID || '',
  };

  return (
    <main className="grid min-h-[100svh] place-items-center px-5 py-10">
      <div className="w-full max-w-md rounded-[28px] border border-line bg-surface p-7 text-center shadow-[0_40px_80px_-50px_rgb(0_0_0/0.6)] sm:p-9">
        <BrandMark className="mx-auto h-12 w-12" />
        {!sub ? (
          <p className="mt-6 text-muted">{t.payPage.invalid}</p>
        ) : amount > 0 ? (
          <>
            <p className="mt-6 text-sm font-semibold text-muted">{t.payPage.title}</p>
            <h1 className="mt-1 text-lg font-bold">{fmt(t.payPage.for, { name })}</h1>
            <p className="mt-5 text-xs font-semibold text-muted">{t.payPage.amountDue}</p>
            <p className="text-5xl font-extrabold tracking-[-0.04em] text-heading">{formatMoney(amount, sub.currency as Currency, { locale })}</p>

            {/* Payment Instructions */}
            <div className="mt-8 space-y-6 text-left">
              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="font-semibold text-heading mb-3">Payment Instructions</h3>
                <p className="text-sm text-muted mb-4">Please make payment to the following account and include the reference below.</p>

                {bankDetails.upiId && (
                  <div className="mb-4 p-3 rounded-lg bg-green-50 border border-green-200">
                    <p className="text-sm font-semibold text-green-800 mb-1">UPI Payment (Instant)</p>
                    <p className="text-sm text-green-700 font-mono">{bankDetails.upiId}</p>
                    <p className="text-xs text-green-600 mt-1">Open any UPI app (GPay, PhonePe, Paytm) and scan/pay to this ID</p>
                  </div>
                )}

                {bankDetails.accountNumber && (
                  <div className="mb-4 p-3 rounded-lg bg-blue-50 border border-blue-200">
                    <p className="text-sm font-semibold text-blue-800 mb-1">Bank Transfer (NEFT/IMPS/RTGS)</p>
                    <div className="space-y-1 text-sm text-blue-700">
                      <p><span className="font-semibold">Account Name:</span> {bankDetails.accountName}</p>
                      <p><span className="font-semibold">Account Number:</span> <span className="font-mono">{bankDetails.accountNumber}</span></p>
                      <p><span className="font-semibold">IFSC:</span> <span className="font-mono">{bankDetails.ifsc}</span></p>
                      <p><span className="font-semibold">Bank:</span> {bankDetails.bankName}</p>
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                  <p className="text-sm font-semibold text-amber-800 mb-1">Important</p>
                  <p className="text-xs text-amber-700">Include this reference in your payment: <span className="font-mono text-amber-900">{sub.payKey}</span></p>
                  <p className="text-xs text-amber-700 mt-1">Payment will be verified manually. Site restores within minutes after verification.</p>
                </div>
              </div>

              <div className="mt-4 p-3 rounded-lg bg-surface border border-line">
                <p className="text-xs text-muted">After payment, the site will be restored within minutes once verified.</p>
              </div>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-muted">{t.payPage.secure}</p>
          </>
        ) : (
          <p className="mt-6 text-muted">{t.payPage.nothingDue}</p>
        )}
        <Link href="/login" className="mt-6 inline-block text-sm font-semibold text-accent-fg underline-offset-4 hover:underline">
          {t.payPage.login}
        </Link>
      </div>
    </main>
  );
}