import {
  ATTACHMENT_LIMITS,
  taskProgressSchema,
  taskUpdateSchema,
  type PublicTaskUpdate,
  type TaskDetail,
  type TaskLink,
} from '@narua/shared';
import { useState, type SubmitEvent } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Checkbox } from '~/components/ui/Checkbox/Checkbox';
import { FileDropzone } from '~/components/ui/FileDropzone/FileDropzone';
import { FileList } from '~/components/ui/FileList/FileList';
import { FormField } from '~/components/ui/FormField/FormField';
import { TaskStatusFields, type TaskStatusValue } from './TaskStatusForm';
import { Timeline } from '~/components/projects/Timeline';
import { api, ApiError, uploadFiles } from '~/lib/api';
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENT_MB, pickFiles } from '~/lib/attachmentPicker';
import styles from './UpdatesPanel.module.css';

interface UpdatesPanelProps {
  task: TaskDetail;
  updates: PublicTaskUpdate[];
  onPosted: () => void;
}

/**
 * Write an update with links and attachments. It starts as an internal note (a draft the client never
 * sees); only with the box unticked does "Post update" send it to the client. Posted updates are
 * listed in the History tab.
 */
export function UpdatesPanel({ task, updates, onPosted }: UpdatesPanelProps) {
  const taskId = task.id;
  const [state, setState] = useState<TaskStatusValue>({
    status: task.status,
    progress: task.progress,
    dueDate: task.dueDate ?? '',
  });
  const [body, setBody] = useState('');
  const [links, setLinks] = useState<TaskLink[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [internal, setInternal] = useState(true); // on by default: nothing reaches the client by accident
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  function addFiles(chosen: File[]) {
    const picked = pickFiles(files, chosen, ATTACHMENT_LIMITS.maxFilesPerUpload);
    setFiles(picked.files);
    setFileProblems(picked.problems);
    setNotice('');
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const input = { body, links: links.filter((l) => l.label || l.url), internal };
    const parsed = taskUpdateSchema.safeParse(input);
    if (!parsed.success)
      return setError(parsed.error.issues[0]?.message ?? 'Please check the update.');
    const progress = taskProgressSchema.safeParse(state);
    if (!progress.success)
      return setError(progress.error.issues[0]?.message ?? 'Please check the status.');
    setError('');
    setPending(true);
    try {
      const changed =
        state.status !== task.status ||
        state.progress !== task.progress ||
        state.dueDate !== (task.dueDate ?? '');
      if (changed) await api.patch(`/admin/tasks/${taskId}/status`, progress.data);
      if (files.length > 0) {
        // With files the update goes up as a form; the server checks and scans every file first.
        await uploadFiles(`/admin/tasks/${taskId}/updates`, 'attachments', files, setProgress, {
          body: parsed.data.body,
          links: JSON.stringify(parsed.data.links),
          internal: String(parsed.data.internal),
        });
      } else {
        await api.post(`/admin/tasks/${taskId}/updates`, parsed.data);
      }
      setBody('');
      setLinks([]);
      setFiles([]);
      setFileProblems([]);
      setNotice(
        internal
          ? 'Draft saved. It is not sent to the client.'
          : 'Update posted and emailed to the client.',
      );
      setInternal(true); // back to the safe default
      onPosted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not post the update.');
    } finally {
      setPending(false);
      setProgress(null);
    }
  }

  const drafts = updates.filter((u) => u.internal);

  const setLink = (i: number, key: keyof TaskLink, value: string) =>
    setLinks((ls) => ls.map((l, j) => (j === i ? { ...l, [key]: value } : l)));

  return (
    <div className={styles.wrap}>
      <form className={styles.form} onSubmit={submit} noValidate>
        <section aria-labelledby="status-title" className={styles.statusBlock}>
          <h3 id="status-title" className={styles.fieldLabel}>
            Status, progress and due date
          </h3>
          <TaskStatusFields value={state} onChange={setState} />
        </section>

        <FormField
          label="New update"
          name="body"
          multiline
          rows={4}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            setNotice('');
          }}
          placeholder="What changed? What's next?"
        />

        {links.map((link, i) => (
          <div key={i} className={styles.linkRow}>
            <input
              className={styles.input}
              placeholder="Label (e.g. Figma file)"
              aria-label={`Link ${i + 1} label`}
              value={link.label}
              onChange={(e) => setLink(i, 'label', e.target.value)}
            />
            <input
              className={styles.input}
              placeholder="https://…"
              aria-label={`Link ${i + 1} address`}
              value={link.url}
              onChange={(e) => setLink(i, 'url', e.target.value)}
            />
            <button
              type="button"
              className={styles.remove}
              aria-label={`Remove link ${i + 1}`}
              onClick={() => setLinks((ls) => ls.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </div>
        ))}

        <div className={styles.row}>
          {links.length < 10 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setLinks((ls) => [...ls, { label: '', url: '' }])}
            >
              + Add link
            </Button>
          )}
        </div>

        <div>
          <span className={styles.fieldLabel}>
            Attachments <span className={styles.optional}>(optional)</span>
          </span>
          <FileDropzone
            id="update-attachments"
            accept={ATTACHMENT_ACCEPT}
            onFiles={addFiles}
            disabled={pending}
            hint={`Images, PDF, Word, Excel, PowerPoint, text, CSV or ZIP · up to ${MAX_ATTACHMENT_MB} MB each · up to ${ATTACHMENT_LIMITS.maxFilesPerUpload} per update`}
          />
          {fileProblems.length > 0 && <Alert variant="error">{fileProblems.join(' · ')}</Alert>}
          <FileList
            files={files}
            onRemove={(i) => setFiles((list) => list.filter((_, n) => n !== i))}
          />
        </div>

        <Checkbox
          name="internal"
          checked={internal}
          onChange={(e) => setInternal(e.target.checked)}
        >
          Internal note (draft: admins only, not sent to the client). Untick to send.
        </Checkbox>

        {error && <Alert variant="error">{error}</Alert>}
        {notice && <Alert variant="success">{notice}</Alert>}
        <div>
          <Button type="submit" disabled={pending}>
            {pending
              ? progress !== null
                ? `Uploading… ${Math.round(progress * 100)}%`
                : 'Posting…'
              : internal
                ? 'Save draft'
                : 'Post update'}
          </Button>
        </div>
      </form>

      {drafts.length > 0 && (
        <section aria-labelledby="drafts-title">
          <h3 id="drafts-title" className={styles.fieldLabel}>
            Internal notes and drafts
          </h3>
          <Timeline updates={drafts} showInternal />
        </section>
      )}
    </div>
  );
}
