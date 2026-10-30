import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { leavePage, startAnalytics, trackPageview } from '~/lib/analytics';

/** Renders nothing. Counts views of the public pages (see lib/analytics.ts). */
export function PageviewTracker() {
  const { pathname } = useLocation();

  useEffect(() => startAnalytics(), []);
  useEffect(() => {
    trackPageview(pathname);
    return () => leavePage();
  }, [pathname]);

  return null;
}
