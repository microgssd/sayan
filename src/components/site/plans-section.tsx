'use client';

import { motion } from 'framer-motion';
import { useLenis } from 'lenis/react';
import { ArrowRight, Check, Megaphone, Rocket, Server, Wrench } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CURRENCIES, CURRENCY_META, formatMoney, type Currency } from '@/lib/currency';
import type { PublicPlan } from '@/lib/plans';
import { cn } from '@/lib/utils';
import { useI18n } from '../i18n';

const ease = [0.22, 1, 0.36, 1] as const;
/** Fired when a visitor picks a plan; the contact form listens and fills in their message. */
export const PLAN_INTEREST_EVENT = 'plan-interest';

/** The plan's price in the chosen currency, or (if you didn't set one) its US dollar price, or its first price. */
function priceOf(p: PublicPlan, cur: Currency): { amount: number; currency: Currency } {
  const own = p.prices[cur];
  if (own) return { amount: own, currency: cur };
  if (p.prices.USD) return { amount: p.prices.USD, currency: 'USD' };
  const first = CURRENCIES.find((c) => p.prices[c]) ?? 'USD';
  return { amount: p.prices[first] ?? 0, currency: first };
}

/** A simple icon from the plan's name, so each card is easy to tell apart. */
function iconFor(p: PublicPlan) {
  const n = p.name.toLowerCase();
  if (p.group === 'addon' || /social|media|instagram/.test(n)) return Megaphone;
  if (/maint|care|support/.test(n)) return Wrench;
  if (p.featured || /prem|pro|growth/.test(n)) return Rocket;
  return Server;
}

/** "Plans": website plans as cards (the "Most popular" one highlighted), add-ons such as social media as strips below. */
export function PlansSection({ plans, initialCurrency }: { plans: PublicPlan[]; initialCurrency: Currency }) {
  const { t, lang, locale, fmt } = useI18n();
  const P = t.plans;
  const lenis = useLenis();
  // Only offer the currencies your shown plans actually have prices in.
  const offered = useMemo(() => CURRENCIES.filter((c) => plans.some((p) => p.prices[c])), [plans]);
  const [cur, setCur] = useState<Currency>(offered.includes(initialCurrency) ? initialCurrency : offered.includes('USD') ? 'USD' : (offered[0] ?? 'USD'));

  const websites = plans.filter((p) => p.group !== 'addon');
  const addons = plans.filter((p) => p.group === 'addon');
  if (!plans.length) return null;

  const local = (p: PublicPlan) => {
    const tr = lang !== 'en' ? p.translations?.[lang] : undefined;
    return {
      description: tr?.description?.trim() || p.description,
      features: tr?.features?.trim() ? tr.features.split('\n').map((f) => f.trim()).filter(Boolean) : p.features,
    };
  };
  const money = (p: PublicPlan) => {
    const x = priceOf(p, cur);
    // In English each currency uses its home format ($29.99, CA$49.99, ₹2,999, £29.99); other languages keep their own.
    // A plan with no price in the chosen currency falls back to US dollars, labelled "US$" so nobody reads it as their own dollar.
    const fallback = x.currency !== cur;
    const loc = lang !== 'en' ? locale : fallback && x.currency === 'USD' ? 'en-CA' : CURRENCY_META[x.currency].locale;
    return formatMoney(x.amount, x.currency, { locale: loc });
  };
  const choose = (p: PublicPlan) => {
    window.dispatchEvent(new CustomEvent(PLAN_INTEREST_EVENT, { detail: { message: fmt(P.interest, { plan: p.name }) } }));
    if (lenis) lenis.scrollTo('#contact', { offset: -24, duration: 1.4 });
    else document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
  };
  const cols = websites.length >= 3 ? 'md:grid-cols-2 lg:grid-cols-3' : websites.length === 2 ? 'md:grid-cols-2' : '';

  return (
    <section id="plans" className="mx-auto max-w-7xl px-5 py-28 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold text-accent-fg">{P.kicker}</p>
          <h2 className="mt-3 text-[clamp(2.2rem,5vw,4.4rem)] font-extrabold leading-[0.95] tracking-[-0.05em]">{P.title}</h2>
          <p className="mt-5 max-w-lg leading-relaxed text-muted">{P.sub}</p>
        </div>
        {offered.length > 1 && (
          <div role="radiogroup" aria-label={P.currency} className="flex flex-wrap items-center gap-1 rounded-full border border-line bg-surface p-1">
            {offered.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={c === cur}
                onClick={() => setCur(c)}
                className={cn('rounded-full px-3 py-1.5 text-xs font-bold transition-colors', c === cur ? 'bg-accent text-accent-ink' : 'text-muted hover:text-heading')}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>

      {websites.length > 0 && (
        <div className={cn('mt-12 grid gap-5', cols)}>
          {websites.map((p, i) => {
            const Icon = iconFor(p);
            const l = local(p);
            return (
              <motion.article
                key={p.id}
                initial={{ opacity: 0, y: 32 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-10%' }}
                transition={{ duration: 0.75, ease, delay: i * 0.08 }}
                className={cn(
                  'relative flex flex-col rounded-[26px] border bg-surface p-6 transition-transform duration-500 hover:-translate-y-1 sm:p-7',
                  p.featured ? 'border-accent shadow-[0_30px_80px_-40px_rgb(var(--accent))] ring-1 ring-accent' : 'border-line',
                )}
              >
                {p.featured && (
                  <span className="absolute -top-3 left-6 rounded-full bg-accent px-3 py-1 text-xs font-bold text-accent-ink">{P.popular}</span>
                )}
                <div className="flex items-center gap-3">
                  <span className={cn('grid h-10 w-10 place-items-center rounded-xl', p.featured ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-accent-fg')}>
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h3 className="text-xl font-extrabold tracking-[-0.02em]">{p.name}</h3>
                </div>
                <p className="mt-6 flex items-baseline gap-2">
                  <span className="text-[2.6rem] font-extrabold leading-none tracking-[-0.04em] text-heading">{money(p)}</span>
                  <span className="text-sm text-muted">{P.perMonth}</span>
                </p>
                {l.description && <p className="mt-3 text-sm leading-relaxed text-muted">{l.description}</p>}
                {l.features.length > 0 && (
                  <ul className="mt-6 grid gap-2.5 border-t border-line pt-6 text-sm">
                    {l.features.map((f) => (
                      <li key={f} className="flex gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-fg" aria-hidden />
                        <span className="min-w-0">{f}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {/* pushes every card's button to the same line */}
                <div className="flex-1" aria-hidden />
                <button
                  type="button"
                  onClick={() => choose(p)}
                  className={cn(
                    'group/b mt-8 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-bold transition-colors',
                    p.featured ? 'bg-accent text-accent-ink hover:bg-heading hover:text-bg' : 'border border-line text-heading hover:border-heading',
                  )}
                >
                  {P.getStarted}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover/b:translate-x-0.5" aria-hidden />
                </button>
              </motion.article>
            );
          })}
        </div>
      )}

      {addons.map((p, i) => {
        const Icon = iconFor(p);
        const l = local(p);
        return (
          <motion.article
            key={p.id}
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-10%' }}
            transition={{ duration: 0.7, ease, delay: 0.1 + i * 0.06 }}
            className="mt-5 grid items-center gap-5 rounded-[26px] border border-line bg-surface p-6 sm:p-7 md:grid-cols-[auto_minmax(0,1fr)_auto_auto]"
          >
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-surface-2 text-accent-fg">
              <Icon className="h-6 w-6" aria-hidden />
            </span>
            <div className="min-w-0">
              <h3 className="text-xl font-extrabold tracking-[-0.02em]">{p.name}</h3>
              {(l.description || l.features.length > 0) && (
                <p className="mt-1 text-sm leading-relaxed text-muted">{[l.description, l.features.join(' · ')].filter(Boolean).join(' ')}</p>
              )}
            </div>
            <p className="flex items-baseline gap-2 md:justify-end">
              <span className="text-[2rem] font-extrabold leading-none tracking-[-0.04em] text-heading">{money(p)}</span>
              <span className="text-sm text-muted">{P.perMonth}</span>
            </p>
            <button
              type="button"
              onClick={() => choose(p)}
              className="group/b inline-flex h-12 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-bold text-accent-ink transition-colors hover:bg-heading hover:text-bg"
            >
              {P.addOn}
              <ArrowRight className="h-4 w-4 transition-transform group-hover/b:translate-x-0.5" aria-hidden />
            </button>
          </motion.article>
        );
      })}
    </section>
  );
}
