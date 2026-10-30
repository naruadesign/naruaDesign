import { Router } from 'express';
import { createRateLimit } from '../../middleware/rateLimit';
import type { ContactService } from './contact.service';

export function createContactRouter(service: ContactService) {
  const router = Router();

  router.post('/', createRateLimit({ windowMinutes: 15, max: 5 }), async (req, res) => {
    await service.submit(req.body, req.ip);
    res.status(201).json({ ok: true });
  });

  return router;
}
