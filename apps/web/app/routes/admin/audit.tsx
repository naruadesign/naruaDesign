import type { AuditEntry, Paginated } from '@narua/shared';
import { useState } from 'react';
import styles from '~/components/admin/admin.module.css';
import { Alert } from '~/components/ui/Alert/Alert';
import { Loading } from '~/components/ui/Loading/Loading';
import { Pagination } from '~/components/ui/Pagination/Pagination';
import { pageMeta } from '~/content/site';
import { useApiData } from '~/lib/useApiData';

export const meta = () => pageMeta('Audit log · Admin');

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

/** "task.update" -> "Task update" */
const describe = (action: string) => {
  const text = action.replace(/[._]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export default function AdminAudit() {
  const [page, setPage] = useState(1);
  const { data, error } = useApiData<Paginated<AuditEntry>>(`/admin/audit?page=${page}`);

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Audit log</h1>
          <p className={styles.subtitle}>Every change made in the admin panel, newest first.</p>
        </div>
      </header>
      {error && <Alert variant="error">{error}</Alert>}
      {!data ? (
        <Loading />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td>{dateFormat.format(new Date(a.createdAt))}</td>
                  <td>{a.actorEmail}</td>
                  <td>{describe(a.action)}</td>
                  <td className={styles.muted}>
                    {Object.entries(a.details)
                      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' → ') : String(v)}`)
                      .join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.items.length === 0 && <p className={styles.empty}>Nothing yet.</p>}
        </div>
      )}
      {data && (
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          onChange={setPage}
        />
      )}
    </>
  );
}
