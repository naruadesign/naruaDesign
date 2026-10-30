import { isAdminRole } from '@narua/shared';
import express, { Router, type RequestHandler } from 'express';
import { HttpError } from '../../middleware/errors';
import { authOf, requireAuth } from '../auth/session';
import type { BillingService } from './billing.service';

/**
 * Stripe → us. Mounted BEFORE the JSON body parser: signature verification needs the
 * exact raw bytes Stripe sent. No session or CSRF checks here; the signature is the proof.
 */
export function createStripeWebhookRouter(billing: BillingService) {
  const router = Router();
  router.post('/', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
    await billing.handleWebhook(req.body as Buffer, req.get('stripe-signature'));
    res.json({ received: true });
  });
  return router;
}

/** Browser → us. Signed-in users only. */
export function createBillingRouter(billing: BillingService) {
  const router = Router();
  router.use(requireAuth);

  router.get('/summary', async (req, res) => {
    res.json({ billing: await billing.summary(authOf(req).user) });
  });

  router.post('/checkout', async (req, res) => {
    res.json({ url: await billing.checkoutUrl(authOf(req).user, req.body) });
  });

  router.post('/cancel', async (req, res) => {
    await billing.cancelSubscription(authOf(req).user);
    res.json({ ok: true });
  });

  router.post('/portal', async (req, res) => {
    res.json({ url: await billing.portalUrl(authOf(req).user) });
  });

  return router;
}

/**
 * Paid plan or active free trial required (admins always pass). Use after requireAuth.
 * Without access, clients only see the plans page.
 */
export function requireSubscription(billing: BillingService): RequestHandler {
  return async (req, _res, next) => {
    try {
      const user = authOf(req).user;
      if (isAdminRole(user.role)) return next();
      if ((await billing.summary(user)).hasAccess) return next();
      next(
        new HttpError(
          403,
          'Choose a plan or start your free trial to see your projects.',
          undefined,
          'SUBSCRIPTION_REQUIRED',
        ),
      );
    } catch (err) {
      next(err);
    }
  };
}
