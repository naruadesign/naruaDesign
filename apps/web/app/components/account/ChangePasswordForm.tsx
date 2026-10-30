import { changePasswordSchema } from '@narua/shared';
import { useState } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { PasswordField } from '~/components/ui/PasswordField/PasswordField';
import { api } from '~/lib/api';
import { useApiForm } from '~/lib/useApiForm';
import styles from './account.module.css';

export function ChangePasswordForm() {
  const [saved, setSaved] = useState(false);
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: changePasswordSchema,
    async onSubmit(values, form) {
      setSaved(false);
      await api.post('/account/change-password', values);
      setSaved(true);
      form.reset();
    },
  });

  return (
    <Card title="Change password" description="Other devices will be signed out.">
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <PasswordField
          label="Current password"
          name="currentPassword"
          autoComplete="current-password"
          error={errors.currentPassword}
        />
        <PasswordField
          label="New password"
          name="newPassword"
          autoComplete="new-password"
          showRules
          error={errors.newPassword}
        />
        {formError && <Alert variant="error">{formError}</Alert>}
        {saved && <Alert variant="success">Password changed. Other devices were signed out.</Alert>}
        <div className={styles.actions}>
          <Button type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Change password'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
