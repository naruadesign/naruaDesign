import { useMemo, useRef, useState, type SubmitEvent } from 'react';
import { contactSchema, listCountries } from '@narua/shared';
import { Button } from '~/components/ui/Button/Button';
import { Container } from '~/components/ui/Container/Container';
import { FormField } from '~/components/ui/FormField/FormField';
import { SelectField } from '~/components/ui/SelectField/SelectField';
import { Turnstile, type TurnstileHandle } from '~/components/ui/Turnstile/Turnstile';
import { api, ApiError } from '~/lib/api';
import { useIsClient } from '~/lib/useIsClient';
import { browserTimeZone, guessCountry, toLocalInputValue } from '~/lib/country';
import styles from './ContactForm.module.css';
import { PhoneField } from '~/components/ui/PhoneField/PhoneField';

type Status = 'idle' | 'sending' | 'sent' | 'error';
type FieldErrors = Partial<
  Record<
    | 'name'
    | 'email'
    | 'phoneCountry'
    | 'phone'
    | 'country'
    | 'timeZone'
    | 'preferredAt'
    | 'message',
    string
  >
>;

export function ContactForm() {
  const [status, setStatus] = useState<Status>('idle');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstile = useRef<TurnstileHandle>(null);

  // The country guess, the visitor's time zone and the earliest allowed time are only known in
  // the browser, so they stay empty until the page runs there (the pre-built page stays identical).
  const countries = useMemo(() => listCountries(), []);
  const client = useIsClient();
  const [chosenCountry, setChosenCountry] = useState<string | null>(null);
  const country = chosenCountry ?? (client ? guessCountry(countries) : '');
  const timeZone = client ? browserTimeZone() : '';

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    // The picker gives local time ("2026-10-23T15:00"); the API gets the exact moment (UTC) plus
    // the visitor's time zone, so "3 PM" is never ambiguous.
    const picked = new Date(String(values.preferredLocal ?? ''));
    const data = {
      name: values.name,
      email: values.email,
      phoneCountry: values.phoneCountry,
      phone: values.phone,
      country: values.country,
      timeZone,
      preferredAt: Number.isNaN(picked.getTime()) ? '' : picked.toISOString(),
      message: values.message,
    };

    // Same rules the API enforces, checked here first for instant feedback.
    const parsed = contactSchema.safeParse(data);
    if (!parsed.success) {
      const fieldErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof FieldErrors;
        fieldErrors[field] ??= issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setErrors({}); // the fields are valid now: clear their old messages
    if (!turnstileToken) {
      setFormError('Please wait for the verification check to finish.');
      return;
    }

    setErrors({});
    setFormError('');
    setStatus('sending');
    try {
      // "website" is a hidden honeypot field: humans leave it empty, bots fill it in.
      await api.post('/contact', { ...parsed.data, website: values.website, turnstileToken });
      setStatus('sent');
      form.reset();
      setChosenCountry(null);
    } catch (error) {
      setStatus('error');
      if (error instanceof ApiError) {
        setFormError(error.message);
        setErrors(error.fields ?? {});
      } else {
        setFormError('Something went wrong.');
      }
      // Turnstile tokens are single-use; get a fresh one for the next attempt.
      turnstile.current?.reset();
    }
  }

  return (
    <section id="contact" className={styles.section}>
      <Container size="sm">
        {status === 'sent' ? (
          <p className={styles.success} role="status">
            Thanks for reaching out! We'll get back to you within one business day.
          </p>
        ) : (
          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            <div className={styles.row}>
              <FormField
                label="Name"
                name="name"
                placeholder="Your name"
                autoComplete="name"
                required
                error={errors.name}
              />
              <FormField
                label="Email"
                name="email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                required
                error={errors.email}
              />
            </div>
            <PhoneField error={errors.phoneCountry ?? errors.phone} />
            <div className={styles.row}>
              <FormField
                label="Preferred date and time"
                name="preferredLocal"
                type="datetime-local"
                // The earliest allowed time (one hour from now) is set when the picker is used.
                onFocus={(e) => {
                  e.currentTarget.min = toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000));
                }}
                required
                hint={timeZone ? `Your time zone: ${timeZone}` : undefined}
                error={errors.preferredAt ?? errors.timeZone}
              />
              <SelectField
                label="Country"
                name="country"
                value={country}
                onChange={(e) => setChosenCountry(e.target.value)}
                options={countries.map((c) => ({ value: c.code, label: c.name }))}
                placeholder="Choose your country"
                error={errors.country}
                required
              />
            </div>
            <FormField
              label="Message"
              name="message"
              multiline
              rows={5}
              placeholder="Tell us about your project..."
              required
              error={errors.message}
            />

            <div className={styles.honeypot} aria-hidden="true">
              <label>
                Leave this empty
                <input type="text" name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>

            <Turnstile ref={turnstile} onToken={setTurnstileToken} />

            {formError && (
              <p className={styles.formError} role="alert">
                {formError}
              </p>
            )}

            <Button
              type="submit"
              size="lg"
              fullWidth
              disabled={status === 'sending'}
              className={styles.submit}
            >
              {status === 'sending' ? 'Sending…' : 'Send message'}
            </Button>
          </form>
        )}
      </Container>
    </section>
  );
}
