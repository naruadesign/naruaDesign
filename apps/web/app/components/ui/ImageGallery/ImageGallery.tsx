import type { PublicTaskImage } from '@narua/shared';
import styles from './ImageGallery.module.css';

interface ImageGalleryProps {
  images: PublicTaskImage[];
  /** When given, each image gets a remove button. */
  onRemove?: (image: PublicTaskImage) => void;
  /** Shows a Download link under each picture (it also opens full-size when clicked). */
  downloadable?: boolean;
}

/** Thumbnail grid; clicking opens the full-size image in a new tab. */
export function ImageGallery({ images, onRemove, downloadable }: ImageGalleryProps) {
  if (!images.length) return null;
  return (
    <ul className={styles.grid}>
      {images.map((img) => (
        <li key={img.id} className={styles.cell}>
          <div className={styles.item}>
            <a
              href={img.fullUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={img.originalName}
            >
              <img
                src={img.thumbUrl}
                alt={img.originalName}
                loading="lazy"
                width={img.width}
                height={img.height}
              />
            </a>
            {onRemove && (
              <button
                type="button"
                className={styles.remove}
                aria-label={`Remove ${img.originalName}`}
                onClick={() => onRemove(img)}
              >
                ×
              </button>
            )}
          </div>
          {downloadable && (
            <a
              className={styles.download}
              href={img.fullUrl}
              download={img.originalName}
              aria-label={`Download ${img.originalName}`}
            >
              Download
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
