import { useSyncExternalStore } from 'react';

/**
 * One WebSocket (`/api/ws`, same origin) shared by every component on the page. The server only sends
 * small signals ("this task has a new message", "the other side is typing"); components then read the
 * data through the normal API. If the socket is down (blocked, offline, server restarting) components
 * fall back to polling, and this module keeps reconnecting in the background.
 */
export type RealtimeEvent =
  | { type: 'ready' }
  | { type: 'task-message'; taskId: string }
  | { type: 'typing'; taskId: string; side: 'client' | 'team' };

type Listener = (event: RealtimeEvent) => void;

const listeners = new Map<string, Set<Listener>>();
const statusListeners = new Set<() => void>();
let socket: WebSocket | null = null;
let connected = false;
let retries = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

function setConnected(value: boolean) {
  if (connected === value) return;
  connected = value;
  statusListeners.forEach((notify) => notify());
}

function send(message: object) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function connect() {
  if (socket || listeners.size === 0 || typeof WebSocket === 'undefined') return;
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${scheme}://${location.host}/api/ws`);
  socket = ws;

  ws.onopen = () => {
    retries = 0;
    for (const taskId of listeners.keys()) send({ type: 'subscribe', taskId });
  };
  ws.onmessage = (message) => {
    let event: RealtimeEvent | { type: string };
    try {
      event = JSON.parse(String(message.data));
    } catch {
      return;
    }
    if (event.type === 'ready') {
      setConnected(true);
      // Anything that happened while the socket was down: let every listener catch up.
      listeners.forEach((set) => set.forEach((listener) => listener({ type: 'ready' })));
    } else if (event.type === 'task-message' || event.type === 'typing') {
      const typed = event as Exclude<RealtimeEvent, { type: 'ready' }>;
      listeners.get(typed.taskId)?.forEach((listener) => listener(typed));
    }
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    setConnected(false);
    if (listeners.size === 0) return;
    // 1s, 2s, 4s ... up to 30s, with a little randomness so tabs do not reconnect in lockstep.
    const delay = Math.min(1000 * 2 ** retries++, 30_000) + Math.random() * 500;
    retryTimer = setTimeout(connect, delay);
  };
  ws.onerror = () => ws.close();
}

/** Calls `listener` for live events about one task. Returns the function that stops watching. */
export function watchTask(taskId: string, listener: Listener): () => void {
  let set = listeners.get(taskId);
  if (!set) {
    listeners.set(taskId, (set = new Set()));
    send({ type: 'subscribe', taskId });
  }
  set.add(listener);
  clearTimeout(retryTimer);
  connect();

  return () => {
    set.delete(listener);
    if (set.size > 0) return;
    listeners.delete(taskId);
    send({ type: 'unsubscribe', taskId });
    if (listeners.size === 0) {
      clearTimeout(retryTimer);
      const closing = socket;
      socket = null;
      setConnected(false);
      closing?.close();
    }
  };
}

/** Tells the other side that the user is typing (the server limits how often this is shown). */
export function sendTyping(taskId: string) {
  send({ type: 'typing', taskId });
}

/** True while the socket is open and signed in. Components poll slowly then, quickly otherwise. */
export function useRealtimeConnected() {
  return useSyncExternalStore(
    (notify) => {
      statusListeners.add(notify);
      return () => statusListeners.delete(notify);
    },
    () => connected,
    () => false,
  );
}
