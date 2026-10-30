import type { PublicTaskUpdate } from '@narua/shared';
import { AttachmentList } from '~/components/ui/AttachmentList/AttachmentList';
import { ImageGallery } from '~/components/ui/ImageGallery/ImageGallery';
import styles from './Timeline.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface TimelineProps {
  updates: PublicTaskUpdate[];
  /** Admin view: mark internal notes. (Clients never receive them from the API.) */
  showInternal?: boolean;
  /** Show titles (Update, Links, Attachments) above each part: the History view. */
  titled?: boolean;
}

/** Newest-first list of updates on a task. */
export function Timeline({ updates, showInternal, titled }: TimelineProps) {
  if (!updates.length) return <p className={styles.empty}>No updates yet.</p>;
  return (
    <ol className={styles.list}>
      {updates.map((u) => (
        <li key={u.id} className={`${styles.item} ${u.internal ? styles.internal : ''}`}>
          <div className={styles.meta}>
            <span className={styles.author}>{u.authorName}</span>
            <time dateTime={u.createdAt}>{dateFormat.format(new Date(u.createdAt))}</time>
            {showInternal && u.internal && <span className={styles.tag}>Internal</span>}
          </div>
          {titled && <h4 className={styles.part}>Update</h4>}
          <p className={styles.body}>{u.body}</p>
          {(u.images.length > 0 || u.files.length > 0) && (
            <div className={styles.attachments}>
              {titled && <h4 className={styles.part}>Attachments</h4>}
              <ImageGallery images={u.images} downloadable />
              <AttachmentList files={u.files} />
            </div>
          )}
          {titled && u.links.length > 0 && <h4 className={styles.part}>Links</h4>}
          {u.links.length > 0 && (
            <ul className={styles.links}>
              {u.links.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer nofollow">
                    {l.label} ↗
                  </a>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}
