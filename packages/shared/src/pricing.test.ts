import { describe, expect, it } from 'vitest';
import { yearlyPrice } from './pricing';

describe('yearlyPrice', () => {
  it('applies a 10% discount to 12 months', () => {
    expect(yearlyPrice(1900)).toBe(20520);
    expect(yearlyPrice(4900)).toBe(52920);
  });

  it('keeps free plans free', () => {
    expect(yearlyPrice(0)).toBe(0);
  });
});
