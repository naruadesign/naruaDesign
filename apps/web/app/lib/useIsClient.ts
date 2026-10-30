import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * False while the page is being pre-built or hydrated, true once it runs in the browser. Use it
 * for values only the browser knows (time zone, language) so the pre-built HTML always matches.
 */
export function useIsClient() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
