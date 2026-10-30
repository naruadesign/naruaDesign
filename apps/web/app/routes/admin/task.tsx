import type { TaskDetail } from '@narua/shared';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import styles from '~/components/admin/admin.module.css';
import { UpdatesPanel } from '~/components/admin/UpdatesPanel';
import { TaskChat } from '~/components/projects/TaskChat';
import { TaskRequirement } from '~/components/projects/TaskRequirement';
import { Timeline } from '~/components/projects/Timeline';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button, ButtonLink } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { Loading } from '~/components/ui/Loading/Loading';
import { Tabs } from '~/components/ui/Tabs/Tabs';
import { PriorityBadge, TaskTypeBadge } from '~/components/ui/TaskMeta/TaskMeta';
import { pageMeta } from '~/content/site';
import { api } from '~/lib/api';
import { useApiData } from '~/lib/useApiData';
import { useRealtimeConnected, watchTask } from '~/lib/realtime';
import { useRenderLog } from '~/lib/useRenderLog';

export const meta = () => pageMeta('Task · Admin');

type AdminTask = TaskDetail & { clientEmail: string; chatUnread: number };

const UNREAD_POLL_MS = 5000;
const UNREAD_POLL_LIVE_MS = 60_000;

export default function AdminTask() {
  const { id = '' } = useParams();
  const { data, error, reload } = useApiData<{ task: AdminTask }>(`/admin/tasks/${id}`);

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!data) return <Loading />;
  return <AdminTaskView key={data.task.id} task={data.task} reload={reload} />;
}

/**
 * One client task, for the team, in three tabs: what the client asked for (read-only), where the
 * team provides updates (and the status), and the chat. New client messages show on the chat tab.
 */
function AdminTaskView({ task, reload }: { task: AdminTask; reload: () => Promise<void> }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('task');
  const [unread, setUnread] = useState(task.chatUnread);
  useRenderLog('admin/task.tsx', { taskId: task.id, tab, unread });

  const markSeen = useCallback(() => {
    setUnread(0);
    void api.post(`/admin/tasks/${task.id}/messages/seen`).catch(() => undefined);
  }, [task.id]);

  // While another tab is open, keep the unread count current: pushed live when the connection is up
  // (checked once a minute as a safety net), otherwise checked every few seconds.
  const live = useRealtimeConnected();
  useEffect(() => {
    if (tab === 'chat') return;
    const check = () => {
      if (document.visibilityState === 'hidden') return;
      api
        .get<{ count: number }>(`/admin/tasks/${task.id}/messages/unread`)
        .then((r) => setUnread(r.count))
        .catch(() => undefined);
    };
    const stop = watchTask(task.id, (event) => {
      if (event.type !== 'typing') check();
    });
    const timer = setInterval(check, live ? UNREAD_POLL_LIVE_MS : UNREAD_POLL_MS);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [tab, task.id, live]);

  async function deleteTask() {
    if (
      !window.confirm(
        `Delete "${task.title}" with all its attachments, updates and messages? This cannot be undone.`,
      )
    )
      return;
    await api.delete(`/admin/tasks/${task.id}`);
    navigate(`/admin/users/${task.userId}`, { replace: true });
  }

  return (
    <div className={styles.stack}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{task.title}</h1>
          <p className={styles.subtitle}>
            Client: {task.clientEmail} · <TaskTypeBadge taskType={task.taskType} />{' '}
            <PriorityBadge priority={task.priority} />
          </p>
        </div>
        <div className={styles.actions}>
          <ButtonLink href={`/admin/users/${task.userId}`} variant="secondary" size="sm">
            Back to client
          </ButtonLink>
          <Button variant="danger" size="sm" onClick={() => void deleteTask()}>
            Delete task
          </Button>
        </div>
      </header>

      <Card>
        <Tabs
          label="Task"
          active={tab}
          onChange={(next) => {
            setTab(next);
            if (next === 'chat') markSeen(); // opening the chat marks the client's messages as seen
          }}
          tabs={[
            {
              id: 'task',
              label: 'Client Task',
              content: (
                <>
                  <p className={styles.subtitle}>
                    What the client posted. Attachments and images can be viewed and downloaded.
                  </p>
                  <TaskRequirement task={task} variant="readable" />
                </>
              ),
            },
            {
              id: 'update',
              label: 'Provide Update',
              content: (
                <div className={styles.stack}>
                  <section aria-labelledby="updates-title">
                    <h2 id="updates-title" className={styles.sectionTitle}>
                      Updates
                    </h2>
                    <p className={styles.subtitle}>
                      Set status, progress and due date, then write the update: one form, one
                      button. Status changes are saved with either button (Done emails the client).
                      “Internal note” is ticked by default: the button saves a draft that only
                      admins see. Untick it and “Post update” emails the client immediately.
                      Everything sent is listed in the History tab.
                    </p>
                    <UpdatesPanel
                      task={task}
                      updates={task.updates}
                      onPosted={() => void reload()}
                    />
                  </section>
                </div>
              ),
            },
            {
              id: 'history',
              label: 'History',
              content: (
                <>
                  <p className={styles.subtitle}>
                    Every update sent to the client, newest first, with its links and attachments.
                  </p>
                  <Timeline updates={task.updates.filter((u) => !u.internal)} titled />
                </>
              ),
            },
            {
              id: 'chat',
              label: 'Chat with the client',
              badge: tab === 'chat' ? 0 : unread,
              content: (
                <>
                  <p className={styles.subtitle}>
                    A conversation about this task. The client is emailed (at most every 15
                    minutes). Read-only once the task is done.
                  </p>
                  <TaskChat
                    key={task.id}
                    taskId={task.id}
                    path={`/admin/tasks/${task.id}/messages`}
                    self="team"
                    closed={task.status === 'done'}
                    onIncoming={markSeen}
                  />
                </>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
