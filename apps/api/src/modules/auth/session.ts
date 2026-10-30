import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import type { Env } from '../../config/env';
import { hashToken, hmac, randomToken } from '../../lib/crypto';
import { HttpError } from '../../middleware/errors';
import type { User, UsersRepository } from '../users/users.repository';
import type { Session, SessionsRepository } from './sessions.repository';

const DAY = 24 * 60 * 60 * 1000;
/** "Remember me": as long as browsers allow a cookie to live (Chrome caps at 400 days). */
const REMEMBER_TTL = 400 * DAY;
/** Without "remember me": the cookie dies with the browser; the server also forgets after 7 idle days. */
const SESSION_TTL = 7 * DAY;
/** Refresh expiry/last-seen at most this often, to avoid a DB write on every request. */
const TOUCH_INTERVAL = 60 * 60 * 1000;

export interface AuthContext {
  user: User;
  session: Session;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by loadSession when the request carries a valid, fully signed-in session. */
      auth?: AuthContext;
      /** Set instead of `auth` when the password was right but the 2FA code is still needed. */
      pendingTwoFactor?: AuthContext;
    }
  }
}

interface SessionManagerDeps {
  env: Env;
  sessions: SessionsRepository;
  users: UsersRepository;
}

export function createSessionManager({ env, sessions, users }: SessionManagerDeps) {
  const secure = env.NODE_ENV === 'production';
  // "__Host-" makes browsers refuse the cookie unless it's Secure, on this exact host, path "/".
  const cookieName = secure ? '__Host-narua_session' : 'narua_session';

  function cookieOptions(remember: boolean, expiresAt: Date): CookieOptions {
    return {
      httpOnly: true, // JavaScript can never read it, so XSS can't steal it
      secure,
      sameSite: 'lax',
      path: '/',
      ...(remember && { expires: expiresAt }), // otherwise a browser-session cookie
    };
  }

  return {
    /** Creates a session for the user and sets the cookie. */
    async start(req: Request, res: Response, user: User, remember: boolean) {
      // Users with 2FA start in a "pending" session that can only be used to enter the code.
      const token = randomToken();
      const expiresAt = new Date(Date.now() + (remember ? REMEMBER_TTL : SESSION_TTL));
      await sessions.create({
        userId: user.id,
        tokenHash: hashToken(token),
        remember,
        userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
        ipHash: req.ip ? hmac(env.APP_SECRET, req.ip) : null,
        expiresAt,
        twoFactorVerified: false,
      });
      res.cookie(cookieName, token, cookieOptions(remember, expiresAt));
    },

    /** Deletes the current session and clears the cookie. */
    async end(req: Request, res: Response) {
      const current = req.auth ?? req.pendingTwoFactor;
      if (current) await sessions.deleteById(current.session.id);
      res.clearCookie(cookieName, { path: '/', secure, httpOnly: true, sameSite: 'lax' });
    },

    clearCookie(res: Response) {
      res.clearCookie(cookieName, { path: '/', secure, httpOnly: true, sameSite: 'lax' });
    },

    /**
     * For WebSockets, which do not pass through the middleware: who owns the session cookie in a raw
     * Cookie header. Only a live, fully signed-in session of an active user counts (no 2FA-pending).
     */
    async authenticate(cookieHeader: string | undefined): Promise<{ userId: string } | null> {
      const pair = cookieHeader?.split(';').find((c) => c.trim().startsWith(`${cookieName}=`));
      let token: string;
      try {
        token = decodeURIComponent(pair?.trim().slice(cookieName.length + 1) ?? '');
      } catch {
        return null;
      }
      if (!token || token.length > 100) return null;
      const session = await sessions.findByTokenHash(hashToken(token));
      if (!session || session.expiresAt.getTime() <= Date.now()) return null;
      const user = await users.findById(session.userId);
      if (!user || user.disabledAt || !user.emailVerifiedAt) return null;
      if (user.totpEnabledAt && !session.twoFactorVerified) return null;
      return { userId: user.id };
    },

    /** Middleware: attaches req.auth if the cookie maps to a live session of an active user. */
    load: (async (req, res, next) => {
      const token = req.cookies?.[cookieName];
      if (typeof token !== 'string' || token.length > 100) return next();

      const session = await sessions.findByTokenHash(hashToken(token));
      const now = Date.now();
      if (!session || session.expiresAt.getTime() <= now) return next();

      const user = await users.findById(session.userId);
      if (!user || user.disabledAt || !user.emailVerifiedAt) return next();

      if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL) {
        const expiresAt = new Date(now + (session.remember ? REMEMBER_TTL : SESSION_TTL));
        await sessions.touch(session.id, expiresAt);
        if (session.remember) res.cookie(cookieName, token, cookieOptions(true, expiresAt));
      }

      if (user.totpEnabledAt && !session.twoFactorVerified) {
        req.pendingTwoFactor = { user, session };
      } else {
        req.auth = { user, session };
      }
      next();
    }) satisfies RequestHandler,
  };
}

export type SessionManager = ReturnType<typeof createSessionManager>;

/** Middleware: rejects the request unless someone is signed in. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(new HttpError(401, 'Please sign in to continue.'));
  next();
};

/** For handlers behind requireAuth. */
export function authOf(req: Request): AuthContext {
  if (!req.auth) throw new HttpError(401, 'Please sign in to continue.');
  return req.auth;
}
