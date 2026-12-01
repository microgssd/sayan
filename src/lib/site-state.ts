import type { SiteStatus } from './types';

const DAY = 86_400_000;

export type SiteState = {
  status: SiteStatus;
  daysUntilDue: number; // negative = overdue, positive = days until due
  dueAt: Date | null; // next due date with amount > 0
  amountDue: number;
  overduePeriods: string[];
  isOverdue: boolean;
  graceDays: number;
  graceUntil: Date | null;
  lateDays: number;
  suspendOn: Date | null;
};

/**
 * Site status logic:
 * - Default: NO GRACE PERIOD (graceDays = 0) → immediate suspension when overdue
 * - Emergency: admin can set graceDays > 0 or graceUntil for exceptional cases
 * - Active: no overdue payments, or overdue but within grace period
 * - Suspended: overdue past grace period, OR admin override 'suspend'
 * - Payment recorded → syncSite() → status recalculated instantly
 *
 * Alerts: Client sees "Payment due in X days" starting 7 days before due date
 */
export function deriveSiteState(opts: {
  periods: { period: string; dueDate: string; remaining: number }[];
  graceDays?: number;
  graceUntil?: Date | null;
  override?: 'none' | 'suspend';
  now?: Date;
}): SiteState {
  const now = opts.now ?? new Date();
  const graceDays = opts.graceDays ?? 0; // DEFAULT 0 = no grace period
  const graceUntil = opts.graceUntil ?? null;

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

  // Grace period calculation (for emergency use)
  let suspendOn = dueAt ? new Date(dueAt.getTime() + graceDays * DAY) : null;
  if (suspendOn && graceUntil && graceUntil > suspendOn) suspendOn = graceUntil;
  const lateDays = dueAt && isOverdue ? Math.max(1, Math.floor((now.getTime() - dueAt.getTime()) / DAY) + 1) : 0;

  // Status logic
  let status: SiteStatus = 'active';
  if (opts.override === 'suspend') {
    status = 'suspended';
  } else if (isOverdue) {
    // If grace period is configured and we're within it, stay active
    if (graceDays > 0 && suspendOn && now < suspendOn) {
      status = 'active'; // still in grace period
    } else {
      status = 'suspended'; // overdue past grace (or no grace)
    }
  }

  return {
    status,
    daysUntilDue,
    dueAt,
    amountDue,
    overduePeriods: overdue.map((p) => p.period),
    isOverdue,
    graceDays,
    graceUntil,
    lateDays,
    suspendOn,
  };
}
