import {
  PLAN_NAMES,
  USER_FILTERS,
  formatPhone,
  type AdminUserRow,
  type Paginated,
  type UserFilter,
} from '@narua/shared';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import styles from '~/components/admin/admin.module.css';
import { Alert } from '~/components/ui/Alert/Alert';
import { Loading } from '~/components/ui/Loading/Loading';
import { Pagination } from '~/components/ui/Pagination/Pagination';
import { pageMeta } from '~/content/site';
import { useApiData } from '~/lib/useApiData';

export const meta = () => pageMeta('Users · Admin');

const FILTER_LABELS: Record<UserFilter, string> = {
  all: 'All',
  clients: 'Clients',
  subscribers: 'Subscribers',
  unverified: 'Not activated',
  disabled: 'Disabled',
  admins: 'Admins',
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function AdminUsers() {
  const [params, setParams] = useSearchParams();
  const filter = (params.get('filter') ?? 'all') as UserFilter;
  const q = params.get('q') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [search, setSearch] = useState(q);

  const query = new URLSearchParams({ filter, q, page: String(page) });
  const { data, error, loading } = useApiData<Paginated<AdminUserRow>>(`/admin/users?${query}`);

  const update = (next: Record<string, string>) =>
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(next)) {
        if (v) p.set(k, v);
        else p.delete(k);
      }
      return p;
    });

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Users</h1>
          <p className={styles.subtitle}>{data ? `${data.total} found` : ' '}</p>
        </div>
      </header>

      <form
        className={styles.toolbar}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: search.trim(), page: '' });
        }}
      >
        <input
          className={styles.search}
          type="search"
          placeholder="Search by email or phone"
          aria-label="Search users"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className={styles.tabs} role="group" aria-label="Filter">
          {USER_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              className={`${styles.tab} ${filter === f ? styles.tabActive : ''}`}
              onClick={() => update({ filter: f === 'all' ? '' : f, page: '' })}
            >
              {FILTER_LABELS[f]}
            </button>
          ))}
        </div>
      </form>

      {error && <Alert variant="error">{error}</Alert>}
      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <div className={styles.tableWrap}>
          <p className={styles.empty}>No users match.</p>
        </div>
      ) : data ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Email</th>
                <th>Phone</th>
                <th>Plan</th>
                <th>Open tasks</th>
                <th>Status</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link to={`/admin/users/${u.id}`}>{u.email}</Link>
                    {u.role !== 'client' && <span className={styles.muted}> · {u.role}</span>}
                  </td>
                  <td>{formatPhone(u.phoneE164)}</td>
                  <td>
                    {PLAN_NAMES[u.plan]}
                    {u.subscriptionStatus === 'past_due' && (
                      <span className={`${styles.pill} ${styles.pillWarn}`}> payment failed</span>
                    )}
                  </td>
                  <td>{u.openTasks}</td>
                  <td>
                    {u.disabled ? (
                      <span className={`${styles.pill} ${styles.pillWarn}`}>
                        {u.disabledReason === 'trial_expired' ? 'Deactivated (trial)' : 'Disabled'}
                      </span>
                    ) : !u.emailVerified ? (
                      <span className={styles.pill}>Not activated</span>
                    ) : (
                      <span className={styles.pill}>Active</span>
                    )}
                  </td>
                  <td>{dateFormat.format(new Date(u.createdAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {data && (
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          onChange={(p) => update({ page: String(p) })}
        />
      )}
    </>
  );
}
