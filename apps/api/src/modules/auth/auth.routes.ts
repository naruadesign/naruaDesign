import { Router } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { createRateLimit, emailKey } from '../../middleware/rateLimit';
import { HttpError } from '../../middleware/errors';
import type { AuthService } from './auth.service';
import type { SessionManager } from './session';
import type { TwoFactorService } from './twoFactor.service';

export function createAuthRouter(
  auth: AuthService,
  session: SessionManager,
  twoFactor: TwoFactorService,
) {
  const router = Router();

  router.post('/register', createRateLimit({ windowMinutes: 60, max: 5 }), async (req, res) => {
    await auth.register(req.body);
    res.status(201).json({ ok: true });
  });

  router.post(
    '/verify-email',
    createRateLimit({ windowMinutes: 15, max: 10 }),
    async (req, res) => {
      await auth.verifyEmail(req.body);
      res.json({ ok: true });
    },
  );

  router.post(
    '/resend-verification',
    createRateLimit({ windowMinutes: 15, max: 3, keyBy: emailKey }),
    async (req, res) => {
      await auth.resendVerification(req.body);
      res.json({ ok: true });
    },
  );

  router.post(
    '/login',
    createRateLimit({ windowMinutes: 15, max: 20 }), // per IP
    createRateLimit({ windowMinutes: 15, max: 5, keyBy: emailKey, onlyFailures: true }), // per account
    async (req, res) => {
      const { user, remember } = await auth.authenticate(req.body);
      await session.start(req, res, user, remember);
      // Admins with 2FA: the session is "pending" until /2fa/verify accepts their code.
      if (user.totpEnabledAt) {
        res.json({ user: null, twoFactorRequired: true });
        return;
      }
      res.json({ user: auth.toPublicUser(user) });
    },
  );

  router.post('/logout', async (req, res) => {
    await session.end(req, res);
    res.status(204).end();
  });

  /** Who is signed in? Returns { user: null } rather than 401 so pages can check quietly. */
  router.get('/me', (req, res) => {
    res.json({
      user: req.auth ? auth.toPublicUser(req.auth.user) : null,
      twoFactorRequired: Boolean(req.pendingTwoFactor),
    });
  });

  /** Second step of signing in for users with an authenticator app. */
  router.post(
    '/2fa/verify',
    createRateLimit({
      windowMinutes: 15,
      max: 5,
      onlyFailures: true,
      keyBy: (req) => `2fa:${req.pendingTwoFactor?.user.id ?? ipKeyGenerator(req.ip ?? '')}`,
    }),
    async (req, res) => {
      if (!req.pendingTwoFactor) throw new HttpError(401, 'Please sign in again.');
      const user = await twoFactor.verifySignIn(req.pendingTwoFactor, req.body);
      res.json({ user: auth.toPublicUser(user) });
    },
  );

  router.post(
    '/forgot-password',
    createRateLimit({ windowMinutes: 15, max: 5 }),
    createRateLimit({ windowMinutes: 60, max: 3, keyBy: emailKey }),
    async (req, res) => {
      await auth.forgotPassword(req.body);
      res.json({ ok: true });
    },
  );

  router.post(
    '/reset-password',
    createRateLimit({ windowMinutes: 15, max: 10 }),
    async (req, res) => {
      await auth.resetPassword(req.body);
      session.clearCookie(res);
      res.json({ ok: true });
    },
  );

  router.post(
    '/confirm-email-change',
    createRateLimit({ windowMinutes: 15, max: 10 }),
    async (req, res) => {
      await auth.confirmEmailChange(req.body);
      res.json({ ok: true });
    },
  );

  return router;
}
