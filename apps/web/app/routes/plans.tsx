import { useNavigate } from 'react-router';
import { ChoosePlan } from '~/components/billing/PlanCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { ButtonLink } from '~/components/ui/Button/Button';
import { Container } from '~/components/ui/Container/Container';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { useBillingSummary } from '~/lib/billing';
import styles from './account-pages.module.css';

export const meta = () => pageMeta('Choose a plan');

/** Where "Continue subscription? Yes" leads: the paid plans (the free trial is hidden once used). */
export default function Plans() {
  const { summary, error } = useBillingSummary();
  const navigate = useNavigate();

  return (
    <Container className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Choose a plan</h1>
          <p className={styles.subtitle}>Pick the plan that fits. You can cancel any time.</p>
        </div>
        <ButtonLink href="/dashboard" variant="secondary" size="sm">
          Back to dashboard
        </ButtonLink>
      </header>
      {error && <Alert variant="error">{error}</Alert>}
      {!summary && !error && <Loading />}
      {summary && (
        <ChoosePlan
          summary={summary}
          onTrialStarted={() => navigate('/dashboard', { replace: true })}
        />
      )}
    </Container>
  );
}
