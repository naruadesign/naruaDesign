import { Navigate, Outlet, useLocation } from 'react-router';
import { Loading } from '~/components/ui/Loading/Loading';
import { useAuth } from '~/lib/auth';

/**
 * Layout route for pages that need a signed-in user. Visitors are sent to /login and
 * brought back afterwards. (The API enforces this too; this is only for a smooth UI.)
 */
export default function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <Loading />;
  if (status !== 'authenticated') {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <Outlet />;
}
