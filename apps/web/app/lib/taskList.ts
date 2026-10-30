import { TASK_PRIORITIES, TASK_STATUSES, type TaskSummary } from '@narua/shared';

export const TASK_SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'priority', label: 'Priority (most urgent)' },
  { value: 'status', label: 'Status (open first)' },
  { value: 'name', label: 'Name (A–Z)' },
] as const;
export type TaskSort = (typeof TASK_SORTS)[number]['value'];

const byDate = (a: string, b: string) => new Date(a).getTime() - new Date(b).getTime();

/** Searches the project name and summary (case-insensitive), then sorts. Returns a new list. */
export function filterAndSortTasks(
  tasks: TaskSummary[],
  query: string,
  sort: TaskSort,
): TaskSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = tasks.filter((task) => {
    const haystack = `${task.title} ${task.description}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });

  const compare: Record<TaskSort, (a: TaskSummary, b: TaskSummary) => number> = {
    newest: (a, b) => byDate(b.createdAt, a.createdAt),
    oldest: (a, b) => byDate(a.createdAt, b.createdAt),
    priority: (a, b) =>
      TASK_PRIORITIES.indexOf(a.priority) - TASK_PRIORITIES.indexOf(b.priority) ||
      byDate(b.createdAt, a.createdAt),
    // Done last; within open tasks follow the working order (requested, in progress, …).
    status: (a, b) =>
      Number(a.status === 'done') - Number(b.status === 'done') ||
      TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status) ||
      byDate(b.createdAt, a.createdAt),
    name: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
  };
  return [...matching].sort(compare[sort]);
}

/** True while any task is not Done: a client may have only one open task at a time. */
export const hasOpenTask = (tasks: TaskSummary[]) => tasks.some((task) => task.status !== 'done');
