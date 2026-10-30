import { Link } from 'react-router';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { ButtonLink } from '~/components/ui/Button/Button';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import styles from './auth-pages.module.css';
import { useLinkAction } from '~/lib/useLinkToken';

export const meta = () => pageMeta('Activate your account');

export default function VerifyEmail() {
  const state = useLinkAction('/auth/verify-email');

  if (state.status === 'working') return <Loading label="Activating your account…" />;

  if (state.status === 'done') {
    return (
      <AuthCard title="Account activated" subtitle="Your email is confirmed. You can now sign in.">
        <ButtonLink href="/login?notice=activated" size="lg" fullWidth>
          Sign in
        </ButtonLink>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Activation link not valid" footer={<Link to="/login">Back to sign in</Link>}>
      <Alert variant="error">{state.error}</Alert>
      <p className={styles.muted}>
        Already activated? Just sign in. Otherwise, try to sign in and choose “Resend activation
        email”.
      </p>
    </AuthCard>
  );
}
