import { useState, type ChangeEvent, type InputHTMLAttributes } from 'react';
import { PASSWORD_RULES } from '@narua/shared';
import { FormField } from '~/components/ui/FormField/FormField';
import styles from './PasswordField.module.css';

interface PasswordFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  /** "new-password" for sign-up/reset (lets password managers suggest one), else "current-password". */
  autoComplete: 'new-password' | 'current-password';
  /** Lists the password rules under the field and ticks each one as the visitor types. */
  showRules?: boolean;
}

export function PasswordField({ showRules, onChange, ...props }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState('');

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    setValue(event.target.value);
    onChange?.(event);
  }

  return (
    <div>
      <FormField
        {...props}
        onChange={handleChange}
        type={visible ? 'text' : 'password'}
        spellCheck={false}
        trailing={
          <button
            type="button"
            className={styles.toggle}
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
          >
            {visible ? 'Hide' : 'Show'}
          </button>
        }
      />
      {showRules && (
        <ul className={styles.rules} aria-label="Password rules">
          {PASSWORD_RULES.map((rule) => {
            const met = rule.test(value);
            return (
              <li key={rule.id} className={met ? styles.met : styles.unmet}>
                <span aria-hidden="true">{met ? '✓' : '○'}</span> {rule.label}
                <span className={styles.srOnly}>{met ? ' (done)' : ' (not yet)'}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
