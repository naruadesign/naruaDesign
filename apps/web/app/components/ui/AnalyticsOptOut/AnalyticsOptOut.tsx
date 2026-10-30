import { useSyncExternalStore } from 'react';
import { Checkbox } from '~/components/ui/Checkbox/Checkbox';
import { isOptedOut, setOptOut, subscribeOptOut } from '~/lib/analytics';

/** "Don't count my visits": stored in this browser only (shown on the Privacy page). */
export function AnalyticsOptOut() {
  // The pre-rendered page always starts unticked; the browser's saved choice appears right after.
  const optedOut = useSyncExternalStore(subscribeOptOut, isOptedOut, () => false);

  return (
    <Checkbox
      name="analytics-opt-out"
      checked={optedOut}
      onChange={(e) => setOptOut(e.target.checked)}
    >
      Do not count my visits to this website (saved in this browser only).
    </Checkbox>
  );
}
