import { ChoosePlan } from '~/components/billing/PlanCard';
import { SubscriptionPanel } from '~/components/billing/SubscriptionPanel';
import { TaskWorkspace } from '~/components/projects/TaskWorkspace';
import { Alert } from '~/components/ui/Alert/Alert';
import { Container } from '~/components/ui/Container/Container';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { useAuth } from '~/lib/auth';
import { useBillingSummary } from '~/lib/billing';
import styles from './account-pages.module.css';

export const meta = () => pageMeta('Dashboard');

const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'long',
  timeStyle: 'short',
});

/**
 * Paying (or trialing) clients see their plan, projects and details.
 * Everyone else sees only the plans, as agreed.
 */
export default function Dashboard() {
  const { user } = useAuth();
  const { summary, error, reload } = useBillingSummary();
  if (!user) return null;

  return (
    <Container className={styles.page}>
      {summary?.hasAccess && (
        <SubscriptionPanel summary={summary} onChanged={() => void reload()} />
      )}
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Dashboard</h1>
        </div>
      </header>

      {summary?.deactivateAt && !summary.hasAccess && (
        <Alert variant="error">
          You&apos;ve already used your free trial. If you don&apos;t switch to a paid plan before{' '}
          <strong>{dateTimeFormat.format(new Date(summary.deactivateAt))}</strong>, your account
          will be deactivated.
        </Alert>
      )}
      {error && <Alert variant="error">{error}</Alert>}
      {!summary && !error && <Loading />}
      {summary && !summary.hasAccess && (
        <ChoosePlan summary={summary} onTrialStarted={() => void reload()} />
      )}
      {summary?.hasAccess && <TaskWorkspace />}
    </Container>
  );
}
