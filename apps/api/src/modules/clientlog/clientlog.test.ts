import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestDeps } from '../../../test/fakes';
import { createActionLog, type ActionLogMode } from '../../lib/actionLog';
import { createApp } from '../../app';

function setup(mode: ActionLogMode, env?: Record<string, string>) {
  const lines: string[] = [];
  const actionLog = createActionLog({ sink: { write: (line) => lines.push(line) }, mode });
  const t = createTestDeps({ actionLog, env });
  return { lines, app: createApp(t.deps), text: () => lines.join('\n') };
}
const signup = {
  email: 'ada@example.com',
  phoneCountry: 'US',
  phone: '415 555 2671',
  password: 'A-very-long-passphrase1',
  acceptTerms: true,
};
const origin = 'http://localhost:5173';

describe('activity log: server side', () => {
  it('writes one line per request and one per service action, never a password', async () => {
    const { app, lines, text } = setup('actions');
    await request(app).get('/api/health').expect(200); // constant polling: debug only
    await request(app).post('/api/auth/register').send(signup).expect(201);
    await request(app)
      .post('/api/auth/login')
      .send({ email: signup.email, password: 'wrong password 1' })
      .expect(401);

    expect(text()).toMatch(
      /INFO {2}\[http\] POST \/api\/auth\/register {2}status=201 ms=\d+ user=-/,
    );
    expect(text()).toMatch(/INFO {2}\[auth\.service\.ts\] register {2}args=/);
    expect(text()).toMatch(/WARN {2}\[auth\.service\.ts\] authenticate FAILED.*status=401/);
    expect(text()).toMatch(/WARN {2}\[http\] POST \/api\/auth\/login {2}status=401/);
    expect(text()).not.toContain('/api/health');
    expect(text()).not.toMatch(/A-very-long-passphrase1|wrong password 1/);
    expect(lines.every((l) => /^\d{4}-\d{2}-\d{2}T[\d:.]+Z [A-Z ]{5} \[/.test(l))).toBe(true);
  });

  it('also records what the backend does to the outside world: the activation email', async () => {
    const { app, text } = setup('actions');
    await request(app).post('/api/auth/register').send(signup).expect(201);
    expect(text()).toMatch(
      /INFO {2}\[mailer\] email sent {2}to=ada@example\.com subject="Activate your Narua account"/,
    );
  });

  it('debug mode adds health checks and the arguments, with the email in full but no password', async () => {
    const { app, text } = setup('debug');
    await request(app).get('/api/health').expect(200);
    await request(app).post('/api/auth/register').send(signup).expect(201);

    expect(text()).toContain('DEBUG [http] GET /api/health');
    expect(text()).toContain('email=ada@example.com');
    expect(text()).toContain('password=[redacted]');
    expect(text()).not.toContain('A-very-long-passphrase1');
  });
});

describe('activity log: browser events', () => {
  const events = [
    { kind: 'click', file: 'TaskPanel.tsx', action: 'button "Close task"', path: '/dashboard' },
    { kind: 'navigate', action: '/dashboard → /account', path: '/account' },
    { kind: 'render', file: 'TaskChat.tsx', action: 'render #3', detail: { changed: 'messages' } },
  ];

  it('is on locally: events are written with their source file and page', async () => {
    const { app, text } = setup('actions');
    const config = await request(app).get('/api/log/config').expect(200);
    expect(config.body).toEqual({ enabled: true, debug: false });

    await request(app).post('/api/log').set('Origin', origin).send({ events }).expect(204);
    expect(text()).toContain(
      'INFO  [browser] click button "Close task"  src=TaskPanel.tsx page=/dashboard',
    );
    expect(text()).toContain('[browser] navigate /dashboard → /account');
    expect(text()).not.toContain('render #3'); // render events are debug-only
  });

  it('writes render events in debug mode', async () => {
    const { app, text } = setup('debug');
    expect((await request(app).get('/api/log/config')).body).toEqual({
      enabled: true,
      debug: true,
    });
    await request(app).post('/api/log').set('Origin', origin).send({ events }).expect(204);
    expect(text()).toContain('DEBUG [browser] render render #3  src=TaskChat.tsx');
  });

  it('is off in production unless CLIENT_LOG=on, and ignores events then', async () => {
    const { app, lines } = setup('actions', { CLIENT_LOG: 'off' });
    expect((await request(app).get('/api/log/config')).body.enabled).toBe(false);
    await request(app).post('/api/log').set('Origin', origin).send({ events }).expect(204);
    expect(lines.filter((l) => l.includes('[browser]'))).toHaveLength(0);
  });

  it('refuses bad or oversized batches', async () => {
    const { app } = setup('actions');
    const post = (body: object) => request(app).post('/api/log').set('Origin', origin).send(body);
    await post({ events: [] }).expect(400);
    await post({ events: [{ kind: 'hack', action: 'x' }] }).expect(400);
    await post({ events: Array.from({ length: 51 }, () => events[0]) }).expect(400);
    await post({ events: [{ kind: 'click', action: 'x'.repeat(201) }] }).expect(400);
    // A page on another site cannot send events.
    await request(app)
      .post('/api/log')
      .set('Origin', 'https://evil.example')
      .send({ events })
      .expect(403);
  });
});
