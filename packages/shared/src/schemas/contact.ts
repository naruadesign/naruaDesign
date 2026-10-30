import { z } from 'zod';
import { isCountryCode, toE164 } from '../phone';

/** True for a real IANA time zone name such as "Asia/Kolkata" or "America/New_York". */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const DAY_MS = 86_400_000;

/** Contact form payload. Validated in the browser for UX and again on the API for security. */
export const contactSchema = z
  .object({
    name: z.string().trim().min(1, 'Please enter your name').max(100),
    email: z.email('Please enter a valid email address').trim().max(254),
    phoneCountry: z.string().refine(isCountryCode, 'Please choose a country'),
    phone: z.string().trim().min(1, 'Please enter your phone number').max(30),
    /** The visitor's country (shown by name in the form), for the call request. */
    country: z.string().refine(isCountryCode, 'Please choose your country'),
    /** The visitor's IANA time zone, read from their browser, so the call time is unambiguous. */
    timeZone: z
      .string()
      .min(1, 'We could not read your time zone')
      .max(64)
      .refine(isTimeZone, 'We could not read your time zone'),
    /** When they would like to be contacted, as a UTC instant (the browser converts local time). */
    preferredAt: z.iso
      .datetime({ message: 'Please choose a date and time' })
      .refine((value) => Date.parse(value) > Date.now(), 'Please choose a time in the future')
      .refine(
        (value) => Date.parse(value) < Date.now() + 365 * DAY_MS,
        'Please choose a time within the next year',
      ),
    message: z
      .string()
      .trim()
      .min(10, 'Please write at least 10 characters')
      .max(5000, 'Please keep your message under 5000 characters'),
  })
  .transform((data, ctx) => {
    const phoneE164 = toE164(data.phoneCountry, data.phone);
    if (!phoneE164) {
      ctx.addIssue({
        code: 'custom',
        path: ['phone'],
        message: 'Please enter a valid phone number for the selected country',
      });
      return z.NEVER;
    }
    return { ...data, phoneE164 };
  });

export type ContactInput = z.input<typeof contactSchema>;
export type ContactData = z.output<typeof contactSchema>;

/** What the browser actually POSTs to /api/contact: the form fields plus anti-spam data. */
export const contactRequestSchema = z.intersection(
  contactSchema,
  z.object({
    /** Honeypot. Hidden from humans; any value means a bot filled in the form. */
    website: z.string().max(200).optional().default(''),
    /** Cloudflare Turnstile token proving a human completed the check. */
    turnstileToken: z.string().min(1, 'Please complete the verification check').max(2048),
  }),
);

export type ContactRequest = z.input<typeof contactRequestSchema>;
