import type { TaskDetail } from '@narua/shared';
import { useState } from 'react';
import { TaskChat } from '~/components/projects/TaskChat';
import { TaskRequirement } from '~/components/projects/TaskRequirement';
import { Timeline } from '~/components/projects/Timeline';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Loading } from '~/components/ui/Loading/Loading';
import { ProgressBar } from '~/components/ui/ProgressBar/ProgressBar';
import { StatusBadge } from '~/components/ui/StatusBadge/StatusBadge';
import { Tabs } from '~/components/ui/Tabs/Tabs';
import { api, ApiError } from '~/lib/api';
import { useRenderLog } from '~/lib/useRenderLog';
import { useApiData } from '~/lib/useApiData';
import styles from './TaskPanel.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

/** What the Narua team has done and said about the task. Read-only. */
function ResponseTab({ task }: { task: TaskDetail }) {
  return (
    <div className={styles.fields}>
      <dl className={styles.summary}>
        <dt>Status</dt>
        <dd>
          <StatusBadge status={task.status} />
        </dd>
        <dt>Progress</dt>
        <dd>
          <ProgressBar value={task.progress} label={`${task.title} progress`} />
        </dd>
        {task.dueDate && (
          <>
            <dt>Due</dt>
            <dd>{dateFormat.format(new Date(`${task.dueDate}T00:00:00`))}</dd>
          </>
        )}
        {task.completedAt && (
          <>
            <dt>Completed</dt>
            <dd>{dateFormat.format(new Date(task.completedAt))}</dd>
          </>
        )}
      </dl>
      <div>
        <span className={styles.label}>Updates from the team</span>
        <Timeline updates={task.updates} />
      </div>
    </div>
  );
}

/** The right-hand side of the dashboard: one task in three tabs (opens on Narua Response). */
export function TaskPanel({ taskId, onChanged }: { taskId: string; onChanged: () => void }) {
  const { data, error, reload } = useApiData<{ project: TaskDetail }>(`/projects/${taskId}`);
  const [tab, setTab] = useState('response');
  const [confirming, setConfirming] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState('');
  useRenderLog('TaskPanel.tsx', { taskId, tab, confirming, loaded: Boolean(data) });

  /** The client finishes (or cancels) their task: it becomes Done and they may add a new one. */
  async function closeTask() {
    setClosing(true);
    setCloseError('');
    try {
      await api.post(`/projects/${taskId}/close`);
      setConfirming(false);
      await reload();
      onChanged(); // refresh the list: its status and the Add Task button change
    } catch (e) {
      setCloseError(e instanceof ApiError ? e.message : 'Could not close the task.');
    } finally {
      setClosing(false);
    }
  }

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!data) return <Loading />;
  const task = data.project;

  return (
    <div>
      <div className={styles.header}>
        <h2 className={styles.title}>{task.title}</h2>
        {task.status !== 'done' && !confirming && (
          <Button size="sm" className={styles.closeButton} onClick={() => setConfirming(true)}>
            Close task
          </Button>
        )}
      </div>
      {confirming && (
        <div className={styles.confirm} role="alertdialog" aria-label="Close this task?">
          <p className={styles.confirmText}>
            Close this task? It will be marked <strong>Done</strong>, the chat becomes read-only,
            and you can then add a new task. This cannot be undone.
          </p>
          {closeError && <Alert variant="error">{closeError}</Alert>}
          <div className={styles.confirmActions}>
            <Button variant="danger" size="sm" onClick={() => void closeTask()} disabled={closing}>
              {closing ? 'Closing…' : 'Yes, close task'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirming(false)}
              disabled={closing}
            >
              Keep it open
            </Button>
          </div>
        </div>
      )}
      <Tabs
        label="Task"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'details', label: 'Details', content: <TaskRequirement task={task} /> },
          { id: 'response', label: 'Narua Response', content: <ResponseTab task={task} /> },
          {
            id: 'chat',
            label: 'Chat',
            content: (
              <TaskChat
                key={task.id}
                taskId={task.id}
                path={`/projects/${task.id}/messages`}
                self="client"
                closed={task.status === 'done'}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
