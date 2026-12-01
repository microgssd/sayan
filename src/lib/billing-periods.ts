import { round2 } from './currency';
import { dueDateOf, monthKey, monthLabel, monthsBetween, priceFor } from './periods';
import type { PeriodRow } from './types';

/** Every billed month of a subscription with what's paid, what's left and whether it's overdue. Newest first. */
export function buildPeriods(s: any, payments: any[], now = new Date()): PeriodRow[] {
  const thisMonth = monthKey(now);
  const last = s.endMonth && s.endMonth < thisMonth ? s.endMonth : thisMonth;
  const months = s.startMonth <= last ? monthsBetween(s.startMonth, last) : [];
  const mine = payments.filter((p) => String(p.subscription) === String(s._id));
  return months
    .map((period) => {
      const ps = mine.filter((p) => p.period === period);
      const paid = round2(ps.reduce((t, p) => t + p.amountInProjectCurrency, 0));
      const price = priceFor(s, period);
      const remaining = round2(Math.max(price - paid, 0));
      const due = dueDateOf(period, s.dueDay);
      const status: PeriodRow['status'] = remaining <= 0.009 ? 'paid' : paid > 0 ? 'partial' : now > due ? 'overdue' : 'due';
      return { period, label: monthLabel(period), dueDate: due.toISOString(), price, paid, remaining, status, paymentIds: ps.map((p) => String(p._id)) };
    })
    .reverse();
}

