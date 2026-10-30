import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ActionLog } from '../../lib/actionLog';

/**
 * Live updates over one WebSocket per browser tab (`/api/ws`). The socket only carries small
 * "something happened" signals: the browser then reads the data through the normal REST routes, so
 * every permission check, and what each side may see, stays in one place. Polling in the browser is
 * the fallback when the socket is down.
 *
 * Browser -> server:  { type: 'subscribe' | 'unsubscribe' | 'typing', taskId }
 * Server -> browser:  { type: 'ready' | 'subscribed' | 'task-message' | 'typing' | 'error', ... }
 */
export type ChatSide = 'client' | 'team';

export type ServerEvent =
  | { type: 'ready' }
  | { type: 'subscribed'; taskId: string }
  | { type: 'task-message'; taskId: string }
  | { type: 'typing'; taskId: string; side: ChatSide }
  | { type: 'error'; message: string };

/** What the services use: tell everyone watching a task that it has a new chat message. */
export interface RealtimePublisher {
  publishMessage(taskId: string): void;
}

export const noopRealtime: RealtimePublisher = { publishMessage() {} };

export interface RealtimeAttachOptions {
  server: Server;
  /** Only pages from this origin (scheme + host) may open a socket. */
  appOrigin: string;
  /** Who owns the session cookie in this Cookie header (fully signed in only), or null. */
  authenticate: (cookieHeader: string | undefined) => Promise<{ userId: string } | null>;
  /** Which side of the task's chat this user is on, or null when they may not see it. */
  chatSide: (userId: string, taskId: string) => Promise<ChatSide | null>;
}

const PATH = '/api/ws';
const MAX_PAYLOAD = 1024;
const MAX_SOCKETS_PER_USER = 5;
const MAX_SUBSCRIPTIONS = 10;
const MAX_MESSAGES = 40; // per socket per MESSAGE_WINDOW_MS, then the socket is closed
const MESSAGE_WINDOW_MS = 10_000;
const TYPING_MIN_GAP_MS = 1_000;
const HEARTBEAT_MS = 30_000;
const REVALIDATE_MS = 5 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Connection {
  id: string;
  socket: WebSocket;
  userId: string;
  cookie: string | undefined;
  alive: boolean;
  subs: Map<string, ChatSide>;
  lastTyping: Map<string, number>;
  windowStart: number;
  windowCount: number;
}

export function createRealtime(log: ActionLog) {
  const rooms = new Map<string, Set<Connection>>();
  const connections = new Set<Connection>();
  const timers: NodeJS.Timeout[] = [];
  let wss: WebSocketServer | null = null;

  function send(conn: Connection, event: ServerEvent) {
    if (conn.socket.readyState === conn.socket.OPEN) conn.socket.send(JSON.stringify(event));
  }

  function leave(conn: Connection, taskId: string) {
    conn.subs.delete(taskId);
    conn.lastTyping.delete(taskId);
    const room = rooms.get(taskId);
    room?.delete(conn);
    if (room && room.size === 0) rooms.delete(taskId);
  }

  function drop(conn: Connection) {
    for (const taskId of [...conn.subs.keys()]) leave(conn, taskId);
    connections.delete(conn);
  }

  function publishMessage(taskId: string) {
    for (const conn of rooms.get(taskId) ?? []) send(conn, { type: 'task-message', taskId });
  }

  return {
    publishMessage,

    /** Number of open sockets (tests and diagnostics). */
    get size() {
      return connections.size;
    },

    attach({ server, appOrigin, authenticate, chatSide }: RealtimeAttachOptions) {
      wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });

      function refuse(socket: Duplex, status: string) {
        socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
        socket.destroy();
      }

      server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        const path = (req.url ?? '').split('?')[0];
        if (path !== PATH) return refuse(socket, '404 Not Found');
        // Browsers always send Origin on a WebSocket: a page from another site cannot use the cookie.
        if (req.headers.origin !== appOrigin) return refuse(socket, '403 Forbidden');

        authenticate(req.headers.cookie)
          .then((auth) => {
            if (!auth) return refuse(socket, '401 Unauthorized');
            const own = [...connections].filter((c) => c.userId === auth.userId).length;
            if (own >= MAX_SOCKETS_PER_USER) return refuse(socket, '429 Too Many Requests');
            wss!.handleUpgrade(req, socket, head, (ws) =>
              open(ws, auth.userId, req.headers.cookie),
            );
          })
          .catch(() => refuse(socket, '500 Internal Server Error'));
      });

      function open(ws: WebSocket, userId: string, cookie: string | undefined) {
        const conn: Connection = {
          id: randomUUID().slice(0, 8),
          socket: ws,
          userId,
          cookie,
          alive: true,
          subs: new Map(),
          lastTyping: new Map(),
          windowStart: Date.now(),
          windowCount: 0,
        };
        connections.add(conn);
        log.log('info', 'realtime', 'open', { userId, socket: conn.id, open: connections.size });
        send(conn, { type: 'ready' });

        ws.on('pong', () => (conn.alive = true));
        ws.on('message', (data) => {
          void onMessage(conn, data.toString()).catch(() => undefined);
        });
        ws.on('close', () => {
          drop(conn);
          log.log('info', 'realtime', 'close', { userId, socket: conn.id });
        });
        ws.on('error', () => ws.terminate());
      }

      async function onMessage(conn: Connection, raw: string) {
        const now = Date.now();
        if (now - conn.windowStart > MESSAGE_WINDOW_MS) {
          conn.windowStart = now;
          conn.windowCount = 0;
        }
        if (++conn.windowCount > MAX_MESSAGES) {
          log.log('warn', 'realtime', 'too many messages, closing', { socket: conn.id });
          return conn.socket.close(1008, 'Too many messages');
        }

        let msg: { type?: unknown; taskId?: unknown };
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }
        const taskId = typeof msg.taskId === 'string' ? msg.taskId : '';
        if (!UUID.test(taskId)) return;

        if (msg.type === 'subscribe') {
          if (conn.subs.size >= MAX_SUBSCRIPTIONS && !conn.subs.has(taskId)) {
            return send(conn, { type: 'error', message: 'Too many open tasks.' });
          }
          const side = await chatSide(conn.userId, taskId);
          if (!side) return send(conn, { type: 'error', message: 'Task not found.' });
          if (conn.socket.readyState !== conn.socket.OPEN) return;
          conn.subs.set(taskId, side);
          let room = rooms.get(taskId);
          if (!room) rooms.set(taskId, (room = new Set()));
          room.add(conn);
          log.log('info', 'realtime', 'subscribe', { userId: conn.userId, taskId, side });
          send(conn, { type: 'subscribed', taskId });
        } else if (msg.type === 'unsubscribe') {
          leave(conn, taskId);
        } else if (msg.type === 'typing') {
          const side = conn.subs.get(taskId);
          if (!side || now - (conn.lastTyping.get(taskId) ?? 0) < TYPING_MIN_GAP_MS) return;
          conn.lastTyping.set(taskId, now);
          // Shown to the other side of the conversation only.
          for (const other of rooms.get(taskId) ?? []) {
            if (other !== conn && other.subs.get(taskId) !== side) {
              send(other, { type: 'typing', taskId, side });
            }
          }
        }
      }

      // Drop sockets that stopped answering (closed laptop, lost network).
      timers.push(
        setInterval(() => {
          for (const conn of connections) {
            if (!conn.alive) {
              conn.socket.terminate();
              continue;
            }
            conn.alive = false;
            conn.socket.ping();
          }
        }, HEARTBEAT_MS),
      );
      // Sign-out, a deactivated account or an ended session closes the socket within minutes.
      timers.push(
        setInterval(() => {
          for (const conn of connections) {
            void authenticate(conn.cookie)
              .then((auth) => {
                if (!auth || auth.userId !== conn.userId) conn.socket.close(4401, 'Signed out');
              })
              .catch(() => undefined);
          }
        }, REVALIDATE_MS),
      );
      for (const timer of timers) timer.unref();
    },

    close() {
      for (const timer of timers) clearInterval(timer);
      for (const conn of connections) conn.socket.close(1001, 'Server restarting');
      wss?.close();
    },
  };
}

export type Realtime = ReturnType<typeof createRealtime>;
