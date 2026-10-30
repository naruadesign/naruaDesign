import { TASK_STATUS_LABELS, type TaskStatus } from '@narua/shared';
import styles from './StatusBadge.module.css';

export function StatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`${styles.badge} ${styles[status]}`}>{TASK_STATUS_LABELS[status]}</span>;
}
