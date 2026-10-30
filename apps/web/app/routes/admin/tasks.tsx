import {
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  TASK_TYPES,
  TASK_TYPE_LABELS,
  type TaskPriority,
  type TaskStatus,
  type TaskSummary,
  type TaskType,
} from '@narua/shared';
import { useSearchParams } from 'react-router';
import styles from '~/components/admin/admin.module.css';
import { TaskList } from '~/components/admin/TaskList';
import { Alert } from '~/components/ui/Alert/Alert';
import { Loading } from '~/components/ui/Loading/Loading';
import { Pagination } from '~/components/ui/Pagination/Pagination';
import { pageMeta } from '~/content/site';
import { useApiData } from '~/lib/useApiData';

export const meta = () => pageMeta('Tasks · Admin');

type Row = TaskSummary & { clientEmail: string };

export default function AdminTasks() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') as TaskStatus | null;
  const priority = params.get('priority') as TaskPriority | null;
  const taskType = params.get('taskType') as TaskType | null;
  const page = Number(params.get('page') ?? 1);
  const filters = {
    ...(status && { status }),
    ...(priority && { priority }),
    ...(taskType && { taskType }),
  };
  const query = new URLSearchParams({ page: String(page), ...filters });
  /** Changes one filter and goes back to page 1. */
  const setFilter = (key: 'status' | 'priority' | 'taskType', value: string | null) => {
    const next = { ...filters } as Record<string, string>;
    if (value) next[key] = value;
    else delete next[key];
    setParams(next);
  };
  const { data, error } = useApiData<{ items: Row[]; total: number }>(`/admin/tasks?${query}`);

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Tasks</h1>
          <p className={styles.subtitle}>
            Tasks are written by clients. Open one to provide an update, change its status or chat.
          </p>
        </div>
      </header>
      <div className={styles.toolbar}>
        <div className={styles.tabs} role="group" aria-label="Status">
          {[null, ...TASK_STATUSES].map((s) => (
            <button
              key={s ?? 'all'}
              type="button"
              aria-pressed={status === s}
              className={`${styles.tab} ${status === s ? styles.tabActive : ''}`}
              onClick={() => setFilter('status', s)}
            >
              {s ? TASK_STATUS_LABELS[s] : 'All'}
            </button>
          ))}
        </div>
        <select
          aria-label="Priority"
          className={styles.select}
          value={priority ?? ''}
          onChange={(e) => setFilter('priority', e.target.value || null)}
        >
          <option value="">All priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {TASK_PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>
        <select
          aria-label="Task type"
          className={styles.select}
          value={taskType ?? ''}
          onChange={(e) => setFilter('taskType', e.target.value || null)}
        >
          <option value="">All task types</option>
          {TASK_TYPES.map((t) => (
            <option key={t} value={t}>
              {TASK_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {!data ? <Loading /> : <TaskList tasks={data.items} showClient emptyText="No tasks here." />}
      {data && (
        <Pagination
          page={page}
          pageSize={25}
          total={data.total}
          onChange={(p) => setParams({ ...filters, page: String(p) })}
        />
      )}
    </>
  );
}
