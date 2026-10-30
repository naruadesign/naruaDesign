import { useEffect, useRef } from 'react';
import { clientLogDebug, logEvent } from './clientLog';

/**
 * Debug aid: writes "render #n" and which props changed to the log. Only active when the server
 * runs the log in debug mode (ACTION_LOG=debug) on local or staging; otherwise it does nothing.
 * Usage: `useRenderLog('TaskPanel.tsx', { taskId, tab })`.
 */
export function useRenderLog(file: string, props: Record<string, unknown> = {}) {
  const count = useRef(0);
  const previous = useRef<Record<string, unknown>>({});

  useEffect(() => {
    if (!clientLogDebug()) return;
    count.current += 1;
    const changed = Object.keys(props).filter(
      (key) => !Object.is(props[key], previous.current[key]),
    );
    previous.current = props;
    logEvent({
      kind: 'render',
      file,
      action: `render #${count.current}`,
      detail: changed.length ? { changed: changed.join(',') } : undefined,
    });
  });
}
