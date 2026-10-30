import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clientLogEnabled,
  describeTarget,
  flush,
  logEvent,
  resetClientLog,
  startClientLog,
} from './clientLog';

type Sent = { url: string; body: { events: { kind: string; action: string; file?: string }[] } };
let sent: Sent[];
let config: { enabled: boolean; debug?: boolean };

beforeEach(() => {
  sent = [];
  config = { enabled: true };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/log/config') return { ok: true, json: async () => config };
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      return { ok: true, status: 204 };
    }),
  );
  document.body.innerHTML = '';
});
afterEach(() => {
  resetClientLog();
  vi.unstubAllGlobals();
});

describe('describeTarget', () => {
  it('names buttons, links (without the query string) and tabs, never field values', () => {
    document.body.innerHTML = `
      <button id="b"><span>Close   task</span></button>
      <a id="a" href="/account?token=secret">Settings</a>
      <button id="t" role="tab">Chat</button>
      <input id="i" value="my-password" />
      <div id="d">plain text</div>`;
    const get = (id: string) => document.getElementById(id);
    expect(describeTarget(get('b'))).toBe('button "Close task"');
    expect(describeTarget(get('a'))).toBe('a "Settings" → /account');
    expect(describeTarget(get('t'))).toBe('tab "Chat"');
    expect(describeTarget(get('i'))).toBeNull();
    expect(describeTarget(get('d'))).toBeNull();
  });
});

describe('client log', () => {
  it('does nothing when the server says logging is off (production)', async () => {
    config = { enabled: false };
    await startClientLog();
    expect(clientLogEnabled()).toBe(false);
    logEvent({ kind: 'info', action: 'x' });
    document.body.innerHTML = '<button id="b">Go</button>';
    document.getElementById('b')!.click();
    await flush();
    expect(sent).toHaveLength(0);
  });

  it('records clicks, submits and errors and sends them in one batch', async () => {
    await startClientLog();
    expect(clientLogEnabled()).toBe(true);
    document.body.innerHTML = `
      <form aria-label="Contact form"><button id="b" type="submit">Send message</button></form>`;
    document.getElementById('b')!.click();
    logEvent({ kind: 'navigate', action: '/ → /account', file: 'routes/account.tsx' });
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom', filename: 'a.js', lineno: 7 }));
    await flush();

    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('/api/log');
    const kinds = sent[0]!.body.events.map((e) => `${e.kind}:${e.action}`);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'info:page loaded',
        'click:button "Send message"',
        'submit:Contact form',
        'navigate:/ → /account',
        'error:boom',
      ]),
    );
  });

  it('sends at most 50 events per request', async () => {
    await startClientLog();
    for (let i = 0; i < 120; i++) logEvent({ kind: 'info', action: `event ${i}` });
    await flush();
    expect(sent.map((s) => s.body.events.length)).toEqual([50, 50, 21]); // 120 + "page loaded"
  });
});
