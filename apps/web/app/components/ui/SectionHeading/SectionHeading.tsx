import styles from './SectionHeading.module.css';

interface SectionHeadingProps {
  title: string;
  subtitle?: string;
  as?: 'h1' | 'h2';
  /** Space below the heading. Use "none" when the next block brings its own padding. */
  spacing?: 'default' | 'none';
}

export function SectionHeading({
  title,
  subtitle,
  as: Tag = 'h2',
  spacing = 'default',
}: SectionHeadingProps) {
  return (
    <div className={`${styles.wrapper} ${spacing === 'none' ? styles.noSpacing : ''}`}>
      <Tag className={styles.title}>{title}</Tag>
      {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
    </div>
  );
}
