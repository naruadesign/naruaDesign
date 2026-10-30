import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import type { RequestHandler } from 'express';
import type { Mailer } from './mailer';
import type { VirusScanner } from './virusScan';

/**
 * A plain-text activity log for debugging: who did what, in which source file, and how it went.
 * One file per UTC day (narua-YYYY-MM-DD.log); only today's and yesterday's files are kept.
 */

export type ActionLogMode = 'off' | 'actions' | 'debug';
export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

/** Where finished lines go. Tests use an in-memory sink; the server uses a file. */
export interface LogSink {
  write(line: string, at: Date): void;
  close?(): void;
}

// ---------------------------------------------------------------------------------------------
// Making values safe and short enough for a log line
// ---------------------------------------------------------------------------------------------

/** Anything that looks like a secret is never written. */
const SECRET_KEY =
  /(pass(word)?|token|secret|authorization|cookie|totp|otp|recovery|cvc|cvv|signature|api.?key|^code$|Code$)/i;
/** Free text written by people (chat, rich text, summaries): only its length is logged. */
const TEXT_KEY = /^(body|content|contentHtml|html|message|text|description|summary)$/i;

const MAX_VALUE = 200;

function oneLine(text: string) {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned.length > MAX_VALUE ? `${cleaned.slice(0, MAX_VALUE)}…` : cleaned;
}

/** One value as short text. Objects are summarised (keys only unless `deep`). */
export function summarize(value: unknown, deep: boolean, depth = 0): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'string') {
    const text = oneLine(value);
    return /[\s="]/.test(text) ? JSON.stringify(text) : text;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `<${value.length} bytes>`;
  if (value instanceof Error) return oneLine(value.message);
  if (Array.isArray(value)) {
    if (!deep || depth > 1) return `[${value.length} items]`;
    return `[${value
      .slice(0, 5)
      .map((v) => summarize(v, deep, depth + 1))
      .join(', ')}${value.length > 5 ? ', …' : ''}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    // A user record: id and email only (never the password hash or other fields).
    if (typeof record.id === 'string' && typeof record.email === 'string') {
      return `${record.id} ${record.email}`;
    }
    const keys = Object.keys(record);
    if (!deep || depth > 1) return `{${keys.slice(0, 8).join(',')}}`;
    return `{${keys
      .slice(0, 12)
      .map((key) => `${key}=${field(key, record[key], deep, depth + 1)}`)
      .join(' ')}}`;
  }
  return typeof value;
}

/** One key=value field with secrets hidden and free text reduced to its length. */
function field(key: string, value: unknown, deep: boolean, depth = 0): string {
  if (key === 'args' && typeof value === 'string') return value; // already summarised
  if (SECRET_KEY.test(key)) return '[redacted]';
  if (TEXT_KEY.test(key)) return typeof value === 'string' ? `len:${value.length}` : '-';
  return summarize(value, deep, depth);
}

/** `a=1 b="two words"` for a details object. */
export function formatDetails(details: Record<string, unknown> | undefined, deep: boolean) {
  if (!details) return '';
  return Object.entries(details)
    .filter(([key, value]) => key !== 'stack' && value !== undefined)
    .map(([key, value]) => `${key}=${field(key, value, deep)}`)
    .join(' ');
}

export function formatLine(
  at: Date,
  level: LogLevel,
  file: string,
  action: string,
  details: Record<string, unknown> | undefined,
  deep: boolean,
) {
  const head = `${at.toISOString()} ${level.toUpperCase().padEnd(5)} [${file}] ${action}`;
  const text = formatDetails(details, deep);
  const stack = typeof details?.stack === 'string' ? details.stack : '';
  const indented = stack
    ? '\n' +
      stack
        .split('\n')
        .slice(0, 12)
        .map((l) => `      ${l.trim()}`)
        .join('\n')
    : '';
  return `${head}${text ? `  ${text}` : ''}${indented}`;
}

// ---------------------------------------------------------------------------------------------
// The file: one per UTC day, today + yesterday kept
// ---------------------------------------------------------------------------------------------

const FILE_PATTERN = /^narua-(\d{4}-\d{2}-\d{2})\.log$/;
export const logFileName = (day: string) => `narua-${day}.log`;
/** "2026-10-16" for a moment, always in UTC. */
export const utcDay = (at: Date) => at.toISOString().slice(0, 10);
const previousDay = (day: string) => utcDay(new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000));

interface FileSinkOptions {
  dir: string;
  /** Stops writing for the rest of the day past this size, so a bug cannot fill the disk. */
  maxBytes?: number;
}

export function createFileSink({ dir, maxBytes = 50 * 1024 * 1024 }: FileSinkOptions) {
  const root = path.resolve(dir);
  let day: string | null = null;
  let fd: number | null = null;
  let bytes = 0;
  let capped = false;

  /** Deletes every log file except today's and yesterday's. */
  function cleanup(today: string) {
    const keep = new Set([logFileName(today), logFileName(previousDay(today))]);
    try {
      for (const name of readdirSync(root)) {
        if (FILE_PATTERN.test(name) && !keep.has(name)) unlinkSync(path.join(root, name));
      }
    } catch {
      /* logging must never break the app */
    }
  }

  function open(today: string) {
    if (fd !== null) closeSync(fd);
    if (!existsSync(root)) mkdirSync(root, { recursive: true, mode: 0o700 });
    fd = openSync(path.join(root, logFileName(today)), 'a', 0o600);
    bytes = fstatSync(fd).size;
    capped = false;
    day = today;
    cleanup(today);
  }

  return {
    write(line: string, at: Date) {
      try {
        const today = utcDay(at);
        if (today !== day || fd === null) open(today);
        if (capped) return;
        const text = `${line}\n`;
        if (bytes + Buffer.byteLength(text) > maxBytes) {
          capped = true;
          writeSync(
            fd!,
            `${at.toISOString()} WARN  [actionLog] size cap reached, no more lines today\n`,
          );
          return;
        }
        bytes += writeSync(fd!, text);
      } catch {
        /* a full disk or a missing folder must not take the app down */
      }
    },
    cleanup,
    close() {
      if (fd !== null) closeSync(fd);
      fd = null;
      day = null;
    },
  } satisfies LogSink & { cleanup: (today: string) => void };
}

// ---------------------------------------------------------------------------------------------
// The logger itself
// ---------------------------------------------------------------------------------------------

export interface ActionLog {
  mode: ActionLogMode;
  log(level: LogLevel, file: string, action: string, details?: Record<string, unknown>): void;
}

export function createActionLog({
  sink,
  mode,
  now = () => new Date(),
}: {
  sink: LogSink;
  mode: ActionLogMode;
  now?: () => Date;
}): ActionLog {
  return {
    mode,
    log(level, file, action, details) {
      if (mode === 'off' || (level === 'debug' && mode !== 'debug')) return;
      sink.write(formatLine(now(), level, file, action, details, mode === 'debug'), now());
    },
  };
}

/** Does nothing. Used in tests and when ACTION_LOG=off. */
export const noopActionLog: ActionLog = { mode: 'off', log() {} };

/**
 * A loose (positional) text argument is only shown when it is clearly an identifier: a UUID, an
 * email address or a Stripe id such as cus_123. Anything else (a code, a token, free text) is
 * reduced to its length, because a bare string carries no field name to redact by.
 */
const SAFE_STRING =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[^\s@]+@[^\s@]+\.[^\s@]+|(cus|sub|price|prod|evt|cs|in|pi|acct)_[A-Za-z0-9]+)$/i;

export function summarizeArg(arg: unknown, deep: boolean): string {
  if (typeof arg === 'string') return SAFE_STRING.test(arg) ? arg : `len:${arg.length}`;
  return summarize(arg, deep);
}

// ---------------------------------------------------------------------------------------------
// Hooks: every request, and every call to a service
// ---------------------------------------------------------------------------------------------

/** Polling and health checks happen constantly; they are only written in debug mode. */
const QUIET_REQUESTS = [
  /^\/api\/health$/,
  /^\/api\/auth\/me$/,
  /^\/api\/projects\/[^/]+\/messages$/,
];
const QUIET_METHODS = new Set([
  'listMessagesForClient',
  'listMessagesForAdmin',
  // Website statistics beacons (one per page view of every visitor): not in the normal log.
  'recordView',
  'recordLeave',
  'recordEvent',
]);
/** Posted by the public pages for the site statistics; never written outside debug mode. */
const QUIET_POSTS = /^\/api\/analytics\/(view|leave|event)$/;

/** One line per request: method, path (no query string), status, time, who, from where. */
export function requestLog(log: ActionLog): RequestHandler {
  return (req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      const route = req.originalUrl.split('?')[0] ?? req.originalUrl;
      const quiet =
        (req.method === 'GET' && QUIET_REQUESTS.some((pattern) => pattern.test(route))) ||
        (req.method === 'POST' && QUIET_POSTS.test(route));
      const status = res.statusCode;
      const level: LogLevel =
        status >= 500 ? 'error' : status >= 400 ? 'warn' : quiet ? 'debug' : 'info';
      const auth = (req as { auth?: { user: { id: string; email: string } } }).auth;
      log.log(level, 'http', `${req.method} ${route}`, {
        status,
        ms: Date.now() - started,
        user: auth ? `${auth.user.id} ${auth.user.email}` : '-',
        ip: req.ip,
        error: res.locals.errorMessage,
        stack: res.locals.errorStack,
      });
    });
    next();
  };
}

/**
 * Wraps a service so every call is logged with the source file, the method, a safe summary of
 * the arguments, how long it took and whether it worked. The service itself is not changed.
 */
export function traced<T extends object>(file: string, service: T, log: ActionLog): T {
  if (log.mode === 'off') return service;
  return new Proxy(service, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function' || typeof prop !== 'string') return value;
      return (...args: unknown[]) => {
        const started = Date.now();
        const quiet = QUIET_METHODS.has(prop);
        const done = (error?: unknown) => {
          const failure = error as { status?: number; message?: string } | undefined;
          const expected = failure?.status !== undefined && failure.status < 500;
          log.log(
            error ? (expected ? 'warn' : 'error') : quiet ? 'debug' : 'info',
            file,
            `${prop}${error ? ' FAILED' : ''}`,
            {
              args: args.map((arg) => summarizeArg(arg, log.mode === 'debug')).join(' | '),
              ms: Date.now() - started,
              ...(error
                ? {
                    status: failure?.status,
                    error: failure?.message ?? String(error),
                    stack: expected ? undefined : (error as Error).stack,
                  }
                : {}),
            },
          );
        };
        let result: unknown;
        try {
          result = value.apply(target, args);
        } catch (error) {
          done(error);
          throw error;
        }
        if (result instanceof Promise) {
          return result.then(
            (resolved) => {
              done();
              return resolved;
            },
            (error: unknown) => {
              done(error);
              throw error;
            },
          );
        }
        done();
        return result;
      };
    },
  });
}

// ---------------------------------------------------------------------------------------------
// Things the backend does to the outside world: email, text messages, virus scans
// ---------------------------------------------------------------------------------------------

/** Logs every email sent (recipient and subject, never the body) and every failure. */
export function loggedMailer(mailer: Mailer, log: ActionLog): Mailer {
  if (log.mode === 'off') return mailer;
  return {
    async send(message) {
      try {
        await mailer.send(message);
        log.log('info', 'mailer', 'email sent', { to: message.to, subject: message.subject });
      } catch (error) {
        log.log('error', 'mailer', 'email FAILED', {
          to: message.to,
          subject: message.subject,
          error: (error as Error).message,
        });
        throw error;
      }
    },
  };
}

/** Logs every text message sent (number and length, never the text) and every failure. */
interface SmsLike {
  send(to: string, body: string): Promise<{ id: string }>;
}

export function loggedSms(provider: SmsLike, log: ActionLog): SmsLike {
  if (log.mode === 'off') return provider;
  return {
    ...provider,
    async send(to: string, body: string) {
      try {
        const result = await provider.send(to, body);
        log.log('info', 'sms', 'text sent', { to, chars: body.length, id: result.id });
        return result;
      } catch (error) {
        log.log('error', 'sms', 'text FAILED', { to, error: (error as Error).message });
        throw error;
      }
    },
  };
}

/** Logs the outcome of every virus scan (size, clean or the virus name, or that it failed). */
export function loggedScanner(scanner: VirusScanner, log: ActionLog): VirusScanner {
  if (log.mode === 'off') return scanner;
  return {
    async scan(content) {
      const started = Date.now();
      try {
        const verdict = await scanner.scan(content);
        log.log(
          verdict.status === 'clean' ? 'info' : 'warn',
          'virusScan',
          `scan ${verdict.status}`,
          {
            bytes: content.length,
            virus: verdict.status === 'infected' ? verdict.signature : undefined,
            ms: Date.now() - started,
          },
        );
        return verdict;
      } catch (error) {
        log.log('error', 'virusScan', 'scan FAILED', {
          bytes: content.length,
          error: (error as Error).message,
        });
        throw error;
      }
    },
  };
}

/** Debug mode only: each SQL statement (text only; the values are never written). */
export function sqlLogger(log: ActionLog) {
  return {
    logQuery(query: string) {
      log.log('debug', 'db', 'query', { sql: query.replace(/\s+/g, ' ').slice(0, 300) });
    },
  };
}
