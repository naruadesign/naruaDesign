import type { AdminStats } from '@narua/shared';
import { Link } from 'react-router';
import styles from '~/components/admin/admin.module.css';
import { Alert } from '~/components/ui/Alert/Alert';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { useApiData } from '~/lib/useApiData';

export const meta = () => pageMeta('Admin');

export default function AdminOverview() {
  const { data, error } = useApiData<AdminStats>('/admin/stats');
  if (error) return <Alert variant="error">{error}</Alert>;
  if (!data) return <Loading />;

  const cards = [
    { label: 'Clients', value: data.clients, to: '/admin/users?filter=clients' },
    {
      label: 'Active subscriptions',
      value: data.activeSubscriptions,
      to: '/admin/users?filter=subscribers',
    },
    {
      label: 'Payment problems',
      value: data.paymentProblems,
      to: '/admin/users?filter=subscribers',
    },
    { label: 'Open tasks', value: data.openTasks, to: '/admin/tasks' },
    { label: 'Unread messages', value: data.unreadMessages, to: '/admin/messages' },
  ];

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Overview</h1>
          <p className={styles.subtitle}>Everything that needs your attention.</p>
        </div>
      </header>
      <div className={styles.stats}>
        {cards.map((c) => (
          <Link key={c.label} to={c.to} className={styles.stat}>
            <div className={styles.statValue}>{c.value}</div>
            <div className={styles.statLabel}>{c.label}</div>
          </Link>
        ))}
      </div>
    </>
  );
}
