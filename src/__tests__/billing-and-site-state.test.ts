import { describe, expect, it } from 'vitest';
import { buildPeriods } from '../lib/billing-periods';
import { deriveSiteState } from '../lib/site-state';

describe('subscription billing periods', () => {
  const subscription = {
    _id: 'sub-1',
    startMonth: '2026-11',
    endMonth: null,
    dueDay: 5,
    amount: 125,
    priceHistory: [],
  };

  it('creates an unpaid period automatically for the current billing month', () => {
    const periods = buildPeriods(subscription, [], new Date('2026-11-06T12:00:00.000Z'));
    expect(periods).toHaveLength(1);
    expect(periods[0]).toMatchObject({ period: '2026-11', price: 125, paid: 0, remaining: 125, status: 'overdue' });
  });

  it('marks a period paid from an administrator-recorded payment', () => {
    const payment = {
      _id: 'payment-1',
      subscription: 'sub-1',
      period: '2026-11',
      amountInProjectCurrency: 125,
    };
    const periods = buildPeriods(subscription, [payment], new Date('2026-11-06T12:00:00.000Z'));
    expect(periods[0]).toMatchObject({ paid: 125, remaining: 0, status: 'paid' });
  });
});

describe('manual website suspension', () => {
  const overduePeriod = [{ period: '2026-10', dueDate: '2026-10-05T23:59:59.000Z', remaining: 125 }];
  const now = new Date('2026-11-06T12:00:00.000Z');

  it('does not suspend a website automatically when a subscription is overdue', () => {
    const state = deriveSiteState({ periods: overduePeriod, override: 'none', now });
    expect(state.status).toBe('active');
    expect(state.isOverdue).toBe(true);
    expect(state.amountDue).toBe(125);
  });

  it('suspends a website when the administrator manually suspends it', () => {
    const state = deriveSiteState({ periods: overduePeriod, override: 'suspend', now });
    expect(state.status).toBe('suspended');
  });

  it('restores a manually suspended website when the override is cleared, even if unpaid', () => {
    const state = deriveSiteState({ periods: overduePeriod, override: 'none', now });
    expect(state.status).toBe('active');
  });
});
