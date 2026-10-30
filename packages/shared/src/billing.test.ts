import { describe, expect, it } from 'vitest';
import { hasPaidAccess, lookupKeyFor, PRICE_LOOKUP_KEYS } from './billing';

const future = new Date(Date.now() + 86_400_000);
const past = new Date(Date.now() - 1000);
const sub = (status: string, currentPeriodEnd = future, firstPaidAt: Date | null = past) => ({
  status,
  currentPeriodEnd,
  firstPaidAt,
});

describe('billing rules', () => {
  it('gives access during the free trial', () => {
    expect(hasPaidAccess(sub('trialing', future, null))).toBe(true);
  });

  it('keeps access while a renewal is retried, for customers who paid before', () => {
    expect(hasPaidAccess(sub('past_due'))).toBe(true);
  });

  it('removes access at once if the first charge after the trial fails', () => {
    expect(hasPaidAccess(sub('past_due', future, null))).toBe(false);
  });

  it('keeps access until the end of a cancelled period', () => {
    expect(hasPaidAccess(sub('active'))).toBe(true);
    expect(hasPaidAccess(sub('active', past))).toBe(false);
  });

  it('removes access once Stripe ends the subscription', () => {
    expect(hasPaidAccess(sub('canceled'))).toBe(false);
    expect(hasPaidAccess(sub('unpaid'))).toBe(false);
    expect(hasPaidAccess(sub('incomplete'))).toBe(false);
  });

  it('builds lookup keys that exist', () => {
    expect(lookupKeyFor('pro', 'year')).toBe('pro_yearly');
    expect(PRICE_LOOKUP_KEYS[lookupKeyFor('enterprise', 'month')]).toEqual({
      plan: 'enterprise',
      interval: 'month',
    });
  });
});
