import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../middleware/errors';
import { createRateLimit } from '../../middleware/rateLimit';
import { toPublicUser } from '../auth/auth.service';
import { authOf, requireAuth, type SessionManager } from '../auth/session';
import type { TwoFactorService } from '../auth/twoFactor.service';
import type { AccountService } from './account.service';

/** Everything here requires a signed-in user. */
export function createAccountRouter(
  account: AccountService,
  session: SessionManager,
  twoFactor: TwoFactorService,
) {
  const router = Router();
  router.use(requireAuth);

  // Password-checking endpoints get a limit so a stolen session can't brute-force the password.
  const sensitive = createRateLimit({ windowMinutes: 15, max: 10 });

  router.get('/', (req, res) => {
    res.json({ user: toPublicUser(authOf(req).user) });
  });

  router.patch('/profile', async (req, res) => {
    res.json({ user: await account.updateProfile(authOf(req).user, req.body) });
  });

  router.post('/change-password', sensitive, async (req, res) => {
    await account.changePassword(authOf(req), req.body);
    res.json({ ok: true });
  });

  router.post('/change-email', sensitive, async (req, res) => {
    await account.requestEmailChange(authOf(req).user, req.body);
    res.json({ ok: true });
  });

  router.get('/sessions', async (req, res) => {
    res.json({ sessions: await account.listSessions(authOf(req)) });
  });

  router.post('/sessions/revoke-others', async (req, res) => {
    await account.revokeOtherSessions(authOf(req));
    res.json({ ok: true });
  });

  router.delete('/sessions/:id', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) throw new HttpError(404, 'Session not found.');
    await account.revokeSession(authOf(req).user, id.data);
    res.status(204).end();
  });

  // --- Two-factor sign-in (admins) ---
  router.get('/2fa', async (req, res) => {
    res.json(await twoFactor.status(authOf(req).user));
  });

  router.post('/2fa/setup', sensitive, async (req, res) => {
    res.json(await twoFactor.beginSetup(authOf(req).user));
  });

  router.post('/2fa/enable', sensitive, async (req, res) => {
    res.json({ recoveryCodes: await twoFactor.enable(authOf(req), req.body) });
  });

  router.post('/2fa/recovery-codes', sensitive, async (req, res) => {
    res.json({ recoveryCodes: await twoFactor.regenerateRecoveryCodes(authOf(req), req.body) });
  });

  router.get('/export', async (req, res) => {
    res.attachment('narua-account-data.json');
    res.json(await account.exportData(authOf(req)));
  });

  router.delete('/', sensitive, async (req, res) => {
    await account.deleteAccount(authOf(req).user, req.body);
    session.clearCookie(res);
    res.status(204).end();
  });

  return router;
}
