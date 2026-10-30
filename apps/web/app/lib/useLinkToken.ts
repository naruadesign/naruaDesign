import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

/**
 * Reads ?token=... from an emailed link, then removes it from the address bar so it isn't
 * kept in browser history or leaked to other sites. Returns null if the link has no token.
 */
export function useLinkToken(): string | null {
  const [token] = useState(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('token'),
  );
  useEffect(() => {
    if (token) window.history.replaceState(null, '', window.location.pathname);
  }, [token]);
  return token;
}

type LinkActionState =
  { status: 'working' } | { status: 'done' } | { status: 'failed'; error: string };

/** For links that just need to be confirmed (activation, email change): POSTs the token once. */
export function useLinkAction(path: string): LinkActionState {
  const token = useLinkToken();
  const [state, setState] = useState<LinkActionState>(() =>
    token
      ? { status: 'working' }
      : {
          status: 'failed',
          error: 'This link is incomplete. Please use the link from your email.',
        },
  );
  const sent = useRef(false);

  useEffect(() => {
    // Guard against React running effects twice in development: tokens are single-use.
    if (!token || sent.current) return;
    sent.current = true;
    api
      .post(path, { token })
      .then(() => setState({ status: 'done' }))
      .catch((error: unknown) =>
        setState({
          status: 'failed',
          error: error instanceof ApiError ? error.message : 'Something went wrong.',
        }),
      );
  }, [path, token]);

  return state;
}
