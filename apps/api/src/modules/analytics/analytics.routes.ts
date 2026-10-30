import { analyticsEventSchema, isAdminRole, type AnalyticsEventName } from '@narua/shared';
import { Router, type Request, type RequestHandler } from 'express';
import { createRateLimit } from '../../middleware/rateLimit';
import { validate } from '../../middleware/validate';
import type { Logger } from '../../logger';
import { requireAdmin } from '../admin/admin.guards';
import type { AnalyticsService, RequestContext } from './analytics.service';

/** What the service needs from a request (the visitor's IP is only used in memory). */
function contextOf(req: Request): RequestContext {
  return {
    ip: req.ip ?? '',
    userAgent: req.get('user-agent') ?? '',
    isAdmin: Boolean(req.auth && isAdminRole(req.auth.user.role)),
    // Honour "Do Not Track" and Global Privacy Control on the server too.
    optedOut: req.get('dnt') === '1' || req.get('sec-gpc') === '1',
  };
}

/**
 * /api/analytics: the public beacons from the website. They answer 204 and carry no cookie;
 * the browser never waits for them.
 */
export function createAnalyticsRouter(analytics: AnalyticsService) {
  const router = Router();
  const limit = createRateLimit({ windowMinutes: 1, max: 90 });

  router.post('/view', limit, async (req, res) => {
    await analytics.recordView(req.body, contextOf(req));
    res.status(204).end();
  });
  router.post('/leave', limit, async (req, res) => {
    await analytics.recordLeave(req.body, contextOf(req));
    res.status(204).end();
  });
  router.post('/event', limit, async (req, res) => {
    const { name, label } = validate(analyticsEventSchema, req.body);
    await analytics.recordEvent(name, label, contextOf(req));
    res.status(204).end();
  });
  return router;
}

/** /api/admin/analytics: the dashboard's data (admins with 2FA only). */
export function createAdminAnalyticsRouter(analytics: AnalyticsService) {
  const router = Router();
  router.use(requireAdmin);
  router.get('/', async (req, res) => {
    res.json(await analytics.report(req.query));
  });
  return router;
}

/** Requests that mean "a visitor did something that matters": counted when they succeed. */
const CONVERSIONS: { method: string; path: string; name: AnalyticsEventName }[] = [
  { method: 'POST', path: '/api/contact', name: 'contact_submitted' },
  { method: 'POST', path: '/api/auth/register', name: 'signup_completed' },
  { method: 'POST', path: '/api/trial/start', name: 'trial_started' },
];

/**
 * Records the sign-up, contact form and trial conversions without touching those modules: when
 * the response is a success, the visitor (same day, same IP and browser) is credited to where
 * they first came from. A failure here never affects the request.
 */
export function conversionTracker(analytics: AnalyticsService, logger: Logger): RequestHandler {
  return (req, res, next) => {
    const rule = CONVERSIONS.find(
      (c) => c.method === req.method && c.path === (req.originalUrl.split('?')[0] ?? ''),
    );
    if (rule) {
      const ctx = contextOf(req);
      res.on('finish', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return;
        analytics.recordEvent(rule.name, null, ctx).catch((err: unknown) => {
          logger.warn({ err, event: rule.name }, 'Could not record analytics event');
        });
      });
    }
    next();
  };
}
