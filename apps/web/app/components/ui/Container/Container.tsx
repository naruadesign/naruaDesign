import type { ReactNode } from 'react';
import styles from './Container.module.css';

interface ContainerProps {
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/** Centers content with the site's standard max width and side padding. */
export function Container({ children, size = 'lg', className = '' }: ContainerProps) {
  return <div className={`${styles.container} ${styles[size]} ${className}`}>{children}</div>;
}
