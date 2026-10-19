---
name: contact-form
description: Change the public "Get in touch" contact / call-request form (fields, validation, time zone handling, the email to the team, the admin inbox display). Use for any requirement about the contact form or contact messages.
---

# Contact form (call request)

Owner decisions (2026-10-16; do not re-ask): Subject removed; **Preferred date and time** required (future, within a year); **Country** by name, required; the browser's time zone is read and shown; the email shows the visitor's local time and UTC.

Where things live:

- **Rules (single source):** `packages/shared/src/schemas/contact.ts` (`contactSchema`, `contactRequestSchema`, `isTimeZone`). The browser validates for instant feedback, the API validates again.
- **Web:** `components/sections/ContactForm/ContactForm.tsx` (used on the home page and `/contact`), `lib/country.ts` (`guessCountry`, `browserTimeZone`, `toLocalInputValue`), `lib/useIsClient.ts` (browser-only values without hydration mismatches), `components/ui/SelectField`, `PhoneField`. The picker gives local time; the form sends `preferredAt` as a UTC ISO string plus `timeZone`. The `min` of the picker is set on focus (a render must not call `Date.now()`).
- **API:** `modules/contact/` (`contact.service.ts` saves first, then emails; `contact.email.ts` builds "New call request from …" with `describePreferredTime`; `contact.repository.ts`), table `contact_messages` (`country`, `time_zone`, `preferred_at`; the old `subject` column stays for old rows).
- **Admin:** `routes/admin/messages.tsx` (title "Call request: <time in their zone>", country, phone, UTC time), `admin.service.ts` `listMessages`, type `AdminContactMessage`.

Rules: never trust the browser's time: the API re-checks it is in the future and within a year; a time without its zone is ambiguous, so `timeZone` is required; keep the honeypot, Turnstile and rate limit (5 / 15 min) in `contact.routes.ts`.

Tests: `packages/shared/src/schemas/contact.test.ts`, `apps/api/src/modules/contact/contact.test.ts`, the inbox test in `admin.db.test.ts`, `e2e/contact.spec.ts` (fields and validation; the real send needs Cloudflare's bot check). Then run `document-feature` and `verify-all`.
