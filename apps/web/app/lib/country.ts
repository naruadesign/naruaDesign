import type { Country } from '@narua/shared';

/** Best guess at the visitor's country from the browser language ("en-IN" -> "IN"). */
export function guessCountry(countries: Country[]): string {
  if (typeof navigator === 'undefined') return 'US';
  const region = navigator.language.split('-')[1]?.toUpperCase();
  return countries.some((c) => c.code === region) ? (region as string) : 'US';
}

/** The visitor's IANA time zone from the browser, e.g. "Asia/Kolkata" (empty if unknown). */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    return '';
  }
}

/** A date for an `<input type="datetime-local">`: "2026-10-23T15:00" in the visitor's local time. */
export function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
