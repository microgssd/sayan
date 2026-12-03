import { connectDB } from './db';
import { Subscription } from './models/Subscription';
import { Payment } from './models/Payment';
import { round2 } from './currency';
import { monthKey } from './periods';
import { buildPeriods } from './billing-periods';
export { buildPeriods };
import { Plan } from './models/Plan';
import { Project } from './models/Project';
import './models/User';
import { deriveSiteState } from './site-state';
import { CURRENCIES } from './currency';
import type { ClientLite, PeriodRow, PlanRow, SubscriptionRow, WaasInfo } from './types';

export function planRow(p: any): PlanRow {
  const prices: PlanRow['prices'] = {};
  for (const c of CURRENCIES) if (typeof p.prices?.[c] === 'number' && p.prices[c] > 0) prices[c] = p.prices[c];
  return {
    id: String(p._id),
    name: p.name,
    description: p.description ?? '',
    features: p.features ?? [],
    prices,
    active: p.active !== false,
    showOnSite: !!p.showOnSite,
    featured: !!p.featured,
    group: p.group === 'addon' ? 'addon' : 'website',
    translations: p.translations ?? {},
  };
}

export function waasInfo(s: any, periods: PeriodRow[], plan: PlanRow | null, projectName: string, now = new Date()): WaasInfo {
  const st = deriveSiteState({
    periods,
    override: s.siteOverride ?? 'none',
    now,
  });
  return {
    enabled: !!s.waas,
    plan,
    projectId: s.project ? String(s.project) : null,
    projectName,
    siteUrl: s.siteUrl ?? '',
    siteStatus: s.waas && s.status === 'active' ? st.status : 'active',
    override: s.siteOverride ?? 'none',
    maintenanceMessage: s.maintenanceMessage ?? '',
    displayName: s.displayName ?? '',
    amountDue: st.amountDue,
    siteKey: s.siteKey ?? '',
  };
}


/** Subscriptions with the status of every billed month. */
export async function loadSubscriptions(opts: { clientId?: string } = {}): Promise<SubscriptionRow[]> {
  await connectDB();
  const subs: any[] = await Subscription.find(opts.clientId ? { client: opts.clientId } : {})
    .populate('client', 'name email company')
    .sort({ status: 1, createdAt: -1 })
    .lean();
  const payments: any[] = await Payment.find({ subscription: { $in: subs.map((s) => s._id) } }).lean();
  const now = new Date();
  const thisMonth = monthKey(now);

  const planDocs: any[] = await Plan.find({ _id: { $in: subs.map((s) => s.plan).filter(Boolean) } }).lean();
  const projectDocs: any[] = await Project.find({ _id: { $in: subs.map((s) => s.project).filter(Boolean) } }).select('name').lean();

  return subs.map((s) => {
    const periods = buildPeriods(s, payments, now);
    const client: ClientLite | null = s.client?._id
      ? { id: String(s.client._id), name: s.client.name, email: s.client.email, company: s.client.company ?? '' }
      : null;
    const paid = round2(periods.reduce((t, p) => t + p.paid, 0));
    const billed = round2(periods.reduce((t, p) => t + p.price, 0));
    return {
      id: String(s._id),
      name: s.name,
      description: s.description ?? '',
      amount: s.amount,
      currency: s.currency,
      dueDay: s.dueDay,
      startMonth: s.startMonth,
      endMonth: s.endMonth ?? null,
      status: s.status,
      translations: s.translations ?? {},
      client,
      waas: waasInfo(
        s,
        periods,
        s.plan ? (planDocs.find((p) => String(p._id) === String(s.plan)) ? planRow(planDocs.find((p) => String(p._id) === String(s.plan))) : null) : null,
        projectDocs.find((p) => String(p._id) === String(s.project))?.name ?? '',
        now,
      ),
      periods,
      current: periods.find((p) => p.period === thisMonth) ?? null,
      billed,
      paid,
      pending: round2(periods.reduce((t, p) => t + p.remaining, 0)),
      unpaidCount: periods.filter((p) => p.status !== 'paid').length,
    };
  });
}
