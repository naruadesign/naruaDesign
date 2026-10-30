import { changeEmailSchema } from '@narua/shared';
import { useState } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { FormField } from '~/components/ui/FormField/FormField';
import { PasswordField } from '~/components/ui/PasswordField/PasswordField';
import { api } from '~/lib/api';
import { useApiForm } from '~/lib/useApiForm';
import styles from './account.module.css';

export function ChangeEmailForm({ currentEmail }: { currentEmail: string }) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: changeEmailSchema,
    async onSubmit(values, form) {
      await api.post('/account/change-email', values);
      setSentTo(values.newEmail ?? null);
      form.reset();
    },
  });

  return (
    <Card
      title="Change email"
      description={`You sign in with ${currentEmail}. We'll send a confirmation link to the new address.`}
    >
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <FormField
          label="New email"
          name="newEmail"
          type="email"
          autoComplete="email"
          error={errors.newEmail}
        />
        <PasswordField
          label="Current password"
          name="password"
          autoComplete="current-password"
          error={errors.password}
        />
        {formError && <Alert variant="error">{formError}</Alert>}
        {sentTo && (
          <Alert variant="success">
            Check {sentTo} for a confirmation link. Your email changes once you click it.
          </Alert>
        )}
        <div className={styles.actions}>
          <Button type="submit" disabled={pending}>
            {pending ? 'Sending…' : 'Change email'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
