import type { ReactNode } from 'react';
import { Container } from '~/components/ui/Container/Container';
import styles from './PageShell.module.css';

/** Standard padding + width for simple text pages (About, legal, etc.). */
export function PageShell({ children }: { children: ReactNode }) {
  return (
    <Container size="md" className={styles.page}>
      {children}
    </Container>
  );
}
