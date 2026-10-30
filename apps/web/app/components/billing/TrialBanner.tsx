import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { BillingSummary } from '@narua/shared';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { api, ApiError } from '~/lib/api';
import styles from './TrialBanner.module.css';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' });

/**
 * Inside the dashboard's subscription panel: which plan the user has, when the free trial expires, and
 * "Continue subscription?" Yes goes to the plans page, No ends the trial now.
 */
export function TrialBanner({
  summary,
  onChanged,
}: {
  summary: BillingSummary;
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (!summary.freeTrial) return null;
  const ends = dateTime.format(new Date(summary.freeTrial.endsAt));

  async function endTrial() {
    setPending(true);
    setError('');
    try {
      await api.post('/trial/cancel');
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not end the free trial.');
      setPending(false);
    }
  }

  return (
    <div className={styles.banner} role="status">
      <p className={styles.line}>
        <strong>Free trial</strong> · Pro access · expires <strong>{ends}</strong>
      </p>
      {confirming ? (
        <div className={styles.confirm}>
          <p className={styles.line}>
            End your free trial now? You&apos;ll lose access straight away. Your tasks stay saved.
          </p>
          {error && <Alert variant="error">{error}</Alert>}
          <div className={styles.actions}>
            <Button variant="danger" size="sm" onClick={() => void endTrial()} disabled={pending}>
              {pending ? 'Ending…' : 'Yes, end my trial'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirming(false)}
              disabled={pending}
            >
              Keep it
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.actions}>
          <span className={styles.question}>Continue subscription?</span>
          <Button size="sm" onClick={() => navigate('/plans')}>
            Yes
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
            No
          </Button>
        </div>
      )}
    </div>
  );
}
