import styles from './RichContent.module.css';

/**
 * Shows rich text written in the admin editor. The HTML was sanitized by the API before it
 * was saved (scripts, event handlers and unsafe links removed), so it is safe to render.
 */
export function RichContent({ html }: { html: string }) {
  if (!html.trim()) return null;
  return <div className={styles.content} dangerouslySetInnerHTML={{ __html: html }} />;
}
