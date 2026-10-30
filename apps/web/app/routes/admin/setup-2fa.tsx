import { twoFactorCodeSchema, type TwoFactorSetup } from '@narua/shared';
import { useEffect, useRef, useState } from 'react';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button, ButtonLink } from '~/components/ui/Button/Button';
import { FormField } from '~/components/ui/FormField/FormField';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { api, ApiError } from '~/lib/api';
import { useAuth } from '~/lib/auth';
import { useApiForm } from '~/lib/useApiForm';
import styles from './setup-2fa.module.css';

export const meta = () => pageMeta('Set up two-factor sign-in');

/** Admins must add an authenticator app before using the admin panel. */
export default function SetupTwoFactor() {
  const { user, refresh, logout } = useAuth();
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current || user?.twoFactorEnabled) return;
    started.current = true;
    api
      .post<TwoFactorSetup>('/account/2fa/setup')
      .then(setSetup)
      .catch((e: unknown) =>
        setError(e instanceof ApiError ? e.message : 'Could not start setup.'),
      );
  }, [user?.twoFactorEnabled]);

  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: twoFactorCodeSchema,
    async onSubmit(values) {
      const res = await api.post<{ recoveryCodes: string[] }>('/account/2fa/enable', values);
      setCodes(res.recoveryCodes);
      await refresh(); // the rest of the app now knows 2FA is on
    },
  });

  if (codes) {
    return (
      <AuthCard title="Save your recovery codes" subtitle="Two-factor sign-in is on.">
        <Alert variant="info">
          If you lose your phone, each of these codes lets you sign in once. Store them somewhere
          safe (e.g. a password manager). They won&apos;t be shown again.
        </Alert>
        <ul className={styles.codes}>
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}
        >
          Copy codes
        </Button>
        <ButtonLink href="/admin" size="lg" fullWidth>
          I&apos;ve saved them — continue
        </ButtonLink>
      </AuthCard>
    );
  }

  if (user?.twoFactorEnabled) {
    return (
      <AuthCard title="Two-factor sign-in is on">
        <ButtonLink href="/admin" size="lg" fullWidth>
          Go to admin
        </ButtonLink>
      </AuthCard>
    );
  }

  if (error)
    return (
      <AuthCard title="Two-factor sign-in">
        <Alert variant="error">{error}</Alert>
      </AuthCard>
    );
  if (!setup) return <Loading />;

  return (
    <AuthCard
      footer={
        <button type="button" className={styles.signOut} onClick={() => void logout()}>
          Sign out
        </button>
      }
      title="Set up two-factor sign-in"
      subtitle="Required for admins. Use Google Authenticator, Microsoft Authenticator, 1Password or similar."
    >
      <ol className={styles.steps}>
        <li>Open your authenticator app and scan this code:</li>
      </ol>
      <img
        src={setup.qrDataUrl}
        alt="QR code for your authenticator app"
        className={styles.qr}
        width={220}
        height={220}
      />
      <details className={styles.manual}>
        <summary>Can&apos;t scan? Enter this key instead</summary>
        <code>{setup.secret}</code>
      </details>
      <form onSubmit={handleSubmit} noValidate>
        <FormField
          label="Then enter the 6-digit code it shows"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          error={errors.code}
        />
        {formError && !errors.code && <Alert variant="error">{formError}</Alert>}
        <Button type="submit" size="lg" fullWidth disabled={pending}>
          {pending ? 'Checking…' : 'Turn on two-factor sign-in'}
        </Button>
      </form>
    </AuthCard>
  );
}
