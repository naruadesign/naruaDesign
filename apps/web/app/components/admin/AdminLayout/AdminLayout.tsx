import type { AdminStats } from '@narua/shared';
import { NavLink, Outlet } from 'react-router';
import { Container } from '~/components/ui/Container/Container';
import { useAuth } from '~/lib/auth';
import { useApiData } from '~/lib/useApiData';
import styles from './AdminLayout.module.css';

const LINKS = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/users', label: 'Users' },
  { to: '/admin/tasks', label: 'Tasks' },
  { to: '/admin/messages', label: 'Messages', badge: 'unreadMessages' as const },
  { to: '/admin/analytics', label: 'Analytics' },
  { to: '/admin/audit', label: 'Audit log' },
];

/** Sidebar + content area for every /admin page. */
export default function AdminLayout() {
  const { user } = useAuth();
  const { data: stats } = useApiData<AdminStats>(user?.twoFactorEnabled ? '/admin/stats' : null);
  const links =
    user?.role === 'owner' ? [...LINKS, { to: '/admin/team', label: 'Admin team' }] : LINKS;

  return (
    <Container className={styles.page}>
      <div className={styles.layout}>
        <nav className={styles.sidebar} aria-label="Admin">
          <p className={styles.heading}>Admin</p>
          {links.map((link) => {
            const count = 'badge' in link && link.badge ? stats?.[link.badge] : 0;
            return (
              <NavLink
                key={link.to}
                to={link.to}
                end={'end' in link ? link.end : false}
                className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
              >
                {link.label}
                {count ? <span className={styles.count}>{count}</span> : null}
              </NavLink>
            );
          })}
        </nav>
        <div className={styles.content}>
          <Outlet />
        </div>
      </div>
    </Container>
  );
}
