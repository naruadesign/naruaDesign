import {
  ATTACHMENT_LIMITS,
  clientTaskSchema,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_TEMPLATE_HTML,
  TASK_TYPES,
  TASK_TYPE_LABELS,
} from '@narua/shared';
import { useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button, ButtonLink } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { Container } from '~/components/ui/Container/Container';
import { FileDropzone } from '~/components/ui/FileDropzone/FileDropzone';
import { FileList } from '~/components/ui/FileList/FileList';
import { FormField } from '~/components/ui/FormField/FormField';
import { RichTextEditor } from '~/components/ui/RichTextEditor/RichTextEditor';
import { SelectField } from '~/components/ui/SelectField/SelectField';
import { pageMeta } from '~/content/site';
import { api, ApiError, uploadFiles } from '~/lib/api';
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENT_MB, pickFiles } from '~/lib/attachmentPicker';
import styles from './account-pages.module.css';

export const meta = () => pageMeta('New task');

const typeOptions = TASK_TYPES.map((value) => ({ value, label: TASK_TYPE_LABELS[value] }));
const priorityOptions = TASK_PRIORITIES.map((value) => ({
  value,
  label: TASK_PRIORITY_LABELS[value],
}));

interface UploadResult {
  rejected: string[];
  infected: string[];
  encrypted: string[];
}

/**
 * A paying client asks for new work. Project name, task type, priority and summary are required;
 * the details start from a template; attachments are optional and are uploaded right after the
 * task is created. The task starts as "Requested"; the Narua team takes it from there.
 */
export default function ProjectNew() {
  const navigate = useNavigate();
  const [values, setValues] = useState({
    title: '',
    taskType: '',
    priority: '',
    description: '',
    contentHtml: TASK_TEMPLATE_HTML,
  });
  const [files, setFiles] = useState<File[]>([]);
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<{ id: string; problems: string[] } | null>(null);
  const set = (key: keyof typeof values, value: string) =>
    setValues((v) => ({ ...v, [key]: value }));

  function addFiles(chosen: File[]) {
    const picked = pickFiles(files, chosen, ATTACHMENT_LIMITS.maxFilesPerTask);
    setFiles(picked.files);
    setFileProblems(picked.problems);
  }

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = clientTaskSchema.safeParse(values);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
      return setErrors(fieldErrors);
    }
    setErrors({});
    setFormError('');
    setPending(true);
    setStatus('Creating your task…');
    try {
      const res = await api.post<{ project: { id: string } }>('/projects', parsed.data);
      const id = res.project.id;
      const problems: string[] = [];

      // Attachments go up in batches the server accepts. The task already exists, so a failure
      // here is reported instead of losing the task.
      for (let i = 0; i < files.length; i += ATTACHMENT_LIMITS.maxFilesPerUpload) {
        const batch = files.slice(i, i + ATTACHMENT_LIMITS.maxFilesPerUpload);
        setStatus(
          `Uploading attachments (${Math.min(i + batch.length, files.length)} of ${files.length})…`,
        );
        try {
          const result = await uploadFiles<UploadResult>(
            `/projects/${id}/attachments`,
            'attachments',
            batch,
          );
          problems.push(...result.rejected.map((name) => `${name}: not a valid file`));
          problems.push(...result.infected.map((name) => `${name}: a virus was detected`));
          problems.push(
            ...result.encrypted.map(
              (name) => `${name}: password-protected files cannot be accepted`,
            ),
          );
        } catch (err) {
          problems.push(
            err instanceof ApiError ? err.message : 'Some attachments failed to upload.',
          );
        }
      }

      if (problems.length === 0) navigate(`/dashboard?task=${id}`, { replace: true });
      else setCreated({ id, problems });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not create the task.');
      if (err instanceof ApiError) setErrors(err.fields ?? {});
    } finally {
      setPending(false);
      setStatus('');
    }
  }

  if (created) {
    return (
      <Container size="md" className={styles.page}>
        <div className={styles.stack}>
          <Alert variant="success">Your task was created.</Alert>
          <Alert variant="error">
            Some attachments could not be added: {created.problems.join(' · ')}. You can add them by
            contacting us from the task page.
          </Alert>
          <div>
            <Button onClick={() => navigate(`/dashboard?task=${created.id}`, { replace: true })}>
              Go to my task
            </Button>
          </div>
        </div>
      </Container>
    );
  }

  return (
    <Container size="md" className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>New task</h1>
          <p className={styles.subtitle}>Tell us what you need. You&apos;ll see progress here.</p>
        </div>
        <ButtonLink href="/dashboard" variant="secondary" size="sm">
          Back to dashboard
        </ButtonLink>
      </header>
      <Card>
        <form className={styles.stack} onSubmit={handleSubmit} noValidate>
          <FormField
            label="Project Name"
            name="title"
            value={values.title}
            onChange={(e) => set('title', e.target.value)}
            error={errors.title}
            required
          />
          <SelectField
            label="Task Type"
            name="taskType"
            value={values.taskType}
            onChange={(e) => set('taskType', e.target.value)}
            options={typeOptions}
            placeholder="Choose a task type"
            error={errors.taskType}
            required
          />
          <SelectField
            label="Priority"
            name="priority"
            value={values.priority}
            onChange={(e) => set('priority', e.target.value)}
            options={priorityOptions}
            placeholder="Choose a priority"
            error={errors.priority}
            required
          />
          <FormField
            label="Summary"
            name="description"
            multiline
            rows={2}
            value={values.description}
            onChange={(e) => set('description', e.target.value)}
            hint="One or two sentences."
            error={errors.description}
            required
          />
          <div>
            <RichTextEditor
              label="Details"
              initialHtml={TASK_TEMPLATE_HTML}
              onChange={(html) => set('contentHtml', html)}
            />
            {errors.contentHtml && <Alert variant="error">{errors.contentHtml}</Alert>}
          </div>

          <div>
            <span className={styles.fieldLabel}>
              Attachments <span className={styles.optional}>(optional)</span>
            </span>
            <FileDropzone
              id="attachments"
              accept={ATTACHMENT_ACCEPT}
              onFiles={addFiles}
              disabled={pending}
              hint={`Images, PDF, Word, Excel, PowerPoint, text, CSV or ZIP · up to ${MAX_ATTACHMENT_MB} MB each · several at once`}
            />
            {fileProblems.length > 0 && <Alert variant="error">{fileProblems.join(' · ')}</Alert>}
            <FileList
              files={files}
              onRemove={(i) => setFiles((list) => list.filter((_, n) => n !== i))}
            />
          </div>

          {formError && <Alert variant="error">{formError}</Alert>}
          <div>
            <Button type="submit" disabled={pending}>
              {pending ? status || 'Creating…' : 'Create task'}
            </Button>
          </div>
        </form>
      </Card>
    </Container>
  );
}
