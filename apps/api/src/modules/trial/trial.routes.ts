import { Router } from 'express';
import { authOf, requireAuth } from '../auth/session';
import type { BillingService } from '../billing/billing.service';
import type { TrialService } from './trial.service';

/** /api/trial — start or end the in-app free trial. Returns the refreshed plan summary. */
export function createTrialRouter(trial: TrialService, billing: BillingService) {
  const router = Router();
  router.use(requireAuth);

  router.post('/start', async (req, res) => {
    const { user } = authOf(req);
    await trial.start(user);
    res.status(201).json({ billing: await billing.summary(user) });
  });

  router.post('/cancel', async (req, res) => {
    const { user } = authOf(req);
    await trial.cancel(user);
    res.json({ billing: await billing.summary(user) });
  });

  return router;
}
