import { TRIAL_DAYS } from '@narua/shared';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { api, ApiError } from '~/lib/api';
import styles from './TrialDialog.module.css';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' });
const DAY = 24 * 60 * 60 * 1000;

interface TrialDialogProps {
  open: boolean;
  onClose: () => void;
  /** Called after the trial was started on the server. */
  onStarted: () => void;
}

/** "Start your free trial": shows exactly when it starts and ends, then confirms or cancels. */
export function TrialDialog({ open, onClose, onStarted }: TrialDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [from, setFrom] = useState(() => new Date());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setFrom(new Date()); // "now", at the moment the dialog opens
      setError('');
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const to = new Date(from.getTime() + TRIAL_DAYS * DAY);

  async function confirm() {
    setPending(true);
    setError('');
    try {
      await api.post('/trial/start');
      onStarted();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not start the free trial.');
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="trial-title"
      onClose={onClose}
      onCancel={(e) => pending && e.preventDefault()}
    >
      <h2 id="trial-title" className={styles.title}>
        Start your {TRIAL_DAYS}-day free trial
      </h2>
      <dl className={styles.times}>
        <dt>From</dt>
        <dd>{dateTime.format(from)}</dd>
        <dt>To</dt>
        <dd>{dateTime.format(to)}</dd>
      </dl>
      <p className={styles.text}>
        This free trial expires in {TRIAL_DAYS} days, on <strong>{dateTime.format(to)}</strong>. You
        get full Pro access, and no card is needed. When it ends, choose a paid plan to keep going.
      </p>
      {error && <Alert variant="error">{error}</Alert>}
      <div className={styles.actions}>
        <Button onClick={() => void confirm()} disabled={pending}>
          {pending ? 'Starting…' : 'Confirm'}
        </Button>
        <Button variant="secondary" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
      </div>
    </dialog>
  );
}
