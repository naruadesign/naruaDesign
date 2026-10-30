import type { TaskSummary } from '@narua/shared';
import { Link } from 'react-router';
import { ProgressBar } from '~/components/ui/ProgressBar/ProgressBar';
import { StatusBadge } from '~/components/ui/StatusBadge/StatusBadge';
import { PriorityBadge, TaskTypeBadge } from '~/components/ui/TaskMeta/TaskMeta';
import styles from './admin.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

interface TaskListProps {
  tasks: (TaskSummary & { clientEmail?: string })[];
  emptyText: string;
  /** Show the client column (all-tasks view). */
  showClient?: boolean;
}

/** Admin table of tasks. */
export function TaskList({ tasks, emptyText, showClient }: TaskListProps) {
  if (!tasks.length) return <p className={styles.empty}>{emptyText}</p>;
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Task</th>
            {showClient && <th>Client</th>}
            <th>Priority</th>
            <th>Type</th>
            <th>Status</th>
            <th className={styles.progressCol}>Progress</th>
            <th>Due</th>
            <th>Updated</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <tr key={t.id}>
              <td>
                <Link to={`/admin/tasks/${t.id}`}>{t.title}</Link>
                {t.imageCount > 0 && (
                  <span className={styles.muted}> · {t.imageCount} image(s)</span>
                )}
              </td>
              {showClient && <td>{t.clientEmail}</td>}
              <td>
                <PriorityBadge priority={t.priority} />
              </td>
              <td>
                <TaskTypeBadge taskType={t.taskType} />
              </td>
              <td>
                <StatusBadge status={t.status} />
              </td>
              <td>
                <ProgressBar value={t.progress} />
              </td>
              <td>{t.dueDate ? dateFormat.format(new Date(`${t.dueDate}T00:00:00`)) : '—'}</td>
              <td>{dateFormat.format(new Date(t.updatedAt))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
