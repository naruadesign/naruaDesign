import { describe, expect, it } from 'vitest';
import { formatNational, formatPhone, listCountries, toE164 } from './phone';

describe('phone helpers', () => {
  it('lists every country with a calling code and flag', () => {
    const countries = listCountries();
    expect(countries.length).toBeGreaterThan(200);
    expect(countries.find((c) => c.code === 'IN')).toMatchObject({
      callingCode: '+91',
      name: 'India',
    });
  });

  it('converts national numbers to E.164', () => {
    expect(toE164('IN', '98765 43210')).toBe('+919876543210');
    expect(toE164('US', '415-555-2671')).toBe('+14155552671');
    expect(toE164('US', '555')).toBeNull();
  });

  it('formats E.164 for display and editing', () => {
    expect(formatPhone('+14155552671')).toBe('+1 415 555 2671');
    expect(formatNational('+14155552671')).toBe('(415) 555-2671');
    expect(toE164('US', formatNational('+14155552671'))).toBe('+14155552671');
  });
});
