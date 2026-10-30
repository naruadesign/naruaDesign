import { addAdminSchema } from '@narua/shared';
import { useState } from 'react';
import { Navigate } from 'react-router';
import styles from '~/components/admin/admin.module.css';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { FormField } from '~/components/ui/FormField/FormField';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { api, ApiError } from '~/lib/api';
import { useAuth } from '~/lib/auth';
import { useApiData } from '~/lib/useApiData';
import { useApiForm } from '~/lib/useApiForm';

export const meta = () => pageMeta('Admin team · Admin');

interface AdminRow {
  id: string;
  email: string;
  role: 'admin' | 'owner';
  twoFactorEnabled: boolean;
  createdAt: string;
}

export default function AdminTeam() {
  const { user } = useAuth();
  const { data, error, reload } = useApiData<{ admins: AdminRow[] }>(
    user?.role === 'owner' ? '/admin/admins' : null,
  );
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: addAdminSchema,
    async onSubmit(values, form) {
      await api.post('/admin/admins', values);
      setNotice(
        `${values.email} is now an admin. They'll set up two-factor sign-in when they next sign in.`,
      );
      form.reset();
      await reload();
    },
  });

  if (user?.role !== 'owner') return <Navigate to="/admin" replace />;

  async function act(text: string, confirmText: string, action: () => Promise<unknown>) {
    if (!window.confirm(confirmText)) return;
    setActionError('');
    try {
      await action();
      setNotice(text);
      await reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Something went wrong.');
    }
  }

  return (
    <div className={styles.stack}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Admin team</h1>
          <p className={styles.subtitle}>
            Up to 10 admins. Admins manage clients and tasks; only you manage the team.
          </p>
        </div>
      </header>
      {notice && <Alert variant="success">{notice}</Alert>}
      {actionError && <Alert variant="error">{actionError}</Alert>}

      <Card title="Add an admin" description="They must already have an activated Narua account.">
        <form className={styles.toolbar} onSubmit={handleSubmit} noValidate>
          <div className={styles.grow}>
            <FormField label="Email" name="email" type="email" error={errors.email} />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? 'Adding…' : 'Add admin'}
          </Button>
        </form>
        {formError && !errors.email && <Alert variant="error">{formError}</Alert>}
      </Card>

      {error && <Alert variant="error">{error}</Alert>}
      {!data ? (
        <Loading />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Two-factor</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.admins.map((a) => (
                <tr key={a.id}>
                  <td>{a.email}</td>
                  <td>{a.role === 'owner' ? 'Owner' : 'Admin'}</td>
                  <td>{a.twoFactorEnabled ? 'On' : 'Not set up yet'}</td>
                  <td>
                    {a.role === 'admin' && (
                      <div className={styles.actions}>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            act(
                              `Two-factor reset for ${a.email}. They'll set it up again at next sign-in.`,
                              `Reset two-factor sign-in for ${a.email}? Use this if they lost their phone.`,
                              () => api.post(`/admin/admins/${a.id}/reset-2fa`),
                            )
                          }
                        >
                          Reset 2FA
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() =>
                            act(
                              `${a.email} is no longer an admin.`,
                              `Remove admin access for ${a.email}?`,
                              () => api.delete(`/admin/admins/${a.id}`),
                            )
                          }
                        >
                          Remove
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
