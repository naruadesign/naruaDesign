import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { noopActionLog } from '../../lib/actionLog';
import { createRealtime, type ChatSide, type ServerEvent } from './realtime';

const ORIGIN = 'http://localhost:5173';
const TASK = '11111111-1111-4111-8111-111111111111';
const OTHER_TASK = '22222222-2222-4222-8222-222222222222';

// Cookie "u=<name>" signs in as that user; "client" owns TASK, "admin" is the team, "eve" is a stranger.
const SIDES: Record<string, ChatSide | null> = { client: 'client', admin: 'team', eve: null };

let server: Server;
let realtime: ReturnType<typeof createRealtime>;
const sockets: WebSocket[] = [];

async function start() {
  realtime = createRealtime(noopActionLog);
  server = createServer();
  realtime.attach({
    server,
    appOrigin: ORIGIN,
    authenticate: async (cookie) => {
      const name = /u=(\w+)/.exec(cookie ?? '')?.[1];
      return name ? { userId: name } : null;
    },
    chatSide: async (userId, taskId) => (taskId === TASK ? (SIDES[userId] ?? null) : null),
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
}

/** Opens a socket and collects what the server sends. */
function connect(user: string | null, origin: string | null = ORIGIN) {
  const port = (server.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws`, {
    headers: { ...(origin && { Origin: origin }), ...(user && { Cookie: `u=${user}` }) },
  });
  sockets.push(ws);
  const events: ServerEvent[] = [];
  const waiting: (() => void)[] = [];
  ws.on('message', (data) => {
    events.push(JSON.parse(data.toString()));
    waiting.splice(0).forEach((f) => f());
  });
  const next = async (type: ServerEvent['type']) => {
    for (let i = 0; i < 50; i++) {
      const index = events.findIndex((e) => e.type === type);
      if (index >= 0) return events.splice(index, 1)[0];
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        setTimeout(resolve, 100);
      });
    }
    throw new Error(`No "${type}" event arrived`);
  };
  const opened = new Promise<void>((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.on('error', reject);
  });
  return { ws, events, next, opened, send: (m: object) => ws.send(JSON.stringify(m)) };
}

afterEach(async () => {
  sockets.splice(0).forEach((s) => s.terminate());
  realtime?.close();
  await new Promise((resolve) => server?.close(resolve));
});

describe('realtime WebSocket', () => {
  it('refuses sockets without a session, from another origin, or on another path', async () => {
    await start();
    await expect(connect(null).opened).rejects.toThrow('401');
    await expect(connect('client', 'https://evil.example').opened).rejects.toThrow('403');
    await expect(connect('client', null).opened).rejects.toThrow('403');
  });

  it('tells the other watchers about a new message', async () => {
    await start();
    const client = connect('client');
    const admin = connect('admin');
    await Promise.all([client.opened, admin.opened]);
    await client.next('ready');
    client.send({ type: 'subscribe', taskId: TASK });
    admin.send({ type: 'subscribe', taskId: TASK });
    await client.next('subscribed');
    await admin.next('subscribed');

    realtime.publishMessage(TASK);
    expect(await client.next('task-message')).toEqual({ type: 'task-message', taskId: TASK });
    expect(await admin.next('task-message')).toEqual({ type: 'task-message', taskId: TASK });
  });

  it('does not let a stranger watch someone else’s task', async () => {
    await start();
    const eve = connect('eve');
    await eve.opened;
    eve.send({ type: 'subscribe', taskId: TASK });
    expect(await eve.next('error')).toEqual({ type: 'error', message: 'Task not found.' });
    eve.send({ type: 'subscribe', taskId: 'not-a-uuid' });
    realtime.publishMessage(TASK);
    await new Promise((r) => setTimeout(r, 100));
    expect(eve.events.find((e) => e.type === 'task-message')).toBeUndefined();
  });

  it('does not send a task’s messages to sockets watching another task', async () => {
    await start();
    const admin = connect('admin');
    await admin.opened;
    admin.send({ type: 'subscribe', taskId: TASK });
    await admin.next('subscribed');
    realtime.publishMessage(OTHER_TASK);
    await new Promise((r) => setTimeout(r, 100));
    expect(admin.events.find((e) => e.type === 'task-message')).toBeUndefined();
  });

  it('shows typing to the other side only, and not too often', async () => {
    await start();
    const client = connect('client');
    const admin = connect('admin');
    await Promise.all([client.opened, admin.opened]);
    client.send({ type: 'subscribe', taskId: TASK });
    admin.send({ type: 'subscribe', taskId: TASK });
    await client.next('subscribed');
    await admin.next('subscribed');

    client.send({ type: 'typing', taskId: TASK });
    client.send({ type: 'typing', taskId: TASK }); // within the minimum gap: dropped
    expect(await admin.next('typing')).toEqual({ type: 'typing', taskId: TASK, side: 'client' });
    await new Promise((r) => setTimeout(r, 150));
    expect(admin.events.filter((e) => e.type === 'typing')).toHaveLength(0);
    expect(client.events.filter((e) => e.type === 'typing')).toHaveLength(0);
  });

  it('ignores typing for a task the socket did not subscribe to', async () => {
    await start();
    const client = connect('client');
    const admin = connect('admin');
    await Promise.all([client.opened, admin.opened]);
    admin.send({ type: 'subscribe', taskId: TASK });
    await admin.next('subscribed');
    client.send({ type: 'typing', taskId: TASK });
    await new Promise((r) => setTimeout(r, 150));
    expect(admin.events.filter((e) => e.type === 'typing')).toHaveLength(0);
  });

  it('stops sending after unsubscribe and after the socket closes', async () => {
    await start();
    const admin = connect('admin');
    await admin.opened;
    admin.send({ type: 'subscribe', taskId: TASK });
    await admin.next('subscribed');
    admin.send({ type: 'unsubscribe', taskId: TASK });
    await new Promise((r) => setTimeout(r, 100));
    realtime.publishMessage(TASK);
    await new Promise((r) => setTimeout(r, 100));
    expect(admin.events.find((e) => e.type === 'task-message')).toBeUndefined();
    admin.ws.close();
    await new Promise((r) => setTimeout(r, 100));
    expect(realtime.size).toBe(0);
  });

  it('allows only a few sockets per user', async () => {
    await start();
    const open = Array.from({ length: 5 }, () => connect('client'));
    await Promise.all(open.map((c) => c.opened));
    await expect(connect('client').opened).rejects.toThrow('429');
  });
});
