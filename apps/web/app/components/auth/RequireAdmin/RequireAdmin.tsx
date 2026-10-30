import { isAdminRole } from '@narua/shared';
import { Navigate, Outlet, useLocation } from 'react-router';
import { Loading } from '~/components/ui/Loading/Loading';
import { useAuth } from '~/lib/auth';

/**
 * Layout route for /admin/*. Signed-out visitors go to login; clients to their dashboard;
 * admins without an authenticator app to the 2FA setup page. (The API enforces all of this.)
 */
export default function RequireAdmin() {
  const { status, user } = useAuth();
  const { pathname, search } = useLocation();

  if (status === 'loading') return <Loading />;
  if (status !== 'authenticated' || !user) {
    return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  }
  if (!isAdminRole(user.role)) return <Navigate to="/dashboard" replace />;
  if (!user.twoFactorEnabled && pathname !== '/admin/setup-2fa') {
    return <Navigate to="/admin/setup-2fa" replace />;
  }
  return <Outlet />;
}
