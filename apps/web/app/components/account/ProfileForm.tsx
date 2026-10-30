import { formatNational, updateProfileSchema, type PublicUser } from '@narua/shared';
import { useState } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { PhoneField } from '~/components/ui/PhoneField/PhoneField';
import { api } from '~/lib/api';
import { useAuth } from '~/lib/auth';
import { useApiForm } from '~/lib/useApiForm';
import styles from './account.module.css';

export function ProfileForm({ user }: { user: PublicUser }) {
  const { setUser } = useAuth();
  const [saved, setSaved] = useState(false);
  const { handleSubmit, pending, errors, formError } = useApiForm({
    schema: updateProfileSchema,
    async onSubmit(values) {
      setSaved(false);
      const res = await api.patch<{ user: PublicUser }>('/account/profile', values);
      setUser(res.user);
      setSaved(true);
    },
  });

  return (
    <Card title="Profile">
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <p className={styles.readonly}>
          Email: <strong>{user.email}</strong>
        </p>
        <PhoneField
          defaultCountry={user.phoneCountry}
          defaultPhone={formatNational(user.phoneE164)}
          error={errors.phone ?? errors.phoneCountry}
        />
        {formError && <Alert variant="error">{formError}</Alert>}
        {saved && <Alert variant="success">Phone number saved.</Alert>}
        <div className={styles.actions}>
          <Button type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
