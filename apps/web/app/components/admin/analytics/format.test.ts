import { describe, expect, it } from 'vitest';
import {
  change,
  countryName,
  flag,
  formatCount,
  formatDuration,
  formatHour,
  formatPercent,
  languageName,
  longDay,
  niceMax,
  shortDay,
} from './format';

describe('analytics formatting', () => {
  it('shows small counts in full and big ones compactly', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(1284)).toBe('1,284');
    expect(formatCount(12_900)).toBe('12.9K');
    expect(formatCount(2_500_000)).toBe('2.5M');
  });

  it('shows percentages and durations', () => {
    expect(formatPercent(0.4375)).toBe('44%');
    expect(formatPercent(1)).toBe('100%');
    expect(formatDuration(0)).toBe('–');
    expect(formatDuration(4)).toBe('4s');
    expect(formatDuration(95)).toBe('1m 35s');
    expect(formatDuration(120)).toBe('2m');
  });

  it('compares with the period before, in words as well as arrows', () => {
    expect(change(120, 100)).toEqual({ text: '▲ 20%', direction: 'up' });
    expect(change(75, 100)).toEqual({ text: '▼ 25%', direction: 'down' });
    expect(change(100, 100)).toEqual({ text: '● same', direction: 'same' });
    expect(change(5, 0)).toEqual({ text: 'new', direction: 'new' });
    expect(change(0, 0)).toEqual({ text: '● same', direction: 'same' });
  });

  it('rounds the top of a chart axis to a clean number', () => {
    expect(niceMax(0)).toBe(5);
    expect(niceMax(3)).toBe(5);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(13)).toBe(20);
    expect(niceMax(21)).toBe(25);
    expect(niceMax(130)).toBe(200);
    expect(niceMax(1000)).toBe(1000);
  });

  it('names countries, flags and languages, and copes with unknown values', () => {
    expect(countryName('US')).toBe('United States');
    expect(countryName('FR')).toBe('France');
    expect(countryName(null)).toBe('Unknown');
    expect(countryName('??')).toBe('Unknown');
    expect(flag('US')).toBe('🇺🇸');
    expect(flag(null)).toBe('🌐');
    expect(flag('??')).toBe('🌐');
    expect(languageName('en')).toBe('English');
    expect(languageName('Unknown')).toBe('Unknown');
  });

  it('shows hours and days as people say them', () => {
    expect(formatHour(0)).toBe('12 am');
    expect(formatHour(9)).toBe('9 am');
    expect(formatHour(12)).toBe('12 pm');
    expect(formatHour(23)).toBe('11 pm');
    expect(shortDay('2026-10-14')).toBe('Oct 14');
    expect(longDay('2026-10-14')).toBe('Wed, Oct 14, 2026');
  });
});
