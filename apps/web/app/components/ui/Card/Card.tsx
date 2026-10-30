import type { ReactNode } from 'react';
import styles from './Card.module.css';

interface CardProps {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
  /** "danger" outlines destructive sections like account deletion. */
  tone?: 'default' | 'danger';
}

/** A bordered panel with an optional heading, used for dashboard and settings sections. */
export function Card({ title, description, children, tone = 'default' }: CardProps) {
  return (
    <section className={`${styles.card} ${tone === 'danger' ? styles.danger : ''}`}>
      {title && <h2 className={styles.title}>{title}</h2>}
      {description && <p className={styles.description}>{description}</p>}
      <div className={styles.body}>{children}</div>
    </section>
  );
}
