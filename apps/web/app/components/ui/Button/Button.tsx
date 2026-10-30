import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './Button.module.css';

type Variant = 'primary' | 'secondary' | 'danger' | 'dark' | 'glass' | 'inverse';
type Size = 'sm' | 'md' | 'lg';

interface CommonProps {
  children: ReactNode;
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
  className?: string;
}

function classes({ variant = 'primary', size = 'md', fullWidth, className = '' }: CommonProps) {
  return [styles.button, styles[variant], styles[size], fullWidth && styles.fullWidth, className]
    .filter(Boolean)
    .join(' ');
}

export function Button({
  children,
  variant,
  size,
  fullWidth,
  className,
  type = 'button',
  ...rest
}: CommonProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={classes({ children, variant, size, fullWidth, className })}
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * Looks like a button, navigates like a link. External URLs open safely in a new tab;
 * `download` links (e.g. API file exports) bypass the client-side router.
 */
export function ButtonLink({
  href,
  download,
  ...props
}: CommonProps & { href: string; download?: boolean }) {
  const className = classes(props);
  if (download) {
    return (
      <a href={href} className={className} download>
        {props.children}
      </a>
    );
  }
  if (/^https?:\/\//.test(href)) {
    return (
      <a href={href} className={className} target="_blank" rel="noopener noreferrer">
        {props.children}
      </a>
    );
  }
  return (
    <Link to={href} className={className}>
      {props.children}
    </Link>
  );
}
