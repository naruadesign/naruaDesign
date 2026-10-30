import { describe, expect, it } from 'vitest';
import { formatPrice } from './format';

describe('formatPrice', () => {
  it('shortens thousands like the original site', () => {
    expect(formatPrice(1900)).toBe('$1.9k');
    expect(formatPrice(4900)).toBe('$4.9k');
    expect(formatPrice(20520)).toBe('$20.5k');
    expect(formatPrice(52920)).toBe('$52.9k');
  });

  it('leaves small amounts as-is', () => {
    expect(formatPrice(500)).toBe('$500');
  });
});
