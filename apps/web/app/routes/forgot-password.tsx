import { emailOnlySchema } from '@narua/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { FormField } from '~/components/ui/FormField/FormField';
import { pageMeta } from '~/content/site';
import { api } from '~/lib/api';
import { useApiForm } from '~/lib/useApiForm';

export const meta = () => pageMeta('Reset your password');

export default function ForgotPassword() {
  const [sent, setSent] = useState(false);
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: emailOnlySchema,
    async onSubmit(values) {
      await api.post('/auth/forgot-password', values);
      setSent(true);
    },
  });

  return (
    <AuthCard
      title="Reset your password"
      subtitle="Enter your email and we'll send you a link to choose a new password."
      footer={<Link to="/login">Back to sign in</Link>}
    >
      {sent ? (
        <Alert variant="success">
          If an account exists for that email, a reset link is on its way. It expires in 1 hour.
        </Alert>
      ) : (
        <form onSubmit={handleSubmit} noValidate>
          <FormField
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            error={errors.email}
          />
          {formError && <Alert variant="error">{formError}</Alert>}
          <Button type="submit" size="lg" fullWidth disabled={pending}>
            {pending ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
