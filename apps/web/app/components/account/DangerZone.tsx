import { deleteAccountSchema } from '@narua/shared';
import { useState } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button, ButtonLink } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { PasswordField } from '~/components/ui/PasswordField/PasswordField';
import { api } from '~/lib/api';
import { useAuth } from '~/lib/auth';
import { useApiForm } from '~/lib/useApiForm';
import styles from './account.module.css';

export function DangerZone() {
  const [confirming, setConfirming] = useState(false);
  const { leave } = useAuth();
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: deleteAccountSchema,
    async onSubmit(values) {
      await api.delete('/account', values);
      leave('/login?notice=deleted');
    },
  });

  return (
    <Card
      title="Your data"
      description="Download a copy of your data, or permanently delete your account."
      tone="danger"
    >
      <div className={styles.form}>
        <div className={styles.actions}>
          <ButtonLink href="/api/account/export" variant="secondary" download>
            Download my data
          </ButtonLink>
          {!confirming && (
            <Button variant="danger" onClick={() => setConfirming(true)}>
              Delete account…
            </Button>
          )}
        </div>

        {confirming && (
          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            <Alert variant="error">
              This permanently deletes your account and personal data. It cannot be undone.
            </Alert>
            <PasswordField
              label="Enter your password to confirm"
              name="password"
              autoComplete="current-password"
              error={errors.password}
            />
            {formError && !errors.password && <Alert variant="error">{formError}</Alert>}
            <div className={styles.actions}>
              <Button type="submit" variant="danger" disabled={pending}>
                {pending ? 'Deleting…' : 'Permanently delete my account'}
              </Button>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}
