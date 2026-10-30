import { listCountries } from '@narua/shared';
import { useId, useMemo, useState } from 'react';
import { guessCountry } from '~/lib/country';
import styles from './PhoneField.module.css';

interface PhoneFieldProps {
  countryName?: string;
  phoneName?: string;
  defaultCountry?: string;
  defaultPhone?: string;
  error?: string;
}

/** Country calling-code dropdown (every country) + phone number input. */
export function PhoneField({
  countryName = 'phoneCountry',
  phoneName = 'phone',
  defaultCountry,
  defaultPhone,
  error,
}: PhoneFieldProps) {
  const id = useId();
  const countries = useMemo(() => listCountries(), []);
  const [country, setCountry] = useState(() => defaultCountry ?? guessCountry(countries));
  const selected = countries.find((c) => c.code === country);

  return (
    <div>
      <label htmlFor={`${id}-phone`} className={styles.label}>
        Phone number
      </label>
      <div className={styles.row}>
        {/* A real <select> (keyboard and screen-reader friendly) sits invisibly on top of a
            compact "🇮🇳 +91" label, so the closed dropdown stays narrow. */}
        <div className={styles.country}>
          <span className={styles.countryLabel} aria-hidden="true">
            {selected?.flag} {selected?.callingCode}
          </span>
          <select
            name={countryName}
            aria-label="Country calling code"
            className={styles.select}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            autoComplete="tel-country-code"
          >
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.callingCode})
              </option>
            ))}
          </select>
        </div>
        <input
          id={`${id}-phone`}
          name={phoneName}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          defaultValue={defaultPhone}
          placeholder="Phone number"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={styles.input}
        />
      </div>
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
