import { ChangeEmailForm } from '~/components/account/ChangeEmailForm';
import { ChangePasswordForm } from '~/components/account/ChangePasswordForm';
import { DangerZone } from '~/components/account/DangerZone';
import { ProfileForm } from '~/components/account/ProfileForm';
import { SessionsList } from '~/components/account/SessionsList';
import { SubscriptionCard } from '~/components/account/SubscriptionCard';
import { ButtonLink } from '~/components/ui/Button/Button';
import { Container } from '~/components/ui/Container/Container';
import { pageMeta } from '~/content/site';
import { useAuth } from '~/lib/auth';
import styles from './account-pages.module.css';

export const meta = () => pageMeta('Account settings');

export default function Account() {
  const { user } = useAuth();
  if (!user) return null;

  return (
    <Container size="md" className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Account settings</h1>
          <p className={styles.subtitle}>Manage your details, password and devices.</p>
        </div>
        <ButtonLink href="/dashboard" variant="secondary" size="sm">
          Back to dashboard
        </ButtonLink>
      </header>

      <div className={styles.stack}>
        <ProfileForm user={user} />
        <ChangeEmailForm currentEmail={user.email} />
        <ChangePasswordForm />
        <div id="subscription" className={styles.anchor}>
          <SubscriptionCard />
        </div>
        <SessionsList />
        <DangerZone />
      </div>
    </Container>
  );
}
