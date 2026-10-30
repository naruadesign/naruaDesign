import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js';

export type { CountryCode };

export interface Country {
  code: CountryCode;
  name: string;
  callingCode: string;
  flag: string;
}

const countryCodes = new Set<string>(getCountries());

export function isCountryCode(value: string): value is CountryCode {
  return countryCodes.has(value);
}

/** "US" -> "🇺🇸" */
function flagEmoji(code: string): string {
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** Every country libphonenumber knows, sorted by English name, for the dropdown. */
export function listCountries(locale = 'en'): Country[] {
  const names = new Intl.DisplayNames([locale], { type: 'region' });
  return getCountries()
    .map((code) => ({
      code,
      name: names.of(code) ?? code,
      callingCode: `+${getCountryCallingCode(code)}`,
      flag: flagEmoji(code),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Validates a phone number for the selected country and returns it in E.164 format
 * (e.g. "+14155552671"), or null if it isn't a valid number for that country.
 */
export function toE164(country: string, phone: string): string | null {
  if (!isCountryCode(country)) return null;
  const parsed = parsePhoneNumberFromString(phone, country);
  if (!parsed || !parsed.isValid()) return null;
  // A number typed with a different international prefix must still match the chosen country.
  if (parsed.country && parsed.country !== country) return null;
  return parsed.number;
}

/** "+14155552671" -> "+1 415 555 2671" */
export function formatPhone(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}

/** "+919876543210" -> "098765 43210": the number as people type it locally, for editing. */
export function formatNational(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatNational() ?? e164;
}
