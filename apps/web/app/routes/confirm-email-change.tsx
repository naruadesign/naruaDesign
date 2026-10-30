import { useEffect } from 'react';
import { Link } from 'react-router';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { ButtonLink } from '~/components/ui/Button/Button';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { useAuth } from '~/lib/auth';
import { useLinkAction } from '~/lib/useLinkToken';

export const meta = () => pageMeta('Confirm your new email');

export default function ConfirmEmailChange() {
  const state = useLinkAction('/auth/confirm-email-change');
  const { refresh } = useAuth();

  useEffect(() => {
    if (state.status === 'done') void refresh();
  }, [state.status, refresh]);

  if (state.status === 'working') return <Loading label="Confirming your new email…" />;

  if (state.status === 'done') {
    return (
      <AuthCard title="Email updated" subtitle="Your new email address is confirmed.">
        <ButtonLink href="/account" size="lg" fullWidth>
          Go to account settings
        </ButtonLink>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Link not valid" footer={<Link to="/account">Account settings</Link>}>
      <Alert variant="error">{state.error}</Alert>
    </AuthCard>
  );
}
