import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  ATTACHMENT_LIMITS,
  attachmentKind,
  clientTaskSchema,
  isAdminRole,
  TASK_PRIORITY_LABELS,
  TASK_TYPE_LABELS,
  taskMessageSchema,
  taskProgressSchema,
  type TaskMessage as PublicTaskMessage,
  type TaskPriority,
  type TaskType,
  taskUpdateSchema,
  type PublicTaskFile,
  type PublicTaskImage,
  type PublicTaskUpdate,
  type TaskDetail,
  type TaskSummary,
} from '@narua/shared';
import type { Env } from '../../config/env';
import type { ImageStore } from '../../lib/imageStore';
import { InvalidImageError } from '../../lib/imageStore';
import {
  checkAttachment,
  cleanAttachmentName,
  contentTypeFor,
  InvalidAttachmentError,
} from '../../lib/attachments';
import { sanitizeRichText } from '../../lib/sanitize';
import { ScannerUnavailableError, type VirusScanner } from '../../lib/virusScan';
import type { Logger } from '../../logger';
import { HttpError } from '../../middleware/errors';
import { validate } from '../../middleware/validate';
import type { AdminRepository } from '../admin/admin.repository';
import { noopRealtime, type ChatSide, type RealtimePublisher } from '../realtime/realtime';
import type { Notifier } from '../notifications/notifier';
import type { User, UsersRepository } from '../users/users.repository';
import { taskEmails } from './tasks.emails';
import type {
  TaskFile,
  TaskImage,
  TaskMessage,
  TasksRepository,
  TaskUpdate,
  TaskWithCounts,
} from './tasks.repository';

interface TasksServiceDeps {
  env: Env;
  logger: Logger;
  tasks: TasksRepository;
  users: UsersRepository;
  admin: AdminRepository;
  images: ImageStore;
  /** Virus scanner for non-image uploads; null only when not configured (local development). */
  scanner: VirusScanner | null;
  notify: Notifier;
  /** Tells browsers watching the task about new chat messages (optional: tests leave it out). */
  realtime?: RealtimePublisher;
}

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
}

const NOT_FOUND = 'Task not found.';
/** At most one chat email to each side per task in this time. */
const CHAT_EMAIL_INTERVAL_MS = 15 * 60 * 1000;

function toSummary(t: TaskWithCounts): TaskSummary {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    taskType: t.taskType,
    priority: t.priority,
    progress: t.progress,
    dueDate: t.dueDate,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    imageCount: t.imageCount,
  };
}

function toPublicImage(img: TaskImage): PublicTaskImage {
  const base = `/api/files/task-images/${img.id}`;
  return {
    id: img.id,
    originalName: img.originalName,
    width: img.width,
    height: img.height,
    thumbUrl: `${base}/thumb`,
    fullUrl: `${base}/full`,
  };
}

function toPublicMessage(m: TaskMessage, viewer: 'client' | 'admin'): PublicTaskMessage {
  const fromTeam = m.authorRole !== null && isAdminRole(m.authorRole as User['role']);
  return {
    id: m.id,
    body: m.body,
    author: fromTeam ? 'team' : 'client',
    authorName:
      viewer === 'client' ? (fromTeam ? 'Narua team' : 'You') : (m.authorEmail ?? 'Former user'),
    createdAt: m.createdAt.toISOString(),
  };
}

function toPublicFile(file: TaskFile): PublicTaskFile {
  return {
    id: file.id,
    originalName: file.originalName,
    sizeBytes: file.sizeBytes,
    downloadUrl: `/api/files/task-files/${file.id}`,
  };
}

function toPublicUpdate(
  u: TaskUpdate,
  attachments: { images: PublicTaskImage[]; files: PublicTaskFile[] } = { images: [], files: [] },
): PublicTaskUpdate {
  return {
    id: u.id,
    images: attachments.images,
    files: attachments.files,
    body: u.body,
    links: u.links,
    internal: u.internal,
    // Clients see "Narua team" rather than individual staff emails.
    authorName: u.authorRole && isAdminRole(u.authorRole as User['role']) ? 'Narua team' : 'You',
    createdAt: u.createdAt.toISOString(),
  };
}

/** Keeps only a safe display name: no paths, no control characters. */
function cleanFileName(name: string) {
  return (path.basename(name).replace(/[^\p{L}\p{N}._ -]/gu, '_') || 'image').slice(0, 255);
}

export function createTasksService({
  env,
  logger,
  tasks,
  users,
  admin,
  images,
  scanner,
  notify,
  realtime = noopRealtime,
}: TasksServiceDeps) {
  const projectUrl = (id: string) => `${env.APP_URL}/projects/${id}`;

  async function getTask(id: string) {
    const task = await tasks.findById(id);
    if (!task) throw new HttpError(404, NOT_FOUND);
    return task;
  }

  async function detail(task: TaskWithCounts, includeInternal: boolean): Promise<TaskDetail> {
    const [imageRows, fileRows, updates] = await Promise.all([
      tasks.listImages(task.id),
      tasks.listFiles(task.id),
      tasks.listUpdates(task.id, includeInternal),
    ]);
    // Attachments with no update are the client's own; the others belong to an admin update.
    const ofUpdate = (updateId: string) => ({
      images: imageRows.filter((i) => i.updateId === updateId).map(toPublicImage),
      files: fileRows.filter((f) => f.updateId === updateId).map(toPublicFile),
    });
    return {
      ...toSummary(task),
      userId: task.userId,
      description: task.description,
      contentHtml: task.contentHtml,
      completedAt: task.completedAt?.toISOString() ?? null,
      createdAt: task.createdAt.toISOString(),
      images: imageRows.filter((i) => !i.updateId).map(toPublicImage),
      files: fileRows.filter((f) => !f.updateId).map(toPublicFile),
      updates: updates.map((u) => toPublicUpdate(u, ofUpdate(u.id))),
    };
  }

  async function emailClient(
    userId: string,
    message: { subject: string; html: string; text: string },
  ) {
    const client = await users.findById(userId);
    if (client && !client.disabledAt) await notify.user(client, message);
  }

  /** Saves a chat message, then emails the other side (at most once per 15 minutes per task). */
  async function postMessage(
    task: TaskWithCounts,
    actor: User,
    from: 'client' | 'team',
    input: unknown,
  ): Promise<TaskMessage> {
    if (task.status === 'done') {
      throw new HttpError(409, 'This task is done, so the chat is read-only.');
    }
    const { body } = validate(taskMessageSchema, input);
    const row = await tasks.addMessage({ taskId: task.id, authorId: actor.id, body });
    // Browsers watching this task fetch the new message straight away (no waiting for the next poll).
    realtime.publishMessage(task.id);

    const now = new Date();
    const last = from === 'client' ? task.chatNotifiedTeamAt : task.chatNotifiedClientAt;
    if (!last || now.getTime() - last.getTime() >= CHAT_EMAIL_INTERVAL_MS) {
      await tasks.markChatNotified(task.id, from === 'client' ? 'team' : 'client', now);
      const preview = body.length > 300 ? `${body.slice(0, 300)}…` : body;
      if (from === 'client') {
        const recipients = new Set([
          env.OWNER_EMAIL,
          ...(await admin.listAdmins()).map((a) => a.email),
        ]);
        const mail = taskEmails.chatFromClient(
          actor.email,
          task.title,
          preview,
          `${env.APP_URL}/admin/tasks/${task.id}`,
        );
        for (const to of recipients) await notify.email({ ...mail, to });
      } else {
        await emailClient(
          task.userId,
          taskEmails.chatFromTeam(task.title, preview, `${env.APP_URL}/dashboard?task=${task.id}`),
        );
      }
    }
    return { ...row, authorEmail: actor.email, authorRole: actor.role };
  }

  const audit = (
    actor: User,
    action: string,
    targetId: string,
    details?: Record<string, unknown>,
  ) =>
    admin.audit({
      actorId: actor.id,
      actorEmail: actor.email,
      action,
      targetType: 'task',
      targetId,
      details,
    });

  /** What was checked in an upload and is ready to be saved. Nothing is in the database yet. */
  interface Screened {
    /** Images already re-encoded on disk (not yet in the database). */
    images: {
      id: string;
      name: string;
      meta: { width: number; height: number; sizeBytes: number };
    }[];
    files: { file: UploadedFile; extension: string }[];
    rejected: string[];
    infected: string[];
    encrypted: string[];
  }

  /**
   * Checks every upload: images are re-encoded (which also neutralises anything hidden in them);
   * other files are checked by content and scanned for malware. Nothing reaches the database
   * here. If the scanner is down we refuse (never store unscanned files).
   */
  async function screenAttachments(
    task: TaskWithCounts,
    uploader: User,
    files: UploadedFile[],
  ): Promise<Screened> {
    if (!files.length) throw new HttpError(400, 'Please choose at least one file.');
    const existing = (await tasks.countImages(task.id)) + (await tasks.countFiles(task.id));
    if (existing + files.length > ATTACHMENT_LIMITS.maxFilesPerTask) {
      throw new HttpError(
        400,
        `A task can have at most ${ATTACHMENT_LIMITS.maxFilesPerTask} attachments.`,
      );
    }

    const result: Screened = { images: [], files: [], rejected: [], infected: [], encrypted: [] };
    for (const file of files) {
      const name = cleanAttachmentName(file.originalname);
      const kind = attachmentKind(file.originalname);
      if (kind === null) {
        result.rejected.push(name);
        continue;
      }

      if (kind === 'image') {
        const imageId = randomUUID();
        try {
          result.images.push({
            id: imageId,
            name,
            meta: await images.save(task.id, imageId, file.buffer),
          });
        } catch (err) {
          if (!(err instanceof InvalidImageError)) throw err;
          result.rejected.push(name);
        }
        continue;
      }

      let extension: string;
      try {
        extension = checkAttachment(file.originalname, file.buffer);
      } catch (err) {
        if (!(err instanceof InvalidAttachmentError)) throw err;
        result.rejected.push(name);
        continue;
      }
      if (scanner) {
        try {
          const verdict = await scanner.scan(file.buffer);
          if (verdict.status === 'infected') {
            // Password-protected archives cannot be scanned, so they are refused (not a "virus").
            if (verdict.signature.startsWith('Heuristics.Encrypted')) result.encrypted.push(name);
            else result.infected.push(name);
            logger.warn(
              { userId: uploader.id, taskId: task.id, file: name, signature: verdict.signature },
              'Blocked an infected upload',
            );
            await audit(uploader, 'task.file_blocked', task.id, {
              file: name,
              signature: verdict.signature,
            });
            continue;
          }
        } catch (err) {
          if (!(err instanceof ScannerUnavailableError)) throw err;
          logger.error({ err }, 'Virus scanner unavailable');
          await discard(task, result); // do not leave half-processed images behind
          throw new HttpError(
            503,
            'File scanning is temporarily unavailable. Please try again in a few minutes.',
          );
        }
      }
      result.files.push({ file, extension });
    }
    return result;
  }

  /** Throws away the images prepared by screenAttachments (when the upload is refused). */
  async function discard(task: TaskWithCounts, screened: Screened) {
    await Promise.all(screened.images.map((img) => images.remove(task.id, img.id)));
  }

  /** Saves what screenAttachments approved. `updateId` ties it to an admin update (null = client's own). */
  async function commitAttachments(
    task: TaskWithCounts,
    uploader: User,
    screened: Screened,
    updateId: string | null,
  ) {
    const savedImages: PublicTaskImage[] = [];
    for (const img of screened.images) {
      const row = await tasks.addImage({
        id: img.id,
        taskId: task.id,
        updateId,
        originalName: cleanFileName(img.name),
        uploadedBy: uploader.id,
        ...img.meta,
      });
      savedImages.push(toPublicImage(row));
    }
    const savedFiles: PublicTaskFile[] = [];
    for (const { file, extension } of screened.files) {
      const fileId = randomUUID();
      await images.saveFile(task.id, fileId, file.buffer);
      const row = await tasks.addFile({
        id: fileId,
        taskId: task.id,
        updateId,
        originalName: cleanAttachmentName(file.originalname),
        extension,
        sizeBytes: file.buffer.length,
        uploadedBy: uploader.id,
      });
      savedFiles.push(toPublicFile(row));
    }
    if (savedImages.length || savedFiles.length) await tasks.touch(task.id);
    return { images: savedImages, files: savedFiles };
  }

  return {
    // ---------- Client side ----------
    async listForClient(user: User): Promise<TaskSummary[]> {
      return (await tasks.listForUser(user.id)).map(toSummary);
    },

    async detailForClient(user: User, id: string): Promise<TaskDetail> {
      const task = await tasks.findById(id);
      // Same answer for "not yours" and "doesn't exist", so IDs can't be probed.
      if (!task || task.userId !== user.id) throw new HttpError(404, NOT_FOUND);
      return detail(task, false);
    },

    /** Path to an image file if this user may see it (task owner or admin), else 404. */
    async imagePathFor(user: User, imageId: string, variant: 'full' | 'thumb') {
      const found = await tasks.findImage(imageId);
      if (
        !found ||
        (found.ownerId !== user.id && !isAdminRole(user.role)) ||
        // Pictures on an internal admin note are for the team only.
        (found.updateInternal && !isAdminRole(user.role))
      ) {
        throw new HttpError(404, 'Not found.');
      }
      return images.filePath(found.image.taskId, found.image.id, variant);
    },

    /**
     * The client closes their own task (finished, or no longer needed): it becomes Done, the chat
     * turns read-only and they may add a new task. The owner and admins are told by email.
     */
    async closeForClient(user: User, id: string) {
      const task = await tasks.findById(id);
      if (!task || task.userId !== user.id) throw new HttpError(404, NOT_FOUND);
      if (task.status === 'done') throw new HttpError(409, 'This task is already done.');
      await tasks.markDone(id, new Date());
      await audit(user, 'task.client_close', id, { title: task.title, from: task.status });
      const recipients = new Set([
        env.OWNER_EMAIL,
        ...(await admin.listAdmins()).map((a) => a.email),
      ]);
      const mail = taskEmails.closedByClient(
        user.email,
        task.title,
        `${env.APP_URL}/admin/tasks/${id}`,
      );
      for (const to of recipients) await notify.email({ ...mail, to });
      const closed = await tasks.findById(id);
      return toSummary(closed ?? task);
    },

    // ---------- Chat ----------
    /** Which side of a task's chat the user is on (live updates): the team, the owner, or nobody. */
    async chatSideFor(userId: string, taskId: string): Promise<ChatSide | null> {
      const [user, task] = await Promise.all([users.findById(userId), tasks.findById(taskId)]);
      if (!user || !task) return null;
      if (isAdminRole(user.role)) return 'team';
      return task.userId === user.id ? 'client' : null;
    },

    async listMessagesForClient(user: User, id: string, after?: Date) {
      const task = await tasks.findById(id);
      if (!task || task.userId !== user.id) throw new HttpError(404, NOT_FOUND);
      return (await tasks.listMessages(id, after)).map((m) => toPublicMessage(m, 'client'));
    },

    async postMessageForClient(user: User, id: string, input: unknown) {
      const task = await tasks.findById(id);
      if (!task || task.userId !== user.id) throw new HttpError(404, NOT_FOUND);
      return toPublicMessage(await postMessage(task, user, 'client', input), 'client');
    },

    async listMessagesForAdmin(id: string, after?: Date) {
      await getTask(id);
      return (await tasks.listMessages(id, after)).map((m) => toPublicMessage(m, 'admin'));
    },

    async postMessageForAdmin(actor: User, id: string, input: unknown) {
      const task = await getTask(id);
      return toPublicMessage(await postMessage(task, actor, 'team', input), 'admin');
    },

    /** A paying client asks for new work. It starts as "Requested"; admins take it from there. */
    async createForClient(user: User, input: unknown) {
      const data = validate(clientTaskSchema, input);
      // One task at a time: a new one only once every earlier task is Done.
      if ((await tasks.countOpenForUser(user.id)) > 0) {
        throw new HttpError(
          409,
          'You already have an open task. You can add a new one once it is done.',
        );
      }
      const task = await tasks.create({
        ...data,
        userId: user.id,
        contentHtml: sanitizeRichText(data.contentHtml),
        status: 'requested',
        progress: 0,
        dueDate: null,
        completedAt: null,
        createdBy: user.id,
      });
      await audit(user, 'task.client_create', task.id, {
        title: task.title,
        taskType: task.taskType,
        priority: task.priority,
      });
      await notify.owner(
        taskEmails.newClientRequest(
          user.email,
          task.title,
          `${TASK_TYPE_LABELS[task.taskType]} · ${TASK_PRIORITY_LABELS[task.priority]} priority`,
          `${env.APP_URL}/admin/tasks/${task.id}`,
        ),
      );
      return { id: task.id };
    },

    /**
     * Attachments on the client's own task: images (re-encoded, shown in a gallery) and other
     * files (PDF, Office, text, ZIP; checked by content, downloaded as-is).
     */
    async addAttachmentsForClient(user: User, id: string, files: UploadedFile[]) {
      const task = await tasks.findById(id);
      if (!task || task.userId !== user.id) throw new HttpError(404, NOT_FOUND);
      const screened = await screenAttachments(task, user, files);
      const saved = await commitAttachments(task, user, screened, null);
      if (saved.images.length) {
        await audit(user, 'task.images_added', id, { count: saved.images.length });
      }
      if (saved.files.length)
        await audit(user, 'task.files_added', id, { count: saved.files.length });
      return {
        images: saved.images,
        files: saved.files,
        rejected: screened.rejected,
        infected: screened.infected,
        encrypted: screened.encrypted,
      };
    },

    /** Where to read a downloadable attachment from, if this user may have it (owner or admin). */
    async attachmentFor(user: User, fileId: string) {
      const found = await tasks.findFile(fileId);
      if (
        !found ||
        (found.ownerId !== user.id && !isAdminRole(user.role)) ||
        (found.updateInternal && !isAdminRole(user.role))
      ) {
        throw new HttpError(404, 'Not found.');
      }
      return {
        path: images.attachmentPath(found.file.taskId, found.file.id),
        name: found.file.originalName,
        contentType: contentTypeFor(found.file.extension),
      };
    },

    // ---------- Admin side ----------
    async listAll(query: {
      status?: TaskSummary['status'];
      taskType?: TaskType;
      priority?: TaskPriority;
      page: number;
    }) {
      const { items, total } = await tasks.listAll(query);
      return { items: items.map((t) => ({ ...toSummary(t), clientEmail: t.clientEmail })), total };
    },

    async detailForAdmin(id: string) {
      const task = await getTask(id);
      return {
        ...(await detail(task, true)),
        clientEmail: task.clientEmail,
        /** Client chat messages the team has not seen yet. */
        chatUnread: await tasks.countUnreadChatForTeam(id),
      };
    },

    /**
     * The team records where the work stands. Only status, progress and due date can change:
     * what the client wrote is never edited. Marking Done emails the client.
     */
    async updateProgress(actor: User, id: string, input: unknown) {
      const before = await getTask(id);
      const data = validate(taskProgressSchema, input);
      const nowDone = data.status === 'done' && before.status !== 'done';
      const updated = await tasks.updateProgress(id, {
        ...data,
        completedAt: data.status === 'done' ? (before.completedAt ?? new Date()) : null,
      });
      if (!updated) throw new HttpError(404, NOT_FOUND);
      await audit(actor, 'task.update', id, {
        ...(before.status !== data.status && { status: [before.status, data.status] }),
        ...(before.progress !== data.progress && { progress: [before.progress, data.progress] }),
      });
      if (nowDone)
        await emailClient(before.userId, taskEmails.completed(updated.title, projectUrl(id)));
      return updated;
    },

    async remove(actor: User, id: string) {
      const task = await getTask(id);
      await tasks.delete(id);
      await images
        .removeTask(id)
        .catch((err) => logger.error({ err, taskId: id }, 'Image cleanup failed'));
      await audit(actor, 'task.delete', id, { title: task.title, client: task.clientEmail });
    },

    /**
     * Posts a timeline entry, optionally with files and images. Everything is checked (and
     * scanned) first: if any file is refused, nothing is posted. Non-internal updates are emailed
     * to the client immediately.
     */
    async addUpdate(actor: User, id: string, input: unknown, files: UploadedFile[] = []) {
      const task = await getTask(id);
      const data = validate(taskUpdateSchema, input);

      let screened: Screened | null = null;
      if (files.length) {
        screened = await screenAttachments(task, actor, files);
        const problems = [
          ...screened.rejected.map((n) => `${n}: not an accepted file`),
          ...screened.infected.map((n) => `${n}: a virus was detected`),
          ...screened.encrypted.map((n) => `${n}: password-protected files cannot be accepted`),
        ];
        if (problems.length) {
          await discard(task, screened);
          throw new HttpError(400, `The update was not posted. ${problems.join(' · ')}`);
        }
      }

      const update = await tasks.addUpdate({ ...data, taskId: id, authorId: actor.id });
      const attached = screened
        ? await commitAttachments(task, actor, screened, update.id)
        : { images: [], files: [] };
      await tasks.touch(id);
      const attachments = attached.images.length + attached.files.length;
      await audit(actor, data.internal ? 'task.note' : 'task.update_posted', id, { attachments });
      if (!data.internal) {
        await emailClient(
          task.userId,
          taskEmails.update(
            task.title,
            data.body,
            task.status,
            task.progress,
            projectUrl(id),
            attachments,
          ),
        );
      }
      return { ...update, images: attached.images, files: attached.files };
    },

    // ---------- Chat: what is new for the team ----------
    async unreadChatForAdmin(id: string) {
      await getTask(id);
      return { count: await tasks.countUnreadChatForTeam(id) };
    },

    /** The team opened the chat: everything the client wrote so far counts as seen. */
    async markChatSeenForAdmin(id: string) {
      await getTask(id);
      await tasks.markChatSeenByTeam(id, new Date());
    },
  };
}

export type TasksService = ReturnType<typeof createTasksService>;
