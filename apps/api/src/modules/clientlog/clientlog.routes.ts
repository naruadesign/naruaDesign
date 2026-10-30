import { Router } from 'express';
import { z } from 'zod';
import { clientLogEnabled, type Env } from '../../config/env';
import type { ActionLog } from '../../lib/actionLog';
import { createRateLimit } from '../../middleware/rateLimit';
import { validate } from '../../middleware/validate';

const eventSchema = z.object({
  kind: z.enum(['navigate', 'click', 'submit', 'api', 'error', 'render', 'info']),
  /** The source file or page module the event came from, e.g. "TaskPanel.tsx". */
  file: z.string().max(120).optional(),
  action: z.string().max(200),
  path: z.string().max(300).optional(),
  detail: z
    .record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean()]))
    .refine((d) => Object.keys(d).length <= 12, 'Too many details')
    .optional(),
});
const payloadSchema = z.object({ events: z.array(eventSchema).min(1).max(50) });

/**
 * /api/log — browser activity for the debug log. Only active where CLIENT_LOG is on (local and
 * staging by default; off in production). Accepts signed-in users and visitors alike.
 */
export function createClientLogRouter({ env, log }: { env: Env; log: ActionLog }) {
  const router = Router();
  const enabled = clientLogEnabled(env) && log.mode !== 'off';

  // The web app asks once at start-up whether to send anything.
  router.get('/config', (_req, res) => {
    res.json({ enabled, debug: enabled && log.mode === 'debug' });
  });

  router.post('/', createRateLimit({ windowMinutes: 1, max: 120 }), (req, res) => {
    if (!enabled) return void res.status(204).end();
    const { events } = validate(payloadSchema, req.body);
    const auth = (req as { auth?: { user: { id: string; email: string } } }).auth;
    const user = auth ? `${auth.user.id} ${auth.user.email}` : '-';
    for (const event of events) {
      log.log(
        event.kind === 'error' ? 'error' : event.kind === 'render' ? 'debug' : 'info',
        'browser',
        `${event.kind} ${event.action}`,
        { src: event.file, page: event.path, user, ip: req.ip, ...event.detail },
      );
    }
    res.status(204).end();
  });

  return router;
}
