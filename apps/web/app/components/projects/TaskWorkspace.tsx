import type { TaskSummary } from '@narua/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { TaskPanel } from '~/components/projects/TaskPanel';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button, ButtonLink } from '~/components/ui/Button/Button';
import { Loading } from '~/components/ui/Loading/Loading';
import { StatusBadge } from '~/components/ui/StatusBadge/StatusBadge';
import { PriorityBadge } from '~/components/ui/TaskMeta/TaskMeta';
import { filterAndSortTasks, hasOpenTask, TASK_SORTS, type TaskSort } from '~/lib/taskList';
import { useRenderLog } from '~/lib/useRenderLog';
import { useApiData } from '~/lib/useApiData';
import styles from './TaskWorkspace.module.css';

/**
 * The dashboard for clients with a plan or trial: their tasks on the left (search + sort, and
 * Add Task) and the selected task on the right (details, admin response, chat).
 */
export function TaskWorkspace() {
  const { data, error, reload } = useApiData<{ projects: TaskSummary[] }>('/projects');
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TaskSort>('newest');

  const all = data?.projects ?? [];
  useRenderLog('TaskWorkspace.tsx', {
    tasks: all.length,
    query,
    sort,
    selected: params.get('task'),
  });
  const visible = filterAndSortTasks(all, query, sort);
  // The task in the address bar (?task=…) wins, then the first one in the list.
  const wanted = params.get('task');
  const selected = all.find((t) => t.id === wanted) ?? visible[0] ?? all[0] ?? null;
  const blocked = hasOpenTask(all);

  return (
    <div className={styles.workspace}>
      <aside className={styles.left} aria-label="Your tasks">
        <div className={styles.head}>
          <h2 className={styles.heading}>Your tasks</h2>
          {blocked ? (
            <Button
              size="sm"
              className={styles.addTaskDisabled}
              disabled
              aria-describedby="add-task-hint"
            >
              Add Task
            </Button>
          ) : (
            <ButtonLink href="/projects/new" size="sm">
              Add Task
            </ButtonLink>
          )}
        </div>
        {blocked && (
          <p id="add-task-hint" className={styles.hint}>
            You can have one open task at a time. Add a new task once the current one is done.
          </p>
        )}

        <div className={styles.controls}>
          <input
            type="search"
            className={styles.search}
            placeholder="Search tasks…"
            aria-label="Search tasks"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {/* A real <select> sits invisibly on top of the icon, so it stays keyboard and
              screen-reader friendly while looking like a small icon button. */}
          <div
            className={styles.sort}
            title={`Sort: ${TASK_SORTS.find((s) => s.value === sort)?.label}`}
          >
            <svg viewBox="0 0 24 24" className={styles.sortIcon} aria-hidden="true">
              <path
                d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <select
              className={styles.sortSelect}
              aria-label="Sort tasks"
              value={sort}
              onChange={(e) => setSort(e.target.value as TaskSort)}
            >
              {TASK_SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && <Alert variant="error">{error}</Alert>}
        {!data && !error && <Loading />}
        {data && all.length === 0 && (
          <p className={styles.empty}>No tasks yet. Click Add Task to send your first request.</p>
        )}
        {data && all.length > 0 && visible.length === 0 && (
          <p className={styles.empty}>No tasks match your search.</p>
        )}
        <ul className={styles.list}>
          {visible.map((task) => (
            <li key={task.id}>
              <button
                type="button"
                className={`${styles.item} ${task.id === selected?.id ? styles.selected : ''}`}
                aria-current={task.id === selected?.id ? 'true' : undefined}
                title={task.title}
                onClick={() => setParams({ task: task.id }, { replace: true })}
              >
                {/* The summary on one line (cut with …). Tasks without one fall back to the name; hovering shows the project name. */}
                <span className={styles.name}>{task.description || task.title}</span>
                <span className={styles.badges}>
                  <PriorityBadge priority={task.priority} />
                  <StatusBadge status={task.status} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className={styles.right} aria-label="Selected task">
        {selected ? (
          <TaskPanel key={selected.id} taskId={selected.id} onChanged={() => void reload()} />
        ) : (
          data && <p className={styles.empty}>Select a task to see it here.</p>
        )}
      </section>
    </div>
  );
}
