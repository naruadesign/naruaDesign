import { useState, type ChangeEvent, type DragEvent } from 'react';
import styles from './FileDropzone.module.css';

interface FileDropzoneProps {
  id: string;
  /** Value for the file input's `accept`, e.g. ".pdf,.zip". */
  accept: string;
  onFiles: (files: File[]) => void;
  title?: string;
  hint?: string;
  disabled?: boolean;
}

/**
 * Drag files onto the box, or click anywhere on it to browse. The whole box is a <label> for a
 * (visually hidden, still keyboard-focusable) file input, so clicking, Enter and Space all work.
 */
export function FileDropzone({
  id,
  accept,
  onFiles,
  title = 'Drag & drop files here, or click to browse',
  hint,
  disabled,
}: FileDropzoneProps) {
  const [dragging, setDragging] = useState(false);

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    onFiles(Array.from(event.target.files ?? []));
    event.target.value = ''; // lets the same file be chosen again after removing it
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (!disabled) onFiles(Array.from(event.dataTransfer.files));
  }

  return (
    <label
      htmlFor={id}
      className={`${styles.zone} ${dragging ? styles.dragging : ''} ${disabled ? styles.disabled : ''}`}
      onDragOver={(event) => {
        event.preventDefault(); // required, or the browser would open the dropped file
        if (!disabled) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <input
        id={id}
        name={id}
        type="file"
        multiple
        accept={accept}
        disabled={disabled}
        className={styles.input}
        onChange={onChange}
      />
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className={styles.title}>{dragging ? 'Drop to add the files' : title}</span>
      {hint && <span className={styles.hint}>{hint}</span>}
    </label>
  );
}
