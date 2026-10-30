/**
 * Browser side of the debug log. When the server says logging is on (local and staging), clicks,
 * page changes, form submits, API calls and errors are sent in small batches to /api/log and end
 * up in the same daily file as the server's own lines. Nothing typed into a field is ever sent.
 */

export type ClientLogKind = 'navigate' | 'click' | 'submit' | 'api' | 'error' | 'render' | 'info';

export interface ClientLogEvent {
  kind: ClientLogKind;
  /** The source file or page module the event came from, e.g. "TaskPanel.tsx". */
  file?: string;
  action: string;
  path?: string;
  detail?: Record<string, string | number | boolean>;
}

const FLUSH_MS = 2000;
const MAX_QUEUE = 200;
const BATCH = 50;

let enabled = false;
let debug = false;
let started = false;
let queue: ClientLogEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let currentFile = 'app';

export const clientLogEnabled = () => enabled;
export const clientLogDebug = () => debug;
/** The page module the visitor is on (set by <ClientLogger>), used as the "file" of clicks. */
export const setCurrentFile = (file: string) => {
  currentFile = file;
};

const cut = (text: string, max = 160) => (text.length > max ? `${text.slice(0, max)}…` : text);
const here = () => (typeof location === 'undefined' ? undefined : location.pathname);

/** Adds an event to the next batch. Does nothing while logging is off. */
export function logEvent(event: ClientLogEvent) {
  if (!enabled) return;
  if (queue.length >= MAX_QUEUE) queue.shift();
  queue.push({ ...event, action: cut(event.action, 200), path: event.path ?? here() });
  timer ??= setTimeout(() => void flush(), FLUSH_MS);
}

/** Sends everything waiting. Uses `keepalive` so it also works while the page is closing. */
export async function flush() {
  if (timer) clearTimeout(timer);
  timer = undefined;
  while (queue.length) {
    const events = queue.slice(0, BATCH);
    queue = queue.slice(BATCH);
    try {
      await fetch('/api/log', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
      });
    } catch {
      return; // the log is a debugging aid: never disturb the page
    }
  }
}

/** A short, safe description of what was clicked: its kind and visible name, never a value. */
export function describeTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest('button, a, [role="tab"], [role="button"], summary, select, label');
  if (!el) return null;
  const tag = el.tagName.toLowerCase();
  const name = el.getAttribute('aria-label') ?? (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const href = tag === 'a' ? (el.getAttribute('href') ?? '').split('?')[0] : '';
  const role = el.getAttribute('role') ?? tag;
  return `${role}${name ? ` "${cut(name, 60)}"` : ''}${href ? ` → ${href}` : ''}`;
}

function describeForm(form: HTMLFormElement): string {
  return (
    form.getAttribute('aria-label') ||
    form.id ||
    form.getAttribute('action') ||
    form.querySelector('button[type="submit"]')?.textContent?.trim() ||
    'form'
  );
}

/** Asks the server whether logging is on, and if so starts listening. Safe to call twice. */
export async function startClientLog() {
  if (started || typeof window === 'undefined') return;
  started = true;
  try {
    const res = await fetch('/api/log/config', { credentials: 'same-origin' });
    if (!res.ok) return;
    const config = (await res.json()) as { enabled?: boolean; debug?: boolean };
    enabled = Boolean(config.enabled);
    debug = Boolean(config.debug);
  } catch {
    return;
  }
  if (!enabled) return;

  document.addEventListener(
    'click',
    (event) => {
      const what = describeTarget(event.target);
      if (what) logEvent({ kind: 'click', file: currentFile, action: what });
    },
    true,
  );
  document.addEventListener(
    'submit',
    (event) => {
      if (event.target instanceof HTMLFormElement) {
        logEvent({ kind: 'submit', file: currentFile, action: describeForm(event.target) });
      }
    },
    true,
  );
  window.addEventListener('error', (event) =>
    logEvent({
      kind: 'error',
      file: cut(event.filename ?? '', 120),
      action: cut(event.message || 'script error'),
      detail: { line: event.lineno ?? 0 },
    }),
  );
  window.addEventListener('unhandledrejection', (event) =>
    logEvent({
      kind: 'error',
      action: `unhandled rejection: ${cut(String((event.reason as Error)?.message ?? event.reason))}`,
    }),
  );
  window.addEventListener('pagehide', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
  logEvent({ kind: 'info', action: 'page loaded', file: currentFile });
}

/** For tests: forget everything. */
export function resetClientLog() {
  enabled = false;
  debug = false;
  started = false;
  queue = [];
  if (timer) clearTimeout(timer);
  timer = undefined;
  currentFile = 'app';
}
