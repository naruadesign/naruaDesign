import type { TaskSummary } from '@narua/shared';
import { describe, expect, it } from 'vitest';
import { filterAndSortTasks, hasOpenTask } from './taskList';

const make = (over: Partial<TaskSummary> & { title: string }): TaskSummary => ({
  id: over.title,
  description: '',
  status: 'requested',
  taskType: 'others',
  priority: 'medium',
  progress: 0,
  dueDate: null,
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  imageCount: 0,
  ...over,
});

const tasks = [
  make({
    title: 'Logo',
    description: 'Round and friendly',
    createdAt: '2026-10-01T00:00:00Z',
    priority: 'low',
    status: 'done',
  }),
  make({
    title: 'Website',
    description: 'Refresh the home page',
    createdAt: '2026-10-03T00:00:00Z',
    priority: 'blocker',
    status: 'in_progress',
  }),
  make({
    title: 'Brochure',
    description: 'Print layout',
    createdAt: '2026-10-02T00:00:00Z',
    priority: 'high',
    status: 'requested',
  }),
];
const titles = (list: TaskSummary[]) => list.map((t) => t.title);

describe('filterAndSortTasks', () => {
  it('sorts by newest, oldest, priority, status and name', () => {
    expect(titles(filterAndSortTasks(tasks, '', 'newest'))).toEqual([
      'Website',
      'Brochure',
      'Logo',
    ]);
    expect(titles(filterAndSortTasks(tasks, '', 'oldest'))).toEqual([
      'Logo',
      'Brochure',
      'Website',
    ]);
    expect(titles(filterAndSortTasks(tasks, '', 'priority'))).toEqual([
      'Website',
      'Brochure',
      'Logo',
    ]);
    expect(titles(filterAndSortTasks(tasks, '', 'status'))).toEqual([
      'Brochure',
      'Website',
      'Logo',
    ]);
    expect(titles(filterAndSortTasks(tasks, '', 'name'))).toEqual(['Brochure', 'Logo', 'Website']);
  });

  it('searches the project name and the summary, all words, any case', () => {
    expect(titles(filterAndSortTasks(tasks, 'LOGO', 'newest'))).toEqual(['Logo']);
    expect(titles(filterAndSortTasks(tasks, 'home page', 'newest'))).toEqual(['Website']);
    expect(titles(filterAndSortTasks(tasks, 'round print', 'newest'))).toEqual([]);
    expect(titles(filterAndSortTasks(tasks, '   ', 'name'))).toHaveLength(3);
  });

  it('does not change the original list', () => {
    const copy = [...tasks];
    filterAndSortTasks(tasks, '', 'name');
    expect(tasks).toEqual(copy);
  });
});

describe('hasOpenTask', () => {
  it('is true while any task is not done', () => {
    expect(hasOpenTask(tasks)).toBe(true);
    expect(hasOpenTask([tasks[0]!])).toBe(false);
    expect(hasOpenTask([])).toBe(false);
  });
});
