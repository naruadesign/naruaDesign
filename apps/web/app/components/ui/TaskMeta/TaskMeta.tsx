import {
  TASK_PRIORITY_LABELS,
  TASK_TYPE_LABELS,
  type TaskPriority,
  type TaskType,
} from '@narua/shared';
import styles from './TaskMeta.module.css';

/** Coloured pill for a task's priority (Blocker is the most urgent). */
export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <span className={`${styles.badge} ${styles[priority]}`}>{TASK_PRIORITY_LABELS[priority]}</span>
  );
}

/** Neutral pill for a task's type, e.g. "Web Development". */
export function TaskTypeBadge({ taskType }: { taskType: TaskType }) {
  return <span className={`${styles.badge} ${styles.type}`}>{TASK_TYPE_LABELS[taskType]}</span>;
}
