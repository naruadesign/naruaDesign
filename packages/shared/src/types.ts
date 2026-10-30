/** Shapes the API returns to the browser. Never include password hashes or tokens here. */

export type UserRole = 'client' | 'admin' | 'owner';

export function isAdminRole(role: UserRole): boolean {
  return role === 'admin' || role === 'owner';
}

export interface PublicUser {
  id: string;
  email: string;
  phoneCountry: string;
  phoneE164: string;
  role: UserRole;
  emailVerified: boolean;
  /** Authenticator app set up (admins must have it). */
  twoFactorEnabled: boolean;
  createdAt: string;
}

export interface PublicSession {
  id: string;
  current: boolean;
  remember: boolean;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
}

/** Machine-readable error codes the web app reacts to. */
export type ApiErrorCode =
  | 'EMAIL_NOT_VERIFIED'
  /** Password was right; now the authenticator code is needed. */
  | 'TWO_FACTOR_REQUIRED'
  /** Admin must set up an authenticator app before using the admin panel. */
  | 'TWO_FACTOR_SETUP_REQUIRED'
  /** Paid plan or active free trial needed (e.g. to view project details). */
  | 'SUBSCRIPTION_REQUIRED';
