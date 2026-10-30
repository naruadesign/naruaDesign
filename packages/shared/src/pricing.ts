/** Yearly plans are billed as 12 months with this discount applied. */
export const YEARLY_DISCOUNT = 0.1;

export type BillingInterval = 'month' | 'year';

/** Yearly price in whole dollars, derived from the monthly price so the two can never drift apart. */
export function yearlyPrice(monthlyPrice: number): number {
  return Math.round(monthlyPrice * 12 * (1 - YEARLY_DISCOUNT));
}
