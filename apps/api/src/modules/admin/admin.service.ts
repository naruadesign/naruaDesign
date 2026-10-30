import {
  addAdminSchema,
  isAdminRole,
  userListQuerySchema,
  type AdminContactMessage,
  type AdminUserDetail,
  type AdminUserRow,
  type AuditEntry,
} from '@narua/shared';
import { z } from 'zod';
import type { Env } from '../../config/env';
import { renderEmail } from '../../lib/emailTemplate';
import { HttpError } from '../../middleware/errors';
import { validate } from '../../middleware/validate';
import type { AuthService } from '../auth/auth.service';
import { toPublicUser } from '../auth/auth.service';
import type { SessionsRepository } from '../auth/sessions.repository';
import type { TwoFactorService } from '../auth/twoFactor.service';
import type { BillingService } from '../billing/billing.service';
import type { Notifier } from '../notifications/notifier';
import type { TasksService } from '../tasks/tasks.service';
import type { TrialService } from '../trial/trial.service';
import type { User, UsersRepository } from '../users/users.repository';
import { PAGE_SIZE, type AdminRepository } from './admin.repository';

interface AdminServiceDeps {
  env: Env;
  admin: AdminRepository;
  users: UsersRepository;
  sessions: SessionsRepository;
  auth: AuthService;
  billing: BillingService;
  tasks: TasksService;
  trial: TrialService;
  twoFactor: TwoFactorService;
  notify: Notifier;
}

const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });
const messagesQuerySchema = pageSchema.extend({ archived: z.stringbool().default(false) });
const messagePatchSchema = z.object({
  read: z.boolean().optional(),
  archived: z.boolean().optional(),
});

export function createAdminService(deps: AdminServiceDeps) {
  const { env, admin, users, sessions, auth, billing, tasks, trial, twoFactor, notify } = deps;

  async function getUser(id: string) {
    const user = z.uuid().safeParse(id).success ? await users.findById(id) : null;
    if (!user) throw new HttpError(404, 'User not found.');
    return user;
  }

  /** Admins manage clients; only the owner may act on admin accounts. */
  function assertCanManage(actor: User, target: User) {
    if (target.id === actor.id) throw new HttpError(400, "You can't do that to your own account.");
    if (target.role === 'owner')
      throw new HttpError(403, 'The owner account cannot be changed here.');
    if (isAdminRole(target.role) && actor.role !== 'owner') {
      throw new HttpError(403, 'Only the owner can manage admin accounts.');
    }
  }

  const audit = (actor: User, action: string, target: User, details?: Record<string, unknown>) =>
    admin.audit({
      actorId: actor.id,
      actorEmail: actor.email,
      action,
      targetType: 'user',
      targetId: target.id,
      details: { email: target.email, ...details },
    });

  return {
    stats: () => admin.stats(),

    async listUsers(query: unknown) {
      const q = validate(userListQuerySchema, query);
      const { items, total } = await admin.listUsers(q);
      const rows: AdminUserRow[] = items.map((r) => ({
        ...r,
        plan: r.plan ?? 'starter',
        createdAt: r.createdAt.toISOString(),
      }));
      return { items: rows, page: q.page, pageSize: PAGE_SIZE, total };
    },

    async userDetail(id: string): Promise<AdminUserDetail> {
      const user = await getUser(id);
      const [summary, taskList, userSessions] = await Promise.all([
        billing.summary(user),
        tasks.listForClient(user),
        sessions.listForUser(user.id),
      ]);
      return {
        user: {
          ...toPublicUser(user),
          disabled: user.disabledAt !== null,
          disabledReason: user.disabledReason,
          termsVersion: user.termsVersion,
        },
        billing: summary,
        tasks: taskList,
        sessionCount: userSessions.length,
      };
    },

    async setDisabled(actor: User, id: string, disabled: boolean) {
      const user = await getUser(id);
      assertCanManage(actor, user);
      await admin.setDisabled(user.id, disabled);
      if (disabled) await sessions.deleteAllForUser(user.id);
      // Reactivated after the free-trial deadline: give them a fresh 3 months.
      else await trial.restartCountdown(user.id);
      await audit(actor, disabled ? 'user.disable' : 'user.enable', user);
    },

    async signOutEverywhere(actor: User, id: string) {
      const user = await getUser(id);
      assertCanManage(actor, user);
      await sessions.deleteAllForUser(user.id);
      await audit(actor, 'user.sign_out_all', user);
    },

    async resendVerification(actor: User, id: string) {
      const user = await getUser(id);
      if (user.emailVerifiedAt) throw new HttpError(400, 'This account is already activated.');
      await auth.resendVerification({ email: user.email });
      await audit(actor, 'user.resend_verification', user);
    },

    async deleteUser(actor: User, id: string) {
      const user = await getUser(id);
      assertCanManage(actor, user);
      if (await billing.hasRenewingSubscription(user.id)) {
        throw new HttpError(
          409,
          'This client has an active subscription. Cancel it in Stripe first.',
        );
      }
      await users.delete(user.id);
      await audit(actor, 'user.delete', user);
    },

    // ---------- Admin team (owner only) ----------
    async listAdmins() {
      return (await admin.listAdmins()).map((a) => ({
        id: a.id,
        email: a.email,
        role: a.role,
        twoFactorEnabled: a.totpEnabledAt !== null,
        createdAt: a.createdAt.toISOString(),
      }));
    },

    /** Gives an existing, activated account admin access. */
    async addAdmin(actor: User, input: unknown) {
      const { email } = validate(addAdminSchema, input);
      const user = await users.findByEmail(email);
      if (!user || !user.emailVerifiedAt) {
        throw new HttpError(
          400,
          'Ask them to create and activate a Narua account first, then add them here.',
          {
            email: 'No activated account with this email.',
          },
        );
      }
      if (isAdminRole(user.role)) throw new HttpError(409, 'This person is already an admin.');
      if ((await admin.countAdmins()) >= env.MAX_ADMINS) {
        throw new HttpError(409, `You can have at most ${env.MAX_ADMINS} admins.`);
      }
      await admin.setRole(user.id, 'admin');
      await sessions.deleteAllForUser(user.id); // sign in again to set up 2FA
      await audit(actor, 'admin.add', user);
      await notify.email({
        to: user.email,
        subject: 'You are now a Narua admin',
        ...renderEmail({
          heading: 'You have admin access',
          paragraphs: [
            `${actor.email} added you as an admin of Narua Design.`,
            'Sign in and you will be asked to set up an authenticator app (two-factor sign-in) before you can use the admin panel.',
          ],
          button: { label: 'Sign in', url: `${env.APP_URL}/login` },
        }),
      });
    },

    async removeAdmin(actor: User, id: string) {
      const user = await getUser(id);
      assertCanManage(actor, user);
      if (user.role !== 'admin') throw new HttpError(400, 'This person is not an admin.');
      await admin.setRole(user.id, 'client');
      await twoFactor.reset(user.id);
      await audit(actor, 'admin.remove', user);
    },

    /** For an admin who lost their phone: they set up a new authenticator at next sign-in. */
    async resetTwoFactor(actor: User, id: string) {
      const user = await getUser(id);
      assertCanManage(actor, user);
      await twoFactor.reset(user.id);
      await audit(actor, 'admin.reset_2fa', user);
    },

    // ---------- Contact inbox ----------
    async listMessages(query: unknown) {
      const q = validate(messagesQuerySchema, query);
      const { items, total } = await admin.listMessages(q);
      const rows: AdminContactMessage[] = items.map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        phoneCountry: m.phoneCountry,
        phoneE164: m.phoneE164,
        subject: m.subject,
        country: m.country,
        timeZone: m.timeZone,
        preferredAt: m.preferredAt?.toISOString() ?? null,
        message: m.message,
        emailSent: m.emailSent,
        read: m.readAt !== null,
        archived: m.archivedAt !== null,
        createdAt: m.createdAt.toISOString(),
      }));
      return { items: rows, page: q.page, pageSize: PAGE_SIZE, total };
    },

    async updateMessage(id: string, input: unknown) {
      const patch = validate(messagePatchSchema, input);
      if (!z.uuid().safeParse(id).success || !(await admin.updateMessage(id, patch))) {
        throw new HttpError(404, 'Message not found.');
      }
    },

    // ---------- Audit log ----------
    async listAudit(query: unknown) {
      const { page } = validate(pageSchema, query);
      const { items, total } = await admin.listAudit(page);
      const rows: AuditEntry[] = items.map((a) => ({
        id: a.id,
        actorEmail: a.actorEmail,
        action: a.action,
        targetType: a.targetType,
        targetId: a.targetId,
        details: a.details,
        createdAt: a.createdAt.toISOString(),
      }));
      return { items: rows, page, pageSize: PAGE_SIZE, total };
    },
  };
}

export type AdminService = ReturnType<typeof createAdminService>;
