import type { PublicSession } from '@narua/shared';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { api, ApiError } from '~/lib/api';
import { describeUserAgent } from '~/lib/userAgent';
import styles from './account.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function SessionsList() {
  const [sessions, setSessions] = useState<PublicSession[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      api
        .get<{ sessions: PublicSession[] }>('/account/sessions')
        .then((res) => setSessions(res.sessions))
        .catch((e: unknown) =>
          setError(e instanceof ApiError ? e.message : 'Could not load your devices.'),
        ),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setError('');
    try {
      await action();
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
    }
  }

  const others = sessions?.filter((s) => !s.current) ?? [];

  return (
    <Card title="Signed-in devices" description="Sign out of any device you don't recognise.">
      {error && <Alert variant="error">{error}</Alert>}
      {sessions && (
        <ul className={styles.sessions}>
          {sessions.map((s) => (
            <li key={s.id} className={styles.session}>
              <div>
                <span className={styles.sessionName}>{describeUserAgent(s.userAgent)}</span>
                {s.current && <span className={styles.badge}>This device</span>}
                <div className={styles.sessionMeta}>
                  Last active {dateFormat.format(new Date(s.lastSeenAt))}
                  {s.remember && ' · remembered'}
                </div>
              </div>
              {!s.current && (
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => void run(() => api.delete(`/account/sessions/${s.id}`))}
                >
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <Button
          variant="secondary"
          onClick={() => void run(() => api.post('/account/sessions/revoke-others'))}
        >
          Sign out all other devices
        </Button>
      )}
    </Card>
  );
}
