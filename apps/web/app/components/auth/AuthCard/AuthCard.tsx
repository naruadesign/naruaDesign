import type { ReactNode } from 'react';
import { Container } from '~/components/ui/Container/Container';
import styles from './AuthCard.module.css';

interface AuthCardProps {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  /** Links under the card, e.g. "Already have an account? Sign in". */
  footer?: ReactNode;
}

/** Centered card used by every sign-in / sign-up / reset page. */
export function AuthCard({ title, subtitle, children, footer }: AuthCardProps) {
  return (
    <Container size="sm" className={styles.page}>
      <div className={styles.card}>
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        <div className={styles.body}>{children}</div>
      </div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </Container>
  );
}
