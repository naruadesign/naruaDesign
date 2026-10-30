import type { PublicTaskFile } from '@narua/shared';
import styles from './AttachmentList.module.css';

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Non-image attachments, each as a download link. */
export function AttachmentList({ files }: { files: PublicTaskFile[] }) {
  if (!files.length) return null;
  return (
    <ul className={styles.list}>
      {files.map((file) => (
        <li key={file.id} className={styles.item}>
          <a href={file.downloadUrl} download={file.originalName}>
            {file.originalName}
          </a>
          <span className={styles.size}>{formatSize(file.sizeBytes)}</span>
        </li>
      ))}
    </ul>
  );
}
