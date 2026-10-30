/** Number, date and place formatting for the analytics dashboard. */

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('en-US');

/** 1,284 for small numbers, 12.9K from ten thousand up. */
export const formatCount = (n: number) => (n >= 10_000 ? compact.format(n) : full.format(n));

/** 0.4375 → "44%". */
export const formatPercent = (ratio: number) => `${Math.round(ratio * 100)}%`;

/** 95 → "1m 35s", 4 → "4s", 0 → "–". */
export function formatDuration(seconds: number): string {
  if (!seconds) return '–';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m === 0) return `${s}s`;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

export interface Change {
  /** "▲ 12%", "▼ 5%", "● same" or "new". */
  text: string;
  direction: 'up' | 'down' | 'same' | 'new';
}

/** How a number moved against the period before. */
export function change(current: number, previous: number): Change {
  if (previous === 0)
    return current === 0
      ? { text: '● same', direction: 'same' }
      : { text: 'new', direction: 'new' };
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return { text: '● same', direction: 'same' };
  return pct > 0
    ? { text: `▲ ${pct}%`, direction: 'up' }
    : { text: `▼ ${Math.abs(pct)}%`, direction: 'down' };
}

/** Largest "round" number at or above the value, for the top of a chart axis. */
export function niceMax(value: number): number {
  if (value <= 5) return 5;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (value <= step * power) return step * power;
  }
  return 10 * power;
}

const regions = new Intl.DisplayNames(['en'], { type: 'region' });
const languages = new Intl.DisplayNames(['en'], { type: 'language' });

/** "US" → "United States"; unknown → "Unknown". */
export function countryName(code: string | null): string {
  if (!code || code === '??') return 'Unknown';
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

/** "US" → 🇺🇸 (regional-indicator letters; shows as letters where flags are not drawn). */
export function flag(code: string | null): string {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return '🌐';
  return String.fromCodePoint(
    ...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
}

/** "en" → "English"; unknown tags stay as they are. */
export function languageName(code: string): string {
  if (code === 'Unknown') return code;
  try {
    return languages.of(code) ?? code;
  } catch {
    return code;
  }
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** 0 → "12 am", 13 → "1 pm". */
export const formatHour = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;

/** "2026-10-14" → "Oct 14" (read as a plain calendar date: no time zone shift). */
export function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** "2026-10-14" → "Wed, Oct 14, 2026". */
export function longDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d)).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Readable name for the first-touch channel: "google" stays, empty becomes "Direct". */
export const channelName = (source: string) => source || 'Direct';
