import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HttpError } from '../middleware/errors';
import {
  createActionLog,
  createFileSink,
  formatLine,
  loggedMailer,
  loggedScanner,
  loggedSms,
  summarizeArg,
  traced,
  utcDay,
  type LogSink,
} from './actionLog';

const at = new Date('2026-10-16T14:03:22.123Z');

function memory() {
  const lines: string[] = [];
  const sink: LogSink = { write: (line) => lines.push(line) };
  return { lines, sink };
}

describe('formatLine', () => {
  it('writes time, level, source file, action and details on one line', () => {
    const line = formatLine(at, 'info', 'auth.service.ts', 'login', { user: 'u1', ms: 84 }, false);
    expect(line).toBe('2026-10-16T14:03:22.123Z INFO  [auth.service.ts] login  user=u1 ms=84');
  });

  it('never writes secrets and reduces free text to its length', () => {
    const line = formatLine(
      at,
      'info',
      'x',
      'a',
      {
        password: 'hunter2',
        newPassword: 'hunter3',
        token: 'abc',
        stripeSignature: 's',
        code: '123456',
        body: 'a private chat message',
        contentHtml: '<p>secret plans</p>',
        title: 'Brand refresh',
      },
      true,
    );
    expect(line).not.toMatch(/hunter|abc|123456|private chat|secret plans/);
    expect(line).toContain('password=[redacted]');
    expect(line).toContain('newPassword=[redacted]');
    expect(line).toContain('code=[redacted]');
    expect(line).toContain('body=len:22');
    expect(line).toContain('title="Brand refresh"');
  });

  it('shows a user as id and email only, and keeps stack traces readable', () => {
    const user = { id: 'u1', email: 'ada@example.com', passwordHash: '$argon2id$secret' };
    const line = formatLine(
      at,
      'error',
      'x',
      'a',
      { who: user, stack: 'Error: boom\n at a\n at b' },
      true,
    );
    expect(line).toContain('who=u1 ada@example.com');
    expect(line).not.toContain('argon2');
    expect(line).toContain('\n      Error: boom\n      at a');
  });
});

describe('createActionLog modes', () => {
  it('off writes nothing, actions hides debug lines, debug writes everything', () => {
    for (const [mode, expected] of [
      ['off', 0],
      ['actions', 1],
      ['debug', 2],
    ] as const) {
      const { lines, sink } = memory();
      const log = createActionLog({ sink, mode, now: () => at });
      log.log('info', 'f', 'one');
      log.log('debug', 'f', 'two');
      expect(lines).toHaveLength(expected);
    }
  });
});

describe('daily files', () => {
  const dir = () => mkdtempSync(path.join(tmpdir(), 'narua-log-'));
  const at = (iso: string) => new Date(iso);

  it('uses the UTC day for the file name', () => {
    expect(utcDay(at('2026-10-16T23:59:59.999Z'))).toBe('2026-10-16');
    expect(utcDay(at('2026-10-17T00:00:00.000Z'))).toBe('2026-10-17');
    expect(utcDay(at('2026-10-16T23:30:00-05:00'))).toBe('2026-10-17'); // 04:30 UTC next day
  });

  it('starts a new file each day and keeps only today and yesterday', () => {
    const folder = dir();
    // Older leftovers, plus a file that is not one of ours.
    for (const day of ['2026-10-10', '2026-10-13'])
      writeFileSync(path.join(folder, `narua-${day}.log`), 'old\n');
    writeFileSync(path.join(folder, 'notes.txt'), 'keep me');
    const sink = createFileSink({ dir: folder });

    // Yesterday's file (the 13th) is the one previous copy, so it stays; the 10th goes.
    sink.write('day 14', at('2026-10-14T09:00:00Z'));
    expect(readdirSync(folder).sort()).toEqual([
      'narua-2026-10-13.log',
      'narua-2026-10-14.log',
      'notes.txt',
    ]);

    sink.write('day 15', at('2026-10-15T00:00:00Z')); // exactly midnight UTC: a new file; the 13th goes
    expect(readdirSync(folder).sort()).toEqual([
      'narua-2026-10-14.log',
      'narua-2026-10-15.log',
      'notes.txt',
    ]);

    sink.write('day 16', at('2026-10-16T08:00:00Z'));
    expect(readdirSync(folder).sort()).toEqual([
      'narua-2026-10-15.log',
      'narua-2026-10-16.log',
      'notes.txt',
    ]);
    expect(readFileSync(path.join(folder, 'narua-2026-10-15.log'), 'utf8')).toBe('day 15\n');
    expect(readFileSync(path.join(folder, 'narua-2026-10-16.log'), 'utf8')).toBe('day 16\n');
    sink.close();
  });

  it('appends after a restart and keeps the file private', () => {
    const folder = dir();
    const first = createFileSink({ dir: folder });
    first.write('before restart', at('2026-10-16T08:00:00Z'));
    first.close();
    const second = createFileSink({ dir: folder });
    second.write('after restart', at('2026-10-16T09:00:00Z'));
    second.close();

    const file = path.join(folder, 'narua-2026-10-16.log');
    expect(readFileSync(file, 'utf8')).toBe('before restart\nafter restart\n');
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('stops writing past the size cap instead of filling the disk', () => {
    const folder = dir();
    const sink = createFileSink({ dir: folder, maxBytes: 100 });
    for (let i = 0; i < 20; i++)
      sink.write(`line number ${i} with some padding text`, at('2026-10-16T08:00:00Z'));
    sink.close();
    const text = readFileSync(path.join(folder, 'narua-2026-10-16.log'), 'utf8');
    expect(statSync(path.join(folder, 'narua-2026-10-16.log')).size).toBeLessThan(260);
    expect(text).toContain('size cap reached');
  });

  it('never throws when the folder cannot be used', () => {
    // A folder "inside" a regular file can never be created, on any operating system.
    const file = path.join(dir(), 'a-file');
    writeFileSync(file, 'x');
    const sink = createFileSink({ dir: path.join(file, 'logs') });
    expect(() => sink.write('hello', at('2026-10-16T08:00:00Z'))).not.toThrow();
  });
});

describe('traced', () => {
  const setup = (mode: 'actions' | 'debug' = 'actions') => {
    const { lines, sink } = memory();
    const log = createActionLog({ sink, mode, now: () => at });
    const service = {
      label: 'plain value',
      add: (a: number, b: number) => a + b,
      async load(user: { id: string; email: string }, id: string) {
        if (id === 'missing') throw new HttpError(404, 'Task not found.');
        if (id === 'crash') throw new Error('database down');
        return { ok: true, user: user.id };
      },
      listMessagesForClient: async () => [],
    };
    return { lines, traced: traced('tasks.service.ts', service, log) };
  };

  it('logs the file, method, safe arguments and time; the result is unchanged', async () => {
    const { lines, traced: svc } = setup();
    expect(svc.label).toBe('plain value');
    expect(svc.add(2, 3)).toBe(5);
    await expect(svc.load({ id: 'u1', email: 'ada@example.com' }, 't1')).resolves.toEqual({
      ok: true,
      user: 'u1',
    });
    expect(lines[0]).toMatch(/INFO {2}\[tasks\.service\.ts\] add {2}args=2 \| 3 ms=\d+/);
    expect(lines[1]).toMatch(/\[tasks\.service\.ts\] load {2}args=u1 ada@example\.com \| len:2/);
  });

  it('logs expected failures as warnings and crashes as errors with a stack, and rethrows', async () => {
    const { lines, traced: svc } = setup();
    const user = { id: 'u1', email: 'ada@example.com' };
    await expect(svc.load(user, 'missing')).rejects.toBeInstanceOf(HttpError);
    await expect(svc.load(user, 'crash')).rejects.toThrow('database down');
    expect(lines[0]).toContain('WARN  [tasks.service.ts] load FAILED');
    expect(lines[0]).toContain('status=404');
    expect(lines[0]).toContain('error="Task not found."');
    expect(lines[1]).toContain('ERROR [tasks.service.ts] load FAILED');
    expect(lines[1]).toContain('Error: database down');
  });

  it('keeps constant polling calls out of the normal log', async () => {
    const quiet = setup('actions');
    await quiet.traced.listMessagesForClient();
    expect(quiet.lines).toHaveLength(0);
    const debug = setup('debug');
    await debug.traced.listMessagesForClient();
    expect(debug.lines).toHaveLength(1);
  });

  it('returns the service untouched when logging is off', () => {
    const service = { a: () => 1 };
    expect(traced('x', service, createActionLog({ sink: memory().sink, mode: 'off' }))).toBe(
      service,
    );
  });
});

describe('summarizeArg', () => {
  it('shows identifiers but reduces any other loose text to its length', () => {
    expect(summarizeArg('3f2a9c1b-0d4e-4b6a-8c1d-2e5f7a9b1c3d', false)).toBe(
      '3f2a9c1b-0d4e-4b6a-8c1d-2e5f7a9b1c3d',
    );
    expect(summarizeArg('ada@example.com', false)).toBe('ada@example.com');
    expect(summarizeArg('sub_1UR4zTRBbzCOVwDs', false)).toBe('sub_1UR4zTRBbzCOVwDs');
    expect(summarizeArg('123456', false)).toBe('len:6'); // looks like a one-time code
    expect(summarizeArg('whsec_supersecretvalue', false)).toBe('len:22');
    expect(summarizeArg('t=1,v1=abcdef', false)).toBe('len:13'); // a webhook signature
  });
});

describe('outside-world wrappers', () => {
  const setup = () => {
    const { lines, sink } = memory();
    return { lines, log: createActionLog({ sink, mode: 'actions', now: () => at }) };
  };

  it('logs each email by recipient and subject, never the body, and its failures', async () => {
    const { lines, log } = setup();
    let fail = false;
    const mailer = loggedMailer(
      {
        async send() {
          if (fail) throw new Error('SMTP down');
        },
      },
      log,
    );
    await mailer.send({ to: 'ada@example.com', subject: 'Welcome', text: 'secret body', html: '' });
    fail = true;
    await expect(
      mailer.send({ to: 'bob@example.com', subject: 'Hi', text: 'x', html: '' }),
    ).rejects.toThrow('SMTP down');
    expect(lines[0]).toBe(
      '2026-10-16T14:03:22.123Z INFO  [mailer] email sent  to=ada@example.com subject=Welcome',
    );
    expect(lines[1]).toContain('ERROR [mailer] email FAILED  to=bob@example.com');
    expect(lines.join('\n')).not.toContain('secret body');
  });

  it('logs each text message by number and length, never the text', async () => {
    const { lines, log } = setup();
    const sms = loggedSms({ send: async () => ({ id: 'SM1' }) }, log);
    await sms.send('+19492329897', 'Your private code is 123456');
    expect(lines[0]).toContain('[sms] text sent  to=+19492329897 chars=27 id=SM1');
    expect(lines[0]).not.toContain('123456');
  });

  it('logs every virus scan result, and passes the verdict through', async () => {
    const { lines, log } = setup();
    const verdicts = [
      { status: 'clean' as const },
      { status: 'infected' as const, signature: 'Eicar-Test-Signature' },
    ];
    const scanner = loggedScanner({ scan: async () => verdicts.shift()! }, log);
    expect(await scanner.scan(Buffer.alloc(10))).toEqual({ status: 'clean' });
    expect((await scanner.scan(Buffer.alloc(20))).status).toBe('infected');
    expect(lines[0]).toMatch(/INFO {2}\[virusScan\] scan clean {2}bytes=10 ms=\d+/);
    expect(lines[1]).toMatch(
      /WARN {2}\[virusScan\] scan infected {2}bytes=20 virus=Eicar-Test-Signature/,
    );
  });
});
