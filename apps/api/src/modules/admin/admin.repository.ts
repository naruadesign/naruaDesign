import type { UserFilter, UserRole } from '@narua/shared';
import { and, count, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client';
import {
  auditLog,
  contactMessages,
  subscriptions,
  tasks,
  users,
  type AuditLogRow,
  type ContactMessageRow,
} from '../../db/schema';

export const PAGE_SIZE = 25;

/** A subscription that currently gives access (mirrors hasPaidAccess in @narua/shared). */
/** For subqueries on `subscriptions s`: gives access now (mirrors hasPaidAccess in @narua/shared). */
const ACCESS_SQL = sql.raw(
  `(s.current_period_end > now() and (s.status in ('active', 'trialing') or (s.status = 'past_due' and s.first_paid_at is not null)))`,
);

/** Same rule on the `subscriptions` table directly. */
const hasAccess = sql`(${subscriptions.currentPeriodEnd} > now() and (${subscriptions.status} in ('active', 'trialing') or (${subscriptions.status} = 'past_due' and ${subscriptions.firstPaidAt} is not null)))`;

export interface UserListRow {
  id: string;
  email: string;
  role: UserRole;
  phoneE164: string;
  emailVerified: boolean;
  disabled: boolean;
  /** Why it is disabled: 'trial_expired' (automatic) or null (an admin did it). */
  disabledReason: string | null;
  plan: 'pro' | 'enterprise' | null;
  subscriptionStatus: string | null;
  openTasks: number;
  createdAt: Date;
}

export interface AuditInput {
  actorId: string;
  actorEmail: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
}

/** Read-heavy queries used only by the admin panel. */
export function createAdminRepository(db: Db) {
  /** Escapes % and _ so a search for "a_b" matches literally. */
  const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  function userFilter(filter: UserFilter, q: string): SQL | undefined {
    const parts: (SQL | undefined)[] = [];
    if (q) {
      parts.push(
        sql`(${users.email} ilike ${likePattern(q)} or ${users.phoneE164} like ${likePattern(q.replace(/\s/g, ''))})`,
      );
    }
    switch (filter) {
      case 'clients':
        parts.push(eq(users.role, 'client'));
        break;
      case 'admins':
        parts.push(inArray(users.role, ['admin', 'owner']));
        break;
      case 'unverified':
        parts.push(isNull(users.emailVerifiedAt));
        break;
      case 'disabled':
        parts.push(isNotNull(users.disabledAt));
        break;
      case 'subscribers':
        parts.push(
          sql`exists (select 1 from ${subscriptions} where ${subscriptions.userId} = ${users.id} and ${hasAccess})`,
        );
        break;
    }
    return and(...parts);
  }

  return {
    async listUsers({ q, filter, page }: { q: string; filter: UserFilter; page: number }) {
      const where = userFilter(filter, q);
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          role: users.role,
          phoneE164: users.phoneE164,
          emailVerifiedAt: users.emailVerifiedAt,
          disabledAt: users.disabledAt,
          disabledReason: users.disabledReason,
          createdAt: users.createdAt,
          // Correlated subqueries use explicit table names: inside a select list the query
          // builder leaves columns unqualified, which would make "id" ambiguous here.
          plan: sql<'pro' | 'enterprise' | null>`(
            select s.plan from subscriptions s
            where s.user_id = "users"."id" and ${ACCESS_SQL}
            order by s.updated_at desc limit 1)`,
          subscriptionStatus: sql<string | null>`(
            select s.status from subscriptions s
            where s.user_id = "users"."id"
            order by (${ACCESS_SQL}) desc, s.updated_at desc limit 1)`,
          openTasks: sql<number>`(
            select count(*)::int from tasks t
            where t.user_id = "users"."id" and t.status <> 'done')`,
        })
        .from(users)
        .where(where)
        .orderBy(desc(users.createdAt))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE);

      const [total] = await db.select({ value: count() }).from(users).where(where);
      const items: UserListRow[] = rows.map((r) => ({
        id: r.id,
        email: r.email,
        role: r.role,
        phoneE164: r.phoneE164,
        emailVerified: r.emailVerifiedAt !== null,
        disabled: r.disabledAt !== null,
        disabledReason: r.disabledReason,
        plan: r.plan,
        subscriptionStatus: r.subscriptionStatus,
        openTasks: r.openTasks,
        createdAt: r.createdAt,
      }));
      return { items, total: total?.value ?? 0 };
    },

    async stats() {
      const one = async (q: Promise<{ value: number }[]>) => (await q)[0]?.value ?? 0;
      return {
        clients: await one(
          db.select({ value: count() }).from(users).where(eq(users.role, 'client')),
        ),
        activeSubscriptions: await one(
          db.select({ value: count() }).from(subscriptions).where(hasAccess),
        ),
        paymentProblems: await one(
          db
            .select({ value: count() })
            .from(subscriptions)
            .where(and(eq(subscriptions.status, 'past_due'), hasAccess)),
        ),
        openTasks: await one(
          db
            .select({ value: count() })
            .from(tasks)
            .where(sql`${tasks.status} <> 'done'`),
        ),
        unreadMessages: await one(
          db
            .select({ value: count() })
            .from(contactMessages)
            .where(and(isNull(contactMessages.readAt), isNull(contactMessages.archivedAt))),
        ),
      };
    },

    async setRole(userId: string, role: UserRole) {
      await db.update(users).set({ role }).where(eq(users.id, userId));
    },

    async setDisabled(userId: string, disabled: boolean, reason: string | null = null) {
      await db
        .update(users)
        .set({ disabledAt: disabled ? new Date() : null, disabledReason: disabled ? reason : null })
        .where(eq(users.id, userId));
    },

    async countAdmins() {
      const [row] = await db.select({ value: count() }).from(users).where(eq(users.role, 'admin'));
      return row?.value ?? 0;
    },

    listAdmins: () =>
      db
        .select({
          id: users.id,
          email: users.email,
          role: users.role,
          totpEnabledAt: users.totpEnabledAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(inArray(users.role, ['admin', 'owner']))
        .orderBy(users.createdAt),

    // --- Contact inbox ---
    async listMessages({ archived, page }: { archived: boolean; page: number }) {
      const where = archived
        ? isNotNull(contactMessages.archivedAt)
        : isNull(contactMessages.archivedAt);
      const items: ContactMessageRow[] = await db
        .select()
        .from(contactMessages)
        .where(where)
        .orderBy(desc(contactMessages.createdAt))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE);
      const [total] = await db.select({ value: count() }).from(contactMessages).where(where);
      return { items, total: total?.value ?? 0 };
    },

    async updateMessage(id: string, patch: { read?: boolean; archived?: boolean }) {
      const set: Partial<ContactMessageRow> = {};
      if (patch.read !== undefined) set.readAt = patch.read ? new Date() : null;
      if (patch.archived !== undefined) set.archivedAt = patch.archived ? new Date() : null;
      const rows = await db
        .update(contactMessages)
        .set(set)
        .where(eq(contactMessages.id, id))
        .returning({ id: contactMessages.id });
      return rows.length > 0;
    },

    // --- Audit log ---
    async audit(entry: AuditInput) {
      await db.insert(auditLog).values({ ...entry, details: entry.details ?? {} });
    },

    async listAudit(page: number) {
      const items: AuditLogRow[] = await db
        .select()
        .from(auditLog)
        .orderBy(desc(auditLog.createdAt))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE);
      const [total] = await db.select({ value: count() }).from(auditLog);
      return { items, total: total?.value ?? 0 };
    },
  };
}

export type AdminRepository = ReturnType<typeof createAdminRepository>;
