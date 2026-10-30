import { Navigate, Outlet, useSearchParams } from 'react-router';
import { homeFor } from '~/components/auth/homeFor';
import { safeNext } from '~/components/auth/safeNext';
import { Loading } from '~/components/ui/Loading/Loading';
import { useAuth } from '~/lib/auth';

/**
 * Layout route for login/register. Signed-in users are sent on to ?next= (the page they
 * originally asked for) or their dashboard. This is also what moves people on after login.
 */
export default function GuestOnly() {
  const { status, user } = useAuth();
  const [params] = useSearchParams();
  if (status === 'loading') return <Loading />;
  if (status === 'authenticated')
    return <Navigate to={safeNext(params.get('next'), homeFor(user))} replace />;
  return <Outlet />;
}
