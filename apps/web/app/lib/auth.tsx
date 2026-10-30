import type { PublicUser } from '@narua/shared';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from './api';

/**
 * - loading: checking the session
 * - authenticated: fully signed in
 * - twoFactor: password accepted, waiting for the authenticator code (admins)
 * - guest: signed out
 */
type AuthStatus = 'loading' | 'authenticated' | 'twoFactor' | 'guest';

interface AuthState {
  user: PublicUser | null;
  status: AuthStatus;
  /** Call after login or any change to the user's details. */
  setUser: (user: PublicUser | null) => void;
  /** Call when login says an authenticator code is needed. */
  setTwoFactorPending: () => void;
  /** Re-reads the signed-in user from the API. */
  refresh: () => Promise<void>;
  /** Ends the session and fully reloads into `redirectTo`, clearing everything held in memory. */
  logout: (redirectTo?: string) => Promise<void>;
  /** Full-page navigation after the account is gone (deleted), for the same reason as logout. */
  leave: (redirectTo: string) => void;
}

const AuthContext = createContext<AuthState | null>(null);

interface MeResponse {
  user: PublicUser | null;
  twoFactorRequired?: boolean;
}

/** Who is signed in. Network errors count as signed out. */
async function fetchMe(): Promise<MeResponse> {
  try {
    return await api.get<MeResponse>('/auth/me');
  } catch {
    return { user: null };
  }
}

/**
 * Knows who is signed in. The session itself lives in an httpOnly cookie the browser
 * sends automatically; this only keeps a copy of the public user details for the UI.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');

  const apply = useCallback((next: PublicUser | null) => {
    setUser(next);
    setStatus(next ? 'authenticated' : 'guest');
  }, []);

  const applyMe = useCallback(
    (me: MeResponse) => {
      if (!me.user && me.twoFactorRequired) {
        setUser(null);
        setStatus('twoFactor');
      } else apply(me.user);
    },
    [apply],
  );

  const refresh = useCallback(async () => applyMe(await fetchMe()), [applyMe]);

  useEffect(() => {
    let active = true;
    fetchMe().then((me) => {
      if (active) applyMe(me);
    });
    return () => {
      active = false;
    };
  }, [applyMe]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      status,
      setUser: apply,
      setTwoFactorPending() {
        setUser(null);
        setStatus('twoFactor');
      },
      refresh,
      async logout(redirectTo = '/login') {
        await api.post('/auth/logout').catch(() => undefined);
        window.location.replace(redirectTo);
      },
      leave(redirectTo) {
        window.location.replace(redirectTo);
      },
    }),
    [user, status, apply, refresh],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthState {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
