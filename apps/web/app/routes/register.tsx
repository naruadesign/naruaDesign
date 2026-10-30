import { registerSchema } from '@narua/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Checkbox } from '~/components/ui/Checkbox/Checkbox';
import { FormField } from '~/components/ui/FormField/FormField';
import { PasswordField } from '~/components/ui/PasswordField/PasswordField';
import { PhoneField } from '~/components/ui/PhoneField/PhoneField';
import { pageMeta } from '~/content/site';
import styles from './auth-pages.module.css';
import { api } from '~/lib/api';
import { useApiForm } from '~/lib/useApiForm';

export const meta = () => pageMeta('Create account');

function readForm(form: HTMLFormElement) {
  const data = new FormData(form);
  return {
    email: String(data.get('email') ?? ''),
    phoneCountry: String(data.get('phoneCountry') ?? ''),
    phone: String(data.get('phone') ?? ''),
    password: String(data.get('password') ?? ''),
    acceptTerms: data.get('acceptTerms') === 'on',
  };
}

export default function Register() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: registerSchema,
    getValues: readForm,
    async onSubmit(values) {
      await api.post('/auth/register', values);
      setSentTo(values.email.trim());
    },
  });

  if (sentTo) return <CheckYourEmail email={sentTo} />;

  return (
    <AuthCard
      title="Create your account"
      subtitle="Start with the free Starter plan. Upgrade any time."
      footer={
        <>
          Already have an account? <Link to="/login">Sign in</Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate>
        <FormField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          error={errors.email}
        />
        <PhoneField error={errors.phone ?? errors.phoneCountry} />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          required
          showRules
          error={errors.password}
        />
        <Checkbox name="acceptTerms" error={errors.acceptTerms}>
          I agree to the{' '}
          <Link to="/terms" target="_blank">
            Terms &amp; Conditions
          </Link>{' '}
          and{' '}
          <Link to="/privacy" target="_blank">
            Privacy Policy
          </Link>
          .
        </Checkbox>
        {formError && <Alert variant="error">{formError}</Alert>}
        <Button type="submit" size="lg" fullWidth disabled={pending}>
          {pending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthCard>
  );
}

function CheckYourEmail({ email }: { email: string }) {
  const [resent, setResent] = useState(false);
  return (
    <AuthCard
      title="Check your email"
      subtitle={
        <>
          We sent an activation link to <strong>{email}</strong>. Click it to activate your account,
          then sign in.
        </>
      }
      footer={<Link to="/login">Back to sign in</Link>}
    >
      <p className={styles.muted}>
        The link expires in 24 hours. Can't find it? Check your spam folder.
      </p>
      {resent ? (
        <Alert variant="success">
          If the account still needs activating, a new link is on its way.
        </Alert>
      ) : (
        <Button
          variant="primary"
          onClick={() =>
            void api.post('/auth/resend-verification', { email }).finally(() => setResent(true))
          }
        >
          Resend activation email
        </Button>
      )}
    </AuthCard>
  );
}
