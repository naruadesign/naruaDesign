import { loginSchema, twoFactorCodeSchema, type PublicUser } from '@narua/shared';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Checkbox } from '~/components/ui/Checkbox/Checkbox';
import { FormField } from '~/components/ui/FormField/FormField';
import { PasswordField } from '~/components/ui/PasswordField/PasswordField';
import { pageMeta } from '~/content/site';
import { api } from '~/lib/api';
import { useAuth } from '~/lib/auth';
import { useApiForm } from '~/lib/useApiForm';
import styles from './auth-pages.module.css';

export const meta = () => pageMeta('Sign in');

/** Messages shown after being redirected here from another flow, e.g. /login?notice=activated */
const notices: Record<string, string> = {
  activated: 'Your account is active. Sign in to continue.',
  reset: 'Your password was changed. Sign in with your new password.',
  deleted: 'Your account has been deleted.',
  'email-changed': 'Your email address was updated. Sign in with your new email.',
};

function readForm(form: HTMLFormElement) {
  const data = new FormData(form);
  return {
    email: String(data.get('email') ?? ''),
    password: String(data.get('password') ?? ''),
    remember: data.get('remember') === 'on',
  };
}

export default function Login() {
  const [params] = useSearchParams();
  const { setUser, setTwoFactorPending, status, logout } = useAuth();
  const [email, setEmail] = useState('');
  const [resent, setResent] = useState(false);
  const notice = notices[params.get('notice') ?? ''];

  const { handleSubmit, pending, errors, formError, errorCode } = useApiForm({
    schema: loginSchema,
    getValues: readForm,
    async onSubmit(values) {
      setEmail(values.email);
      setResent(false);
      const res = await api.post<{ user: PublicUser | null; twoFactorRequired?: boolean }>(
        '/auth/login',
        values,
      );
      if (res.twoFactorRequired) return setTwoFactorPending();
      // GuestOnly (the layout around this page) then redirects to ?next= or the dashboard.
      setUser(res.user);
    },
  });

  if (status === 'twoFactor') {
    return <TwoFactorStep onDone={setUser} onCancel={() => void logout('/login')} />;
  }

  return (
    <AuthCard
      title="Sign in"
      subtitle="Welcome back to Narua."
      footer={
        <>
          New here? <Link to="/register">Create an account</Link>
        </>
      }
    >
      {notice && <Alert variant="success">{notice}</Alert>}
      <form onSubmit={handleSubmit} noValidate>
        <FormField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          error={errors.email}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          required
          error={errors.password}
        />
        <div className={styles.row}>
          <Checkbox name="remember">Remember me</Checkbox>
          <Link to="/forgot-password" className={styles.smallLink}>
            Forgot password?
          </Link>
        </div>

        {formError && (
          <Alert variant="error">
            {formError}
            {errorCode === 'EMAIL_NOT_VERIFIED' && !resent && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={() =>
                    void api
                      .post('/auth/resend-verification', { email })
                      .finally(() => setResent(true))
                  }
                  className={styles.linkButton}
                >
                  Resend activation email
                </button>
              </>
            )}
          </Alert>
        )}
        {resent && <Alert variant="success">A new activation link is on its way.</Alert>}

        <Button type="submit" size="lg" fullWidth disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthCard>
  );
}

/** Second sign-in step for accounts with an authenticator app (admins). */
function TwoFactorStep({
  onDone,
  onCancel,
}: {
  onDone: (user: PublicUser) => void;
  onCancel: () => void;
}) {
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: twoFactorCodeSchema,
    async onSubmit(values) {
      const { user } = await api.post<{ user: PublicUser }>('/auth/2fa/verify', values);
      onDone(user);
    },
  });

  return (
    <AuthCard
      title="Enter your code"
      subtitle="Open your authenticator app and enter the 6-digit code for Narua Design."
      footer={
        <button type="button" className={styles.linkButton} onClick={onCancel}>
          Cancel and sign out
        </button>
      }
    >
      <form onSubmit={handleSubmit} noValidate>
        <FormField
          label="Authentication code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          hint="Lost your phone? Enter one of your recovery codes instead (like abcd-efgh)."
          error={errors.code}
        />
        {formError && !errors.code && <Alert variant="error">{formError}</Alert>}
        <Button type="submit" size="lg" fullWidth disabled={pending}>
          {pending ? 'Checking…' : 'Verify'}
        </Button>
      </form>
    </AuthCard>
  );
}
