import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from '@narua/shared';
import styles from './TaskStatusForm.module.css';

export interface TaskStatusValue {
  status: TaskStatus;
  progress: number;
  dueDate: string;
}

interface TaskStatusFieldsProps {
  value: TaskStatusValue;
  onChange: (next: TaskStatusValue) => void;
  disabled?: boolean;
}

/**
 * Where the work stands: status, progress and due date. These are the only parts of a client's task
 * the team can change. They are part of the Provide Update form (saved with it).
 */
export function TaskStatusFields({ value, onChange, disabled }: TaskStatusFieldsProps) {
  return (
    <div className={styles.row}>
      <label className={styles.field}>
        <span className={styles.label}>Status</span>
        <select
          className={styles.select}
          value={value.status}
          disabled={disabled}
          onChange={(e) => {
            const status = e.target.value as TaskStatus;
            // Finishing a task usually means it is complete; still adjustable afterwards.
            onChange({ ...value, status, progress: status === 'done' ? 100 : value.progress });
          }}
        >
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TASK_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </label>

      <label className={styles.field}>
        <span className={styles.label}>Progress: {value.progress}%</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={value.progress}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, progress: Number(e.target.value) })}
          className={styles.range}
        />
      </label>

      <label className={styles.field}>
        <span className={styles.label}>Due date</span>
        <input
          type="date"
          className={styles.select}
          value={value.dueDate}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, dueDate: e.target.value })}
        />
      </label>
    </div>
  );
}
