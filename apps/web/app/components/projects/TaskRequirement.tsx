import { TASK_PRIORITY_LABELS, TASK_TYPE_LABELS, type TaskDetail } from '@narua/shared';
import { AttachmentList } from '~/components/ui/AttachmentList/AttachmentList';
import { FormField } from '~/components/ui/FormField/FormField';
import { ImageGallery } from '~/components/ui/ImageGallery/ImageGallery';
import { RichContent } from '~/components/ui/RichContent/RichContent';
import styles from './TaskPanel.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

/**
 * What the client posted. Default: read-only fields (client view). `readable`: plain titled
 * content with no input elements (admin view).
 */
export function TaskRequirement({
  task,
  variant = 'fields',
}: {
  task: TaskDetail;
  variant?: 'fields' | 'readable';
}) {
  if (variant === 'readable') return <ReadableRequirement task={task} />;
  return (
    <div className={styles.fields}>
      <FormField label="Project Name" name="title" value={task.title} readOnly />
      <div className={styles.pair}>
        <FormField
          label="Task Type"
          name="taskType"
          value={TASK_TYPE_LABELS[task.taskType]}
          readOnly
        />
        <FormField
          label="Priority"
          name="priority"
          value={TASK_PRIORITY_LABELS[task.priority]}
          readOnly
        />
      </div>
      <FormField
        label="Summary"
        name="description"
        multiline
        rows={2}
        value={task.description}
        readOnly
      />
      <div>
        <span className={styles.label}>Details</span>
        <div className={styles.box}>
          {task.contentHtml ? (
            <RichContent html={task.contentHtml} />
          ) : (
            <p className={styles.muted}>No details were added.</p>
          )}
        </div>
      </div>
      {task.files.length > 0 && (
        <div>
          <span className={styles.label}>Attachments</span>
          <AttachmentList files={task.files} />
        </div>
      )}
      {task.images.length > 0 && (
        <div>
          <span className={styles.label}>Images</span>
          <ImageGallery images={task.images} downloadable />
        </div>
      )}
      <p className={styles.muted}>Posted on {dateFormat.format(new Date(task.createdAt))}</p>
    </div>
  );
}

function ReadableRequirement({ task }: { task: TaskDetail }) {
  return (
    <div className={styles.readable}>
      <dl className={styles.facts}>
        <div>
          <dt>Project name</dt>
          <dd>{task.title}</dd>
        </div>
        <div>
          <dt>Task type</dt>
          <dd>{TASK_TYPE_LABELS[task.taskType]}</dd>
        </div>
        <div>
          <dt>Priority</dt>
          <dd>{TASK_PRIORITY_LABELS[task.priority]}</dd>
        </div>
        <div>
          <dt>Posted on</dt>
          <dd>{dateFormat.format(new Date(task.createdAt))}</dd>
        </div>
      </dl>
      <section>
        <h3 className={styles.sectionHeading}>Summary</h3>
        <p className={styles.summaryText}>{task.description}</p>
      </section>
      <section>
        <h3 className={styles.sectionHeading}>Details</h3>
        {task.contentHtml ? (
          <RichContent html={task.contentHtml} />
        ) : (
          <p className={styles.muted}>No details were added.</p>
        )}
      </section>
      {task.files.length > 0 && (
        <section>
          <h3 className={styles.sectionHeading}>Attachments</h3>
          <AttachmentList files={task.files} />
        </section>
      )}
      {task.images.length > 0 && (
        <section>
          <h3 className={styles.sectionHeading}>Images</h3>
          <ImageGallery images={task.images} downloadable />
        </section>
      )}
    </div>
  );
}
