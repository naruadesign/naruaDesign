import { taskMessageSchema, type TaskMessage } from '@narua/shared';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type SubmitEvent,
} from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { api, ApiError } from '~/lib/api';
import { sendTyping, useRealtimeConnected, watchTask } from '~/lib/realtime';
import { useRenderLog } from '~/lib/useRenderLog';
import styles from './TaskChat.module.css';

/** Checking for new messages: quickly without the live connection, rarely as a safety net with it. */
const POLL_MS = 5000;
const POLL_LIVE_MS = 60_000;
/** The typing hint disappears this long after the last signal; we send one at most this often. */
const TYPING_SHOW_MS = 4000;
const TYPING_SEND_MS = 2500;
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface TaskChatProps {
  /** The task whose conversation this is (used for live updates). */
  taskId: string;
  /** API path of the conversation, e.g. /projects/<id>/messages or /admin/tasks/<id>/messages. */
  path: string;
  /** Which side the viewer is on: their own messages are shown on the right. */
  self: 'client' | 'team';
  /** Done tasks keep their conversation but accept no new messages. */
  closed: boolean;
  /** Called when messages from the other side arrive while the chat is open. */
  onIncoming?: () => void;
}

/** Adds new messages to the list, skipping any already shown. */
function merge(current: TaskMessage[], incoming: TaskMessage[]) {
  const known = new Set(current.map((m) => m.id));
  const fresh = incoming.filter((m) => !known.has(m.id));
  return fresh.length ? [...current, ...fresh] : current;
}

/**
 * A simple chat for one task. New messages and "is typing" hints arrive live over the WebSocket;
 * without it the chat checks for new messages every few seconds.
 */
export function TaskChat({ taskId, path, self, closed, onIncoming }: TaskChatProps) {
  const [messages, setMessages] = useState<TaskMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState('');
  const [sending, setSending] = useState(false);
  const last = useRef<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const live = useRealtimeConnected();
  const [otherTyping, setOtherTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typingSentAt = useRef(0);
  useRenderLog('TaskChat.tsx', { path, messages: messages.length, sending, closed });

  const fetchMessages = useCallback(
    async (after: string | null) => {
      const query = after ? `?after=${encodeURIComponent(after)}` : '';
      const res = await api.get<{ messages: TaskMessage[] }>(`${path}${query}`);
      setMessages((current) => {
        const next = merge(current, res.messages);
        // Something new from the other side (not just our own message echoed back).
        if (next !== current && next.slice(current.length).some((m) => m.author !== self)) {
          queueMicrotask(() => onIncoming?.());
        }
        return next;
      });
      setLoaded(true);
      setError('');
    },
    [path, self, onIncoming],
  );

  // Load the conversation, then check for new messages while the tab is visible: every few seconds,
  // or just once a minute as a safety net while the live connection is up (it also re-checks at once
  // whenever the connection (re)opens, so nothing is missed in between).
  useEffect(() => {
    let stopped = false;
    const run = () => {
      if (document.visibilityState === 'hidden') return;
      fetchMessages(last.current).catch((e: unknown) => {
        if (!stopped) setError(e instanceof ApiError ? e.message : 'Could not load the chat.');
      });
    };
    run();
    const timer = setInterval(run, live ? POLL_LIVE_MS : POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [fetchMessages, live]);

  // Live events for this task: a new message (fetch it now) or the other side typing.
  useEffect(() => {
    const stop = watchTask(taskId, (event) => {
      if (event.type === 'task-message') {
        clearTimeout(typingTimer.current);
        setOtherTyping(false);
        fetchMessages(last.current).catch(() => undefined);
      } else if (event.type === 'typing' && event.side !== self) {
        setOtherTyping(true);
        clearTimeout(typingTimer.current);
        typingTimer.current = setTimeout(() => setOtherTyping(false), TYPING_SHOW_MS);
      }
    });
    return () => {
      stop();
      clearTimeout(typingTimer.current);
    };
  }, [taskId, self, fetchMessages]);

  useEffect(() => {
    last.current = messages.at(-1)?.createdAt ?? null;
    bottom.current?.scrollIntoView?.({ block: 'end' });
  }, [messages]);

  async function send(e?: SubmitEvent<HTMLFormElement>) {
    e?.preventDefault();
    const parsed = taskMessageSchema.safeParse({ body: draft });
    if (!parsed.success) return setSendError(parsed.error.issues[0]?.message ?? 'Invalid message.');
    setSending(true);
    setSendError('');
    try {
      const res = await api.post<{ message: TaskMessage }>(path, parsed.data);
      setMessages((current) => merge(current, [res.message]));
      setDraft('');
      typingSentAt.current = 0;
    } catch (err) {
      setSendError(err instanceof ApiError ? err.message : 'Could not send the message.');
    } finally {
      setSending(false);
    }
  }

  function onDraftChange(value: string) {
    setDraft(value);
    // Let the other side know we are typing (at most every couple of seconds).
    const now = Date.now();
    if (value.trim() && live && now - typingSentAt.current > TYPING_SEND_MS) {
      typingSentAt.current = now;
      sendTyping(taskId);
    }
  }

  // Enter sends; Shift+Enter adds a new line.
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <div className={styles.chat}>
      <div className={styles.log} role="log" aria-live="polite" aria-label="Conversation">
        {error && <Alert variant="error">{error}</Alert>}
        {loaded && messages.length === 0 && (
          <p className={styles.empty}>
            No messages yet.{closed ? '' : ' Write the first one below.'}
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`${styles.row} ${m.author === self ? styles.own : ''}`}>
            <div className={styles.bubble}>
              <p className={styles.body}>{m.body}</p>
              <p className={styles.meta}>
                {m.authorName} ·{' '}
                <time dateTime={m.createdAt}>{timeFormat.format(new Date(m.createdAt))}</time>
              </p>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <p className={styles.typing} role="status" aria-live="polite">
        {otherTyping && !closed && (
          <>
            {self === 'client' ? 'Narua team' : 'The client'} is typing
            <span className={styles.dots} aria-hidden="true" />
          </>
        )}
      </p>

      {closed ? (
        <p className={styles.closed}>
          This task is done, so the chat is read-only. Start a new task for further requests.
        </p>
      ) : (
        <form className={styles.form} onSubmit={(e) => void send(e)}>
          <label htmlFor="chat-message" className={styles.srOnly}>
            Message
          </label>
          <textarea
            id="chat-message"
            className={styles.input}
            rows={2}
            value={draft}
            maxLength={2000}
            placeholder="Write a message… (Enter to send, Shift+Enter for a new line)"
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {sendError && <Alert variant="error">{sendError}</Alert>}
          <div>
            <Button type="submit" size="sm" disabled={sending || !draft.trim()}>
              {sending ? 'Sending…' : 'Send'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
