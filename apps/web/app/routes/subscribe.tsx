import { checkoutSchema, PLAN_NAMES } from '@narua/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AuthCard } from '~/components/auth/AuthCard/AuthCard';
import { Alert } from '~/components/ui/Alert/Alert';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { ApiError } from '~/lib/api';
import { startCheckout } from '~/lib/billing';

export const meta = () => pageMeta('Subscribe');

/**
 * /subscribe?plan=pro&interval=month — the pricing page buttons link here. Visitors who aren't
 * signed in are sent to /login first (RequireAuth) and come back; then we hand over to Stripe.
 */
export default function Subscribe() {
  const [params] = useSearchParams();
  const parsed = checkoutSchema.safeParse({
    plan: params.get('plan'),
    interval: params.get('interval'),
  });
  const [error, setError] = useState(parsed.success ? '' : 'That plan does not exist.');
  const started = useRef(false);

  useEffect(() => {
    if (!parsed.success || started.current) return;
    started.current = true;
    startCheckout(parsed.data.plan, parsed.data.interval).catch((e: unknown) =>
      setError(e instanceof ApiError ? e.message : 'Could not start checkout.'),
    );
  }, [parsed.success, parsed.data?.plan, parsed.data?.interval]);

  if (!error) {
    const name = parsed.success ? PLAN_NAMES[parsed.data.plan] : '';
    return <Loading label={`Taking you to secure checkout for ${name}…`} />;
  }

  return (
    <AuthCard title="Couldn't start checkout" footer={<Link to="/dashboard">Go to dashboard</Link>}>
      <Alert variant="error">{error}</Alert>
    </AuthCard>
  );
}
