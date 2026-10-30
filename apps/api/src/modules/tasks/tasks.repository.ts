import type { TaskPriority, TaskStatus, TaskType } from '@narua/shared';
import { and, asc, count, desc, eq, gt, gte, isNull, max, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import {
  taskFiles,
  taskImages,
  taskMessages,
  tasks,
  taskUpdates,
  users,
  type TaskFileRow,
  type TaskImageRow,
  type TaskLink,
  type TaskMessageRow,
  type TaskRow,
  type TaskUpdateRow,
} from '../../db/schema';
import { PAGE_SIZE } from '../admin/admin.repository';

export type Task = TaskRow;
export type TaskImage = TaskImageRow;
export type TaskFile = TaskFileRow;
export type TaskMessage = TaskMessageRow & {
  authorEmail: string | null;
  authorRole: string | null;
};
export type TaskUpdate = TaskUpdateRow & { authorEmail: string | null; authorRole: string | null };
export type TaskWithCounts = Task & { imageCount: number; clientEmail: string };

export interface TaskFields {
  title: string;
  description: string;
  contentHtml: string;
  status: TaskStatus;
  /** Optional: when left out, a new task gets 'others' / 'medium' and an update keeps the old value. */
  taskType?: TaskType;
  priority?: TaskPriority;
  progress: number;
  dueDate: string | null;
  completedAt: Date | null;
}

// Explicit table names: inside a select list the query builder leaves columns unqualified.
// Only the client's own images count here; images attached to admin updates belong to the updates.
const imageCount = sql<number>`(select count(*)::int from task_images ti where ti.task_id = "tasks"."id" and ti.update_id is null)`;

export function createTasksRepository(db: Db) {
  const withCounts = () =>
    db
      .select({ task: tasks, imageCount, clientEmail: users.email })
      .from(tasks)
      .innerJoin(users, eq(users.id, tasks.userId));

  const flatten = (
    rows: { task: Task; imageCount: number; clientEmail: string }[],
  ): TaskWithCounts[] =>
    rows.map((r) => ({ ...r.task, imageCount: r.imageCount, clientEmail: r.clientEmail }));

  return {
    async create(input: TaskFields & { userId: string; createdBy: string }) {
      const [row] = await db.insert(tasks).values(input).returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    },

    /** An admin changes where the work stands. The client's own text is never updated. */
    async updateProgress(
      id: string,
      patch: {
        status: TaskStatus;
        progress: number;
        dueDate: string | null;
        completedAt: Date | null;
      },
    ) {
      const [row] = await db.update(tasks).set(patch).where(eq(tasks.id, id)).returning();
      return row ?? null;
    },

    /** Marks a task Done (progress 100%, completion time set). Returns false if it was not found. */
    async markDone(id: string, at: Date) {
      const rows = await db
        .update(tasks)
        .set({ status: 'done', progress: 100, completedAt: at })
        .where(eq(tasks.id, id))
        .returning({ id: tasks.id });
      return rows.length > 0;
    },

    async findById(id: string): Promise<TaskWithCounts | null> {
      return flatten(await withCounts().where(eq(tasks.id, id)))[0] ?? null;
    },

    async delete(id: string) {
      await db.delete(tasks).where(eq(tasks.id, id));
    },

    /** A client's tasks: open ones first, then most recently updated. */
    async listForUser(userId: string) {
      return flatten(
        await withCounts()
          .where(eq(tasks.userId, userId))
          .orderBy(sql`${tasks.status} = 'done'`, desc(tasks.updatedAt)),
      );
    },

    /** Admin list: open tasks first, most urgent priority first, then most recently updated. */
    async listAll({
      status,
      taskType,
      priority,
      page,
    }: {
      status?: TaskStatus;
      taskType?: TaskType;
      priority?: TaskPriority;
      page: number;
    }) {
      const where = and(
        status ? eq(tasks.status, status) : undefined,
        taskType ? eq(tasks.taskType, taskType) : undefined,
        priority ? eq(tasks.priority, priority) : undefined,
      );
      const items = flatten(
        await withCounts()
          .where(where)
          .orderBy(
            sql`${tasks.status} = 'done'`,
            sql`case ${tasks.priority} when 'blocker' then 0 when 'critical' then 1 when 'high' then 2 when 'medium' then 3 else 4 end`,
            desc(tasks.updatedAt),
          )
          .limit(PAGE_SIZE)
          .offset((page - 1) * PAGE_SIZE),
      );
      const [total] = await db.select({ value: count() }).from(tasks).where(where);
      return { items, total: total?.value ?? 0 };
    },

    /** Marks the task as changed (e.g. a new update or image) so it sorts to the top. */
    async touch(id: string) {
      await db.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, id));
    },

    // --- Images ---
    listImages: (taskId: string): Promise<TaskImage[]> =>
      db
        .select()
        .from(taskImages)
        .where(eq(taskImages.taskId, taskId))
        .orderBy(asc(taskImages.sortOrder), asc(taskImages.createdAt)),

    async countImages(taskId: string) {
      const [row] = await db
        .select({ value: count() })
        .from(taskImages)
        .where(eq(taskImages.taskId, taskId));
      return row?.value ?? 0;
    },

    async addImage(input: Omit<TaskImage, 'createdAt' | 'sortOrder'>) {
      const [last] = await db
        .select({ value: max(taskImages.sortOrder) })
        .from(taskImages)
        .where(eq(taskImages.taskId, input.taskId));
      const [row] = await db
        .insert(taskImages)
        .values({ ...input, sortOrder: (last?.value ?? -1) + 1 })
        .returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    },

    /**
     * The image, the client who owns its task, and whether it hangs on an internal admin update
     * (such images are never shown to the client). Used for access checks.
     */
    async findImage(id: string) {
      const [row] = await db
        .select({
          image: taskImages,
          ownerId: tasks.userId,
          updateInternal: taskUpdates.internal,
        })
        .from(taskImages)
        .innerJoin(tasks, eq(tasks.id, taskImages.taskId))
        .leftJoin(taskUpdates, eq(taskUpdates.id, taskImages.updateId))
        .where(eq(taskImages.id, id));
      return row ?? null;
    },

    /** How many of this client's tasks are not Done yet (a client may have only one at a time). */
    async countOpenForUser(userId: string) {
      const [row] = await db
        .select({ value: count() })
        .from(tasks)
        .where(and(eq(tasks.userId, userId), ne(tasks.status, 'done')));
      return row?.value ?? 0;
    },

    // --- Chat ---
    async addMessage(input: { taskId: string; authorId: string; body: string }) {
      const [row] = await db.insert(taskMessages).values(input).returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    },

    /** Oldest first. With `after`, only messages at or after that moment (the page de-duplicates). */
    async listMessages(taskId: string, after?: Date): Promise<TaskMessage[]> {
      const rows = await db
        .select({ message: taskMessages, authorEmail: users.email, authorRole: users.role })
        .from(taskMessages)
        .leftJoin(users, eq(users.id, taskMessages.authorId))
        .where(
          after
            ? and(eq(taskMessages.taskId, taskId), gte(taskMessages.createdAt, after))
            : eq(taskMessages.taskId, taskId),
        )
        .orderBy(asc(taskMessages.createdAt))
        .limit(500);
      return rows.map((r) => ({
        ...r.message,
        authorEmail: r.authorEmail,
        authorRole: r.authorRole,
      }));
    },

    async markChatNotified(taskId: string, who: 'client' | 'team', at: Date) {
      await db
        .update(tasks)
        .set(who === 'client' ? { chatNotifiedClientAt: at } : { chatNotifiedTeamAt: at })
        .where(eq(tasks.id, taskId));
    },

    /** Client messages the team has not seen yet (since they last opened the chat). */
    async countUnreadChatForTeam(taskId: string) {
      const [row] = await db
        .select({ value: count() })
        .from(taskMessages)
        .innerJoin(tasks, eq(tasks.id, taskMessages.taskId))
        .innerJoin(users, eq(users.id, taskMessages.authorId))
        .where(
          and(
            eq(taskMessages.taskId, taskId),
            eq(users.role, 'client'),
            or(isNull(tasks.chatTeamSeenAt), gt(taskMessages.createdAt, tasks.chatTeamSeenAt)),
          ),
        );
      return row?.value ?? 0;
    },

    async markChatSeenByTeam(taskId: string, at: Date) {
      await db.update(tasks).set({ chatTeamSeenAt: at }).where(eq(tasks.id, taskId));
    },

    // --- Non-image attachments ---
    listFiles: (taskId: string): Promise<TaskFile[]> =>
      db
        .select()
        .from(taskFiles)
        .where(eq(taskFiles.taskId, taskId))
        .orderBy(asc(taskFiles.createdAt)),

    async countFiles(taskId: string) {
      const [row] = await db
        .select({ value: count() })
        .from(taskFiles)
        .where(eq(taskFiles.taskId, taskId));
      return row?.value ?? 0;
    },

    async addFile(input: Omit<TaskFile, 'createdAt'>) {
      const [row] = await db.insert(taskFiles).values(input).returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    },

    /** The file, the client who owns its task, and whether it hangs on an internal admin update. */
    async findFile(id: string) {
      const [row] = await db
        .select({ file: taskFiles, ownerId: tasks.userId, updateInternal: taskUpdates.internal })
        .from(taskFiles)
        .innerJoin(tasks, eq(tasks.id, taskFiles.taskId))
        .leftJoin(taskUpdates, eq(taskUpdates.id, taskFiles.updateId))
        .where(eq(taskFiles.id, id));
      return row ?? null;
    },

    // --- Updates timeline ---
    async addUpdate(input: {
      taskId: string;
      authorId: string;
      body: string;
      links: TaskLink[];
      internal: boolean;
    }) {
      const [row] = await db.insert(taskUpdates).values(input).returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    },

    async listUpdates(taskId: string, includeInternal: boolean): Promise<TaskUpdate[]> {
      const rows = await db
        .select({ update: taskUpdates, authorEmail: users.email, authorRole: users.role })
        .from(taskUpdates)
        .leftJoin(users, eq(users.id, taskUpdates.authorId))
        .where(
          includeInternal
            ? eq(taskUpdates.taskId, taskId)
            : and(eq(taskUpdates.taskId, taskId), eq(taskUpdates.internal, false)),
        )
        .orderBy(desc(taskUpdates.createdAt));
      return rows.map((r) => ({
        ...r.update,
        authorEmail: r.authorEmail,
        authorRole: r.authorRole,
      }));
    },
  };
}

export type TasksRepository = ReturnType<typeof createTasksRepository>;
