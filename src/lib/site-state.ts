import type { SiteStatus } from './types';

const DAY = 86_400_000;

export type SiteState = {
  status: SiteStatus;
  daysUntilDue: number; // negative = overdue, positive = days until due
  dueAt: Date | null; // next due date with amount > 0
  amountDue: number;
  overduePeriods: string[];
  isOverdue: boolean;
  lateDays: number;
};

/**
 * Site status logic:
 * - Website availability is controlled manually by an administrator.
 * - An overdue subscription balance does not automatically suspend a website.
 * - The admin's explicit suspend/restore action is the only status override.
 */
export function deriveSiteState(opts: {
  periods: { period: string; dueDate: string; remaining: number }[];
  override?: 'none' | 'suspend';
  now?: Date;
}): SiteState {
  const now = opts.now ?? new Date();

  // Find all periods with remaining balance
  const unpaid = opts.periods
    .filter((p) => p.remaining > 0.009)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const amountDue = Math.round(unpaid.reduce((t, p) => t + p.remaining, 0) * 100) / 100;

  // Next due date that has remaining balance
  const nextDue = unpaid.find((p) => new Date(p.dueDate) >= now);
  const overdue = unpaid.filter((p) => new Date(p.dueDate) < now);
  const dueAt = nextDue ? new Date(nextDue.dueDate) : (overdue[0] ? new Date(overdue[0].dueDate) : null);

  const daysUntilDue = dueAt ? Math.ceil((dueAt.getTime() - now.getTime()) / DAY) : 0;
  const isOverdue = overdue.length > 0;
  const firstOverdue = overdue[0] ? new Date(overdue[0].dueDate) : null;
  const lateDays = firstOverdue ? Math.max(1, Math.floor((now.getTime() - firstOverdue.getTime()) / DAY) + 1) : 0;

  // Suspension is deliberately manual and independent of subscription payment status.
  const status: SiteStatus = opts.override === 'suspend' ? 'suspended' : 'active';

  return {
    status,
    daysUntilDue,
    dueAt,
    amountDue,
    overduePeriods: overdue.map((p) => p.period),
    isOverdue,
    lateDays,
  };
}
