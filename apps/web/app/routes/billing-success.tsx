import type { BillingSummary } from '@narua/shared';
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { ButtonLink } from '~/components/ui/Button/Button';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { api } from '~/lib/api';

export const meta = () => pageMeta('Payment received');

const POLL_EVERY_MS = 2000;
const GIVE_UP_AFTER_MS = 30_000;

/**
 * Stripe sends customers here after paying. The plan is activated by Stripe's webhook (never
 * by this page), which can take a few seconds, so we check until it shows up.
 */
export default function BillingSuccess() {
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const check = () =>
      api
        .get<{ billing: BillingSummary }>('/billing/summary')
        .then(({ billing }) => {
          if (billing.hasAccess) return setSummary(billing);
          if (Date.now() - started > GIVE_UP_AFTER_MS) return setTimedOut(true);
          timer = setTimeout(check, POLL_EVERY_MS);
        })
        .catch(() => setTimedOut(true));
    void check();
    return () => clearTimeout(timer);
  }, []);

  // Paid and confirmed: straight back to the dashboard, which now shows projects.
  if (summary) return <Navigate to="/dashboard" replace />;

  if (timedOut) {
    return (
      <AuthCard title="Payment received" subtitle="We're still confirming it with Stripe.">
        <Alert variant="info">
          This usually takes a few seconds, occasionally a minute. Your dashboard will show the new
          plan as soon as it's confirmed, and we'll email you too.
        </Alert>
        <ButtonLink href="/dashboard" size="lg" fullWidth>
          Go to your dashboard
        </ButtonLink>
      </AuthCard>
    );
  }

  return <Loading label="Confirming your payment…" />;
}
