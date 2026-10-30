import { passwordSchema } from '@narua/shared';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { PasswordField } from '~/components/ui/PasswordField/PasswordField';
import { pageMeta } from '~/content/site';
import { api } from '~/lib/api';
import { useAuth } from '~/lib/auth';
import { useLinkToken } from '~/lib/useLinkToken';
import { useApiForm } from '~/lib/useApiForm';

export const meta = () => pageMeta('Choose a new password');

const schema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: "Passwords don't match" });

export default function ResetPassword() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema,
    async onSubmit({ password }) {
      await api.post('/auth/reset-password', { token, password });
      setUser(null); // every session was signed out
      navigate('/login?notice=reset', { replace: true });
    },
  });

  if (token === null) {
    return (
      <AuthCard
        title="Link not valid"
        footer={<Link to="/forgot-password">Request a new link</Link>}
      >
        <Alert variant="error">
          This reset link is incomplete. Please use the link from your email.
        </Alert>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password" footer={<Link to="/login">Back to sign in</Link>}>
      <form onSubmit={handleSubmit} noValidate>
        <PasswordField
          label="New password"
          name="password"
          autoComplete="new-password"
          required
          showRules
          error={errors.password}
        />
        <PasswordField
          label="Confirm new password"
          name="confirm"
          autoComplete="new-password"
          required
          error={errors.confirm}
        />
        {formError && (
          <Alert variant="error">
            {formError} <Link to="/forgot-password">Request a new link</Link>
          </Alert>
        )}
        <Button type="submit" size="lg" fullWidth disabled={pending}>
          {pending ? 'Saving…' : 'Set new password'}
        </Button>
      </form>
    </AuthCard>
  );
}
