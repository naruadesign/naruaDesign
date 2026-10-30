import { ATTACHMENT_LIMITS, TASK_PRIORITIES, TASK_STATUSES, TASK_TYPES } from '@narua/shared';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../middleware/errors';
import { imageUpload as upload, uploadErrors } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import { authOf } from '../auth/session';
import type { TasksService } from '../tasks/tasks.service';
import { requireAdmin, requireOwner } from './admin.guards';
import type { AdminService } from './admin.service';

const taskListQuery = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  taskType: z.enum(TASK_TYPES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** /api/admin/* — the admin panel's API. */
export function createAdminRouter(admin: AdminService, tasks: TasksService) {
  const router = Router();
  router.use(requireAdmin);
  const actor = (req: Parameters<typeof authOf>[0]) => authOf(req).user;

  router.get('/stats', async (_req, res) => {
    res.json(await admin.stats());
  });

  // ---- Users ----
  router.get('/users', async (req, res) => {
    res.json(await admin.listUsers(req.query));
  });
  router.get('/users/:id', async (req, res) => {
    res.json(await admin.userDetail(req.params.id));
  });
  router.post('/users/:id/disable', async (req, res) => {
    await admin.setDisabled(actor(req), req.params.id, true);
    res.json({ ok: true });
  });
  router.post('/users/:id/enable', async (req, res) => {
    await admin.setDisabled(actor(req), req.params.id, false);
    res.json({ ok: true });
  });
  router.post('/users/:id/sign-out', async (req, res) => {
    await admin.signOutEverywhere(actor(req), req.params.id);
    res.json({ ok: true });
  });
  router.post('/users/:id/resend-verification', async (req, res) => {
    await admin.resendVerification(actor(req), req.params.id);
    res.json({ ok: true });
  });
  router.delete('/users/:id', async (req, res) => {
    await admin.deleteUser(actor(req), req.params.id);
    res.status(204).end();
  });

  // ---- Tasks ----
  const taskId = (id: string) => {
    if (!z.uuid().safeParse(id).success) throw new HttpError(404, 'Task not found.');
    return id;
  };
  router.get('/tasks', async (req, res) => {
    res.json(await tasks.listAll(validate(taskListQuery, req.query)));
  });
  router.get('/tasks/:id', async (req, res) => {
    res.json({ task: await tasks.detailForAdmin(taskId(req.params.id)) });
  });
  // Tasks are written by clients and never edited by the team: only the progress can change.
  router.patch('/tasks/:id/status', async (req, res) => {
    res.json({ task: await tasks.updateProgress(actor(req), taskId(req.params.id), req.body) });
  });
  router.delete('/tasks/:id', async (req, res) => {
    await tasks.remove(actor(req), taskId(req.params.id));
    res.status(204).end();
  });
  router.get('/tasks/:id/messages', async (req, res) => {
    const after = z.iso.datetime().safeParse(req.query.after);
    res.json({
      messages: await tasks.listMessagesForAdmin(
        taskId(req.params.id),
        after.success ? new Date(after.data) : undefined,
      ),
    });
  });
  router.post('/tasks/:id/messages', async (req, res) => {
    res.status(201).json({
      message: await tasks.postMessageForAdmin(actor(req), taskId(req.params.id), req.body),
    });
  });
  router.get('/tasks/:id/messages/unread', async (req, res) => {
    res.json(await tasks.unreadChatForAdmin(taskId(req.params.id)));
  });
  router.post('/tasks/:id/messages/seen', async (req, res) => {
    await tasks.markChatSeenForAdmin(taskId(req.params.id));
    res.status(204).end();
  });

  /**
   * Posts an update. Sent as JSON, or as multipart (fields body, links = JSON text, internal =
   * "true"/"false") when files are attached in the field "attachments".
   */
  router.post(
    '/tasks/:id/updates',
    upload.array('attachments', ATTACHMENT_LIMITS.maxFilesPerUpload),
    async (req, res) => {
      const raw = req.body as Record<string, unknown>;
      let links: unknown = raw.links;
      if (typeof links === 'string') {
        try {
          links = JSON.parse(links);
        } catch {
          throw new HttpError(400, 'The links could not be read.');
        }
      }
      const input = {
        body: raw.body,
        links,
        internal: typeof raw.internal === 'string' ? raw.internal === 'true' : raw.internal,
      };
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      res.status(201).json({
        update: await tasks.addUpdate(actor(req), taskId(String(req.params.id)), input, files),
      });
    },
  );

  // ---- Contact inbox ----
  router.get('/messages', async (req, res) => {
    res.json(await admin.listMessages(req.query));
  });
  router.patch('/messages/:id', async (req, res) => {
    await admin.updateMessage(req.params.id, req.body);
    res.json({ ok: true });
  });

  // ---- Audit log ----
  router.get('/audit', async (req, res) => {
    res.json(await admin.listAudit(req.query));
  });

  // ---- Admin team (owner only) ----
  router.get('/admins', requireOwner, async (_req, res) => {
    res.json({ admins: await admin.listAdmins() });
  });
  router.post('/admins', requireOwner, async (req, res) => {
    await admin.addAdmin(actor(req), req.body);
    res.status(201).json({ ok: true });
  });
  router.delete('/admins/:id', requireOwner, async (req, res) => {
    await admin.removeAdmin(actor(req), String(req.params.id));
    res.status(204).end();
  });
  router.post('/admins/:id/reset-2fa', requireOwner, async (req, res) => {
    await admin.resetTwoFactor(actor(req), String(req.params.id));
    res.json({ ok: true });
  });

  router.use(uploadErrors);
  return router;
}
