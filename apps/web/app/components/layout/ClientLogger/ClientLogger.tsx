import { useEffect, useRef } from 'react';
import { useLocation, useMatches } from 'react-router';
import { logEvent, setCurrentFile, startClientLog } from '~/lib/clientLog';

/** Renders nothing. Starts the browser debug log and records every page change. */
export function ClientLogger() {
  const { pathname } = useLocation();
  const matches = useMatches();
  const previous = useRef<string | null>(null);
  // The page module (e.g. "routes/dashboard") is the "file" shown for clicks on that page.
  const file = `${matches.at(-1)?.id ?? 'app'}.tsx`;

  useEffect(() => {
    void startClientLog();
  }, []);

  useEffect(() => {
    setCurrentFile(file);
    logEvent({
      kind: 'navigate',
      file,
      path: pathname,
      action: previous.current ? `${previous.current} → ${pathname}` : `open ${pathname}`,
    });
    previous.current = pathname;
  }, [pathname, file]);

  return null;
}
