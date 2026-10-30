import { PLAN_NAMES, formatPhone, type AdminUserDetail } from '@narua/shared';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import styles from '~/components/admin/admin.module.css';
import { TaskList } from '~/components/admin/TaskList';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { api, ApiError } from '~/lib/api';
import { useAuth } from '~/lib/auth';
import { useApiData } from '~/lib/useApiData';

export const meta = () => pageMeta('User · Admin');

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function AdminUser() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user: me } = useAuth();
  const { data, error, reload } = useApiData<AdminUserDetail>(`/admin/users/${id}`);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(label: string, action: () => Promise<unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ type: 'success', text: label });
      await reload();
    } catch (e) {
      setMessage({
        type: 'error',
        text: e instanceof ApiError ? e.message : 'Something went wrong.',
      });
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!data) return <Loading />;
  const { user, billing, tasks, sessionCount } = data;
  const isSelf = me?.id === user.id;
  const canManage =
    !isSelf && user.role !== 'owner' && (user.role === 'client' || me?.role === 'owner');

  return (
    <div className={styles.stack}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{user.email}</h1>
          <p className={styles.subtitle}>
            {user.role !== 'client' ? `${user.role} · ` : ''}Joined{' '}
            {dateFormat.format(new Date(user.createdAt))}
          </p>
        </div>
      </header>

      {message && <Alert variant={message.type}>{message.text}</Alert>}

      <Card title="Details">
        <dl className={styles.details}>
          <dt>Phone</dt>
          <dd>{formatPhone(user.phoneE164)}</dd>
          <dt>Account</dt>
          <dd>
            {user.disabled
              ? user.disabledReason === 'trial_expired'
                ? 'Deactivated (free trial used, no plan chosen)'
                : 'Disabled'
              : user.emailVerified
                ? 'Active'
                : 'Not activated'}{' '}
            · {sessionCount} signed-in device(s)
          </dd>
          <dt>Plan</dt>
          <dd>
            {PLAN_NAMES[billing.plan]}
            {billing.interval && ` (${billing.interval === 'month' ? 'monthly' : 'yearly'})`}
            {billing.paymentFailed && ' · payment failed'}
            {billing.cancelAtPeriodEnd && ' · cancelled'}
            {billing.currentPeriodEnd &&
              ` · ${billing.cancelAtPeriodEnd ? 'ends' : 'renews'} ${dateFormat.format(new Date(billing.currentPeriodEnd))}`}
          </dd>
          <dt>Terms accepted</dt>
          <dd>Version {user.termsVersion}</dd>
        </dl>
      </Card>

      <Card
        title="Tasks"
        description="Work you're doing for this client. They see these on their dashboard."
      >
        <TaskList tasks={tasks} emptyText="No tasks yet." />
      </Card>

      {canManage && (
        <Card title="Account actions" tone="danger">
          <div className={styles.actions}>
            {!user.emailVerified && (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  act('Activation email sent.', () =>
                    api.post(`/admin/users/${id}/resend-verification`),
                  )
                }
              >
                Resend activation email
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() =>
                act('Signed out of all devices.', () => api.post(`/admin/users/${id}/sign-out`))
              }
            >
              Sign out everywhere
            </Button>
            {user.disabled ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => act('Account enabled.', () => api.post(`/admin/users/${id}/enable`))}
              >
                Activate account
              </Button>
            ) : (
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() =>
                  act(
                    'Account disabled.',
                    () => api.post(`/admin/users/${id}/disable`),
                    `Disable ${user.email}? They will be signed out and unable to sign in.`,
                  )
                }
              >
                Disable account
              </Button>
            )}
            <Button
              variant="danger"
              size="sm"
              disabled={busy}
              onClick={() =>
                act(
                  'Account deleted.',
                  async () => {
                    await api.delete(`/admin/users/${id}`);
                    navigate('/admin/users', { replace: true });
                  },
                  `Permanently delete ${user.email} and all their tasks and images? This cannot be undone.`,
                )
              }
            >
              Delete account
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
