import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import styles from './FormField.module.css';

interface BaseProps {
  label: string;
  name: string;
  error?: string;
  /** Helper text under the field, e.g. password rules. */
  hint?: string;
}

type InputProps = BaseProps & {
  multiline?: false;
  /** Element shown inside the right edge of the input, e.g. a show-password button. */
  trailing?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>;
type TextareaProps = BaseProps & { multiline: true } & TextareaHTMLAttributes<HTMLTextAreaElement>;

/** Label + input (or textarea) + accessible hint and error message. */
export function FormField(props: InputProps | TextareaProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const { label, error, hint } = props;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;
  const a11y = { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy };

  let control;
  if (props.multiline) {
    const { label: _l, error: _e, hint: _h, multiline: _m, className = '', ...rest } = props;
    control = (
      <textarea
        {...rest}
        {...a11y}
        className={`${styles.control} ${styles.textarea} ${className}`}
      />
    );
  } else {
    const {
      label: _l,
      error: _e,
      hint: _h,
      multiline: _m,
      trailing,
      className = '',
      ...rest
    } = props;
    control = (
      <div className={styles.inputWrap}>
        <input
          {...rest}
          {...a11y}
          className={`${styles.control} ${trailing ? styles.withTrailing : ''} ${className}`}
        />
        {trailing && <div className={styles.trailing}>{trailing}</div>}
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {control}
      {hint && !error && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
