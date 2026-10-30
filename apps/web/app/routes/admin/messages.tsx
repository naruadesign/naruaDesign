import type { AdminContactMessage, Paginated } from '@narua/shared';
import { useState } from 'react';
import { listCountries } from '@narua/shared';
import styles from '~/components/admin/admin.module.css';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { Loading } from '~/components/ui/Loading/Loading';
import { Pagination } from '~/components/ui/Pagination/Pagination';
import { pageMeta } from '~/content/site';
import { api } from '~/lib/api';
import { useApiData } from '~/lib/useApiData';

export const meta = () => pageMeta('Messages · Admin');

/** A moment shown in the given time zone, e.g. "Fri, Oct 23, 2026, 3:00 PM". */
const formatInZone = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
    new Date(iso),
  );
const countryName = (code: string) => countries.find((c) => c.code === code)?.name ?? code;

const countries = listCountries();
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function AdminMessages() {
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApiData<Paginated<AdminContactMessage>>(
    `/admin/messages?archived=${archived}&page=${page}`,
  );

  const update = async (id: string, patch: { read?: boolean; archived?: boolean }) => {
    await api.patch(`/admin/messages/${id}`, patch);
    await reload();
  };

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Messages</h1>
          <p className={styles.subtitle}>From the website contact form. Reply by email.</p>
        </div>
        <div className={styles.tabs} role="group" aria-label="Folder">
          {[false, true].map((a) => (
            <button
              key={String(a)}
              type="button"
              aria-pressed={archived === a}
              className={`${styles.tab} ${archived === a ? styles.tabActive : ''}`}
              onClick={() => {
                setArchived(a);
                setPage(1);
              }}
            >
              {a ? 'Archived' : 'Inbox'}
            </button>
          ))}
        </div>
      </header>

      {error && <Alert variant="error">{error}</Alert>}
      {!data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <p className={styles.empty}>{archived ? 'Nothing archived.' : 'Inbox is empty.'}</p>
      ) : (
        <div className={styles.stack}>
          {data.items.map((m) => (
            <Card
              key={m.id}
              title={`${m.read ? '' : '● '}${
                m.preferredAt && m.timeZone
                  ? `Call request: ${formatInZone(m.preferredAt, m.timeZone)}`
                  : m.subject || `Message from ${m.name}`
              }`}
              description={
                <>
                  {m.name} · <a href={`mailto:${m.email}`}>{m.email}</a> · {m.phoneE164}
                  {m.country && ` · ${countryName(m.country)}`} ·{' '}
                  {dateFormat.format(new Date(m.createdAt))}
                  {!m.emailSent && ' · email notification failed'}
                </>
              }
            >
              {m.preferredAt && m.timeZone && (
                <p className={styles.messageBody}>
                  <strong>Preferred time:</strong> {formatInZone(m.preferredAt, m.timeZone)} (
                  {m.timeZone}) · {formatInZone(m.preferredAt, 'UTC')} UTC
                </p>
              )}
              <p className={styles.messageBody}>{m.message}</p>
              <div className={styles.actions}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void update(m.id, { read: !m.read })}
                >
                  Mark as {m.read ? 'unread' : 'read'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void update(m.id, { archived: !m.archived, read: true })}
                >
                  {m.archived ? 'Move to inbox' : 'Archive'}
                </Button>
              </div>
            </Card>
          ))}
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
