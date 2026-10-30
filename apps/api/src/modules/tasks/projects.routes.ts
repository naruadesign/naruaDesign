import { ATTACHMENT_LIMITS } from '@narua/shared';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from '../../middleware/errors';
import { createRateLimit } from '../../middleware/rateLimit';
import { imageUpload, uploadErrors } from '../../middleware/upload';
import { authOf, requireAuth } from '../auth/session';
import type { TasksService } from './tasks.service';

/**
 * /api/projects — a client's own tasks (internal admin notes are never included).
 * `paidOnly` blocks clients without a paid plan or active trial.
 */
export function createProjectsRouter(tasks: TasksService, paidOnly: RequestHandler) {
  const router = Router();
  router.use(requireAuth, paidOnly);

  router.get('/', async (req, res) => {
    res.json({ projects: await tasks.listForClient(authOf(req).user) });
  });

  router.post('/', createRateLimit({ windowMinutes: 60, max: 20 }), async (req, res) => {
    res.status(201).json({ project: await tasks.createForClient(authOf(req).user, req.body) });
  });

  router.get('/:id', async (req, res) => {
    if (!z.uuid().safeParse(req.params.id).success) throw new HttpError(404, 'Task not found.');
    res.json({ project: await tasks.detailForClient(authOf(req).user, req.params.id) });
  });

  router.post('/:id/close', createRateLimit({ windowMinutes: 60, max: 60 }), async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) throw new HttpError(404, 'Task not found.');
    res.json({ project: await tasks.closeForClient(authOf(req).user, id.data) });
  });

  /** `?after=<ISO time>` returns only newer messages (the chat polls with it). */
  const afterOf = (value: unknown) => {
    const parsed = z.iso.datetime().safeParse(value);
    return parsed.success ? new Date(parsed.data) : undefined;
  };

  router.get('/:id/messages', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) throw new HttpError(404, 'Task not found.');
    res.json({
      messages: await tasks.listMessagesForClient(
        authOf(req).user,
        id.data,
        afterOf(req.query.after),
      ),
    });
  });

  router.post('/:id/messages', createRateLimit({ windowMinutes: 1, max: 20 }), async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) throw new HttpError(404, 'Task not found.');
    res
      .status(201)
      .json({ message: await tasks.postMessageForClient(authOf(req).user, id.data, req.body) });
  });

  router.post(
    '/:id/attachments',
    createRateLimit({ windowMinutes: 60, max: 60 }),
    imageUpload.array('attachments', ATTACHMENT_LIMITS.maxFilesPerUpload),
    async (req, res) => {
      const id = z.uuid().safeParse(req.params.id);
      if (!id.success) throw new HttpError(404, 'Task not found.');
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      res.status(201).json(await tasks.addAttachmentsForClient(authOf(req).user, id.data, files));
    },
  );

  router.use(uploadErrors);
  return router;
}

/** /api/files — task images, only for the task's client (with a plan/trial) and admins. */
export function createFilesRouter(tasks: TasksService, paidOnly: RequestHandler) {
  const router = Router();
  router.use(requireAuth, paidOnly);

  router.get('/task-images/:id/:variant', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const variant = z.enum(['full', 'thumb']).safeParse(req.params.variant);
    if (!id.success || !variant.success) throw new HttpError(404, 'Not found.');

    const file = await tasks.imagePathFor(authOf(req).user, id.data, variant.data);
    // Private: browsers may cache it for a day, shared caches/CDNs must not.
    res.set('Cache-Control', 'private, max-age=86400, immutable');
    res.type('image/webp');
    res.sendFile(file, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Not found.' });
    });
  });

  // Non-image attachments are always downloaded, never shown in the page.
  router.get('/task-files/:id', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) throw new HttpError(404, 'Not found.');

    const file = await tasks.attachmentFor(authOf(req).user, id.data);
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type(file.contentType);
    res.download(file.path, file.name, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Not found.' });
    });
  });

  return router;
}
