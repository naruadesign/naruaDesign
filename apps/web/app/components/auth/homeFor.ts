import { isAdminRole, type PublicUser } from '@narua/shared';

/** Where a user lands after signing in: admins go to the admin panel, clients to their dashboard. */
export function homeFor(user: PublicUser | null): string {
  return user && isAdminRole(user.role) ? '/admin' : '/dashboard';
}
