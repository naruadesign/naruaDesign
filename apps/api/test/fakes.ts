import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import type { AppDeps } from '../src/app';
import { loadEnv } from '../src/config/env';
import type { MailMessage } from '../src/lib/mailer';
import type { PasswordHasher } from '../src/lib/password';
import { createLogger } from '../src/logger';
import type { EmailToken } from '../src/modules/auth/emailTokens.repository';
import type { Session } from '../src/modules/auth/sessions.repository';
import type { Subscription } from '../src/modules/billing/billing.repository';
import type { FreeTrial } from '../src/modules/trial/trial.repository';
import type { SubscriptionSnapshot } from '../src/modules/billing/stripe.gateway';
import type { NewContactMessage } from '../src/modules/contact/contact.repository';
import type { SmsRecord } from '../src/modules/sms/sms.repository';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { noopActionLog, type ActionLog } from '../src/lib/actionLog';
import { createImageStore } from '../src/lib/imageStore';
import { ScannerUnavailableError, type VirusScanner } from '../src/lib/virusScan';
import type { User } from '../src/modules/users/users.repository';
import type {
  AnalyticsRepository,
  Attribution,
  NewAnalyticsEvent,
  NewPageView,
} from '../src/modules/analytics/analytics.repository';
import { noGeoLocator, type GeoLocator } from '../src/modules/analytics/geoip';

interface FakeOptions {
  captchaPasses?: boolean;
  mailFails?: boolean;
  /** Configure Stripe (default true). */
  billing?: boolean;
  /** Configure Twilio (default true). */
  sms?: boolean;
  smsBudgetUsd?: number;
  /** Capture the activity log (default: a no-op). */
  actionLog?: ActionLog;
  /** Extra environment settings, e.g. { CLIENT_LOG: 'off' }. */
  env?: Record<string, string>;
  /** Replace the default fake virus scanner (null = scanning not configured). */
  virusScanner?: VirusScanner | null;
  /** Visitor locations (default: nobody can be located). */
  geo?: GeoLocator;
}

export const WEBHOOK_SECRET = 'whsec_test_secret';
const stripeForSigning = new Stripe('sk_test_fake');

/** Builds a correctly signed Stripe webhook request body + header, offline. */
export function signedStripeEvent(type: string, object: object, id = `evt_${randomUUID()}`) {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object } });
  const signature = stripeForSigning.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  });
  return { payload, signature };
}

/** Fast stand-in for argon2 so tests stay quick. The real hasher has its own test. */
export const fakeHasher: PasswordHasher = {
  hash: async (password) => `hashed:${password}`,
  verify: async (hash, password) => hash === `hashed:${password}`,
  needsRehash: () => false,
};

function uniqueViolation(constraint: string) {
  return Object.assign(new Error('duplicate key'), { code: '23505', constraint });
}

/**
 * Builds AppDeps with in-memory fakes so tests never touch a real DB, SMTP server or network.
 * The fakes mimic the real database rules (unique email/phone, single-use tokens).
 */
export function createTestDeps(options: FakeOptions = {}) {
  const sentMail: MailMessage[] = [];
  const contactRows: (NewContactMessage & { id: string; emailSent: boolean })[] = [];
  const users: User[] = [];
  const sessions: Session[] = [];
  const tokens: EmailToken[] = [];
  const subscriptions: Subscription[] = [];
  const processedEvents = new Set<string>();
  const freeTrials: FreeTrial[] = [];
  const pageViewRows: (NewPageView & { durationSeconds: number | null })[] = [];
  const analyticsEventRows: NewAnalyticsEvent[] = [];
  /** Tests set `down = true` to simulate ClamAV being unreachable. */
  const scannerState = { down: false };
  const isActiveNeverSubscribed = (userId: string) =>
    !users.find((u) => u.id === userId)?.disabledAt &&
    !subscriptions.some((x) => x.userId === userId);
  const withUser = (rows: FreeTrial[]) =>
    rows.map((trial) => ({
      trial: { ...trial },
      userId: trial.userId,
      email: users.find((u) => u.id === trial.userId)?.email ?? '',
    }));
  const smsLog: (SmsRecord & { createdAt: Date })[] = [];
  const sentTexts: { to: string; body: string }[] = [];
  /** What the fake Stripe API returns for each subscription ID. Tests edit this. */
  const stripeSubscriptions = new Map<string, SubscriptionSnapshot>();
  const billingOn = options.billing ?? true;
  const recovery: { userId: string; codeHash: string; usedAt: Date | null }[] = [];

  /** Admin and task data need real SQL: those features are covered by *.db.test.ts files. */
  const dbOnly = new Proxy({} as never, {
    get: (_t, prop) => () => {
      throw new Error(`repositories.${String(prop)} needs a real database (write a .db.test.ts)`);
    },
  });

  const deps: AppDeps = {
    env: loadEnv({
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:5173',
      OWNER_EMAIL: 'owner@naruadesign.com',
      OWNER_PHONE: '+19492829597',
      SMS_MONTHLY_BUDGET_USD: String(options.smsBudgetUsd ?? 10),
      ...options.env,
      ...(billingOn && {
        STRIPE_SECRET_KEY: 'sk_test_fake',
        STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
        STRIPE_LINK_PRO_MONTHLY: 'https://buy.stripe.com/test_pro_monthly',
        STRIPE_LINK_PRO_YEARLY: 'https://buy.stripe.com/test_pro_yearly',
        STRIPE_LINK_ENTERPRISE_MONTHLY: 'https://buy.stripe.com/test_ent_monthly',
        STRIPE_LINK_ENTERPRISE_YEARLY: 'https://buy.stripe.com/test_ent_yearly',
      }),
    }),
    actionLog: options.actionLog ?? noopActionLog,
    logger: createLogger('silent'),
    mailer: {
      async send(message) {
        if (options.mailFails) throw new Error('SMTP down');
        sentMail.push(message);
      },
    },
    captcha: { verify: async () => options.captchaPasses ?? true },
    hasher: fakeHasher,
    billingGateway: billingOn
      ? {
          parseWebhook: (raw, signature) =>
            stripeForSigning.webhooks.constructEvent(raw, signature, WEBHOOK_SECRET),
          async getSubscription(id) {
            const snapshot = stripeSubscriptions.get(id);
            if (!snapshot) throw new Error(`No fake Stripe subscription ${id}`);
            return { ...snapshot };
          },
          // Single-person fake: every live fake subscription belongs to the test user.
          async listOpenSubscriptionIds() {
            return [...stripeSubscriptions.values()]
              .filter((s) => ['active', 'trialing', 'past_due'].includes(s.status))
              .map((s) => s.id);
          },
          async cancelSubscriptionNow(id) {
            const snapshot = stripeSubscriptions.get(id);
            if (snapshot) snapshot.status = 'canceled';
          },
          async cancelSubscription(id) {
            const snapshot = stripeSubscriptions.get(id);
            if (snapshot) snapshot.cancelAtPeriodEnd = true;
          },
          createPortalSession: async (customerId) =>
            `https://billing.stripe.com/p/session/test_${customerId}`,
        }
      : null,
    imageStore: createImageStore(mkdtempSync(path.join(tmpdir(), 'narua-test-uploads-'))),
    geo: options.geo ?? noGeoLocator,
    // Stand-in for ClamAV: flags the harmless EICAR test string, like the real thing does.
    virusScanner:
      options.virusScanner === undefined
        ? {
            async scan(content) {
              if (scannerState.down) throw new ScannerUnavailableError('down');
              if (content.includes('ENCRYPTED-TEST-MARKER'))
                return { status: 'infected', signature: 'Heuristics.Encrypted.Zip' };
              return content.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')
                ? { status: 'infected', signature: 'Eicar-Test-Signature' }
                : { status: 'clean' };
            },
          }
        : options.virusScanner,
    smsProvider:
      (options.sms ?? true)
        ? {
            async send(to, body) {
              sentTexts.push({ to, body });
              return { id: `SM${sentTexts.length}` };
            },
          }
        : null,
    repositories: {
      contact: {
        async create(message) {
          const row = { ...message, id: String(contactRows.length + 1), emailSent: false };
          contactRows.push(row);
          return { id: row.id };
        },
        async markEmailSent(id) {
          const row = contactRows.find((r) => r.id === id);
          if (row) row.emailSent = true;
        },
      },

      users: {
        findById: async (id) => users.find((u) => u.id === id) ?? null,
        findByEmail: async (email) => users.find((u) => u.email === email) ?? null,
        findByPhone: async (phone) => users.find((u) => u.phoneE164 === phone) ?? null,
        findByStripeCustomerId: async (customerId) =>
          users.find((u) => u.stripeCustomerId === customerId) ?? null,
        async setStripeCustomerId(id, customerId) {
          const user = users.find((u) => u.id === id);
          if (user) user.stripeCustomerId = customerId;
        },
        async create(input) {
          if (users.some((u) => u.email === input.email))
            throw uniqueViolation('users_email_unique');
          if (users.some((u) => u.phoneE164 === input.phoneE164)) {
            throw uniqueViolation('users_phone_e164_unique');
          }
          const now = new Date();
          const user: User = {
            ...input,
            id: randomUUID(),
            role: 'client',
            emailVerifiedAt: null,
            termsAcceptedAt: now,
            disabledAt: null,
            disabledReason: null,
            stripeCustomerId: null,
            totpSecretEncrypted: null,
            totpEnabledAt: null,
            totpLastStep: null,
            createdAt: now,
            updatedAt: now,
          };
          users.push(user);
          return user;
        },
        async markEmailVerified(id) {
          const user = users.find((u) => u.id === id);
          if (user && !user.emailVerifiedAt) user.emailVerifiedAt = new Date();
        },
        async updatePassword(id, passwordHash) {
          const user = users.find((u) => u.id === id);
          if (user) user.passwordHash = passwordHash;
        },
        async updateEmail(id, email) {
          if (users.some((u) => u.email === email && u.id !== id)) {
            throw uniqueViolation('users_email_unique');
          }
          const user = users.find((u) => u.id === id);
          if (user) user.email = email;
        },
        async updatePhone(id, phoneCountry, phoneE164) {
          const user = users.find((u) => u.id === id);
          if (user) Object.assign(user, { phoneCountry, phoneE164 });
        },
        async setTotpSecret(id, encrypted) {
          const user = users.find((u) => u.id === id);
          if (user) {
            Object.assign(user, {
              totpSecretEncrypted: encrypted,
              totpEnabledAt: null,
              totpLastStep: null,
            });
          }
        },
        async enableTotp(id, step) {
          const user = users.find((u) => u.id === id);
          if (user) Object.assign(user, { totpEnabledAt: new Date(), totpLastStep: step });
        },
        async setTotpLastStep(id, step) {
          const user = users.find((u) => u.id === id);
          if (user) user.totpLastStep = step;
        },
        async delete(id) {
          const index = users.findIndex((u) => u.id === id);
          if (index >= 0) users.splice(index, 1);
          // ON DELETE CASCADE
          for (const list of [sessions, tokens, subscriptions]) {
            for (let i = list.length - 1; i >= 0; i--)
              if (list[i]?.userId === id) list.splice(i, 1);
          }
        },
        async deleteUnverifiedCreatedBefore(date) {
          const before = users.length;
          for (let i = users.length - 1; i >= 0; i--) {
            const u = users[i];
            if (u && !u.emailVerifiedAt && u.createdAt < date) users.splice(i, 1);
          }
          return before - users.length;
        },
      },

      sessions: {
        async create(input) {
          const now = new Date();
          const session: Session = {
            ...input,
            twoFactorVerified: input.twoFactorVerified ?? false,
            id: randomUUID(),
            lastSeenAt: now,
            createdAt: now,
          };
          sessions.push(session);
          return session;
        },
        findByTokenHash: async (hash) => sessions.find((s) => s.tokenHash === hash) ?? null,
        async touch(id, expiresAt) {
          const session = sessions.find((s) => s.id === id);
          if (session) Object.assign(session, { expiresAt, lastSeenAt: new Date() });
        },
        async markTwoFactorVerified(id) {
          const session = sessions.find((x) => x.id === id);
          if (session) session.twoFactorVerified = true;
        },
        listForUser: async (userId) => sessions.filter((s) => s.userId === userId),
        async deleteForUser(userId, id) {
          const index = sessions.findIndex((s) => s.id === id && s.userId === userId);
          if (index < 0) return false;
          sessions.splice(index, 1);
          return true;
        },
        async deleteAllForUser(userId, exceptId) {
          for (let i = sessions.length - 1; i >= 0; i--) {
            const s = sessions[i];
            if (s?.userId === userId && s.id !== exceptId) sessions.splice(i, 1);
          }
        },
        async deleteById(id) {
          const index = sessions.findIndex((s) => s.id === id);
          if (index >= 0) sessions.splice(index, 1);
        },
        async deleteExpired(now) {
          const before = sessions.length;
          for (let i = sessions.length - 1; i >= 0; i--) {
            const s = sessions[i];
            if (s && s.expiresAt < now) sessions.splice(i, 1);
          }
          return before - sessions.length;
        },
      },

      tokens: {
        async create(input) {
          tokens.push({
            ...input,
            newEmail: input.newEmail ?? null,
            id: randomUUID(),
            usedAt: null,
            createdAt: new Date(),
          });
        },
        async consume(hash, purpose, now) {
          const token = tokens.find(
            (t) => t.tokenHash === hash && t.purpose === purpose && !t.usedAt && t.expiresAt > now,
          );
          if (!token) return null;
          token.usedAt = now;
          return token;
        },
        async invalidateForUser(userId, purpose) {
          for (const t of tokens) {
            if (t.userId === userId && t.purpose === purpose && !t.usedAt) t.usedAt = new Date();
          }
        },
        async deleteStale(now) {
          const before = tokens.length;
          for (let i = tokens.length - 1; i >= 0; i--) {
            const t = tokens[i];
            if (t && (t.usedAt || t.expiresAt < now)) tokens.splice(i, 1);
          }
          return before - tokens.length;
        },
      },

      billing: {
        // Return copies, like a real database: callers must not see later updates.
        findByStripeId: async (id) => {
          const row = subscriptions.find((x) => x.stripeSubscriptionId === id);
          return row ? { ...row } : null;
        },
        listForUser: async (userId) =>
          subscriptions
            .filter((x) => x.userId === userId)
            .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
            .map((x) => ({ ...x })),
        async upsert(row) {
          const existing = subscriptions.find(
            (x) => x.stripeSubscriptionId === row.stripeSubscriptionId,
          );
          if (existing) {
            Object.assign(existing, row, { updatedAt: new Date() });
            return { ...existing };
          }
          const created = {
            ...row,
            firstPaidAt: null,
            id: randomUUID(),
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          subscriptions.push(created);
          return { ...created };
        },
        async markFirstPaid(id, paidAt) {
          const row = subscriptions.find((x) => x.stripeSubscriptionId === id);
          if (row && !row.firstPaidAt) row.firstPaidAt = paidAt;
        },
        isEventProcessed: async (id) => processedEvents.has(id),
        async markEventProcessed(id) {
          processedEvents.add(id);
        },
      },

      sms: {
        async record(entry) {
          smsLog.push({ ...entry, createdAt: new Date() });
        },
        countSince: async (status, since) =>
          smsLog.filter((e) => e.status === status && e.createdAt >= since).length,
      },

      recovery: {
        async replaceForUser(userId, hashes) {
          for (let i = recovery.length - 1; i >= 0; i--) {
            if (recovery[i]?.userId === userId) recovery.splice(i, 1);
          }
          recovery.push(...hashes.map((codeHash) => ({ userId, codeHash, usedAt: null })));
        },
        async consume(userId, codeHash) {
          const code = recovery.find(
            (r) => r.userId === userId && r.codeHash === codeHash && !r.usedAt,
          );
          if (!code) return false;
          code.usedAt = new Date();
          return true;
        },
        countUnused: async (userId) =>
          recovery.filter((r) => r.userId === userId && !r.usedAt).length,
      },
      admin: dbOnly,
      tasks: dbOnly,
      analytics: {
        async insertView(view) {
          if (pageViewRows.some((v) => v.id === view.id)) return false;
          pageViewRows.push({ ...view, durationSeconds: null });
          return true;
        },
        async findOpenSession(visitorHash, since) {
          const latest = pageViewRows
            .filter((v) => v.visitorHash === visitorHash && v.createdAt >= since)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
          return latest?.sessionId ?? null;
        },
        async setDuration(viewId, seconds, notBefore) {
          const row = pageViewRows.find((v) => v.id === viewId);
          if (row && row.durationSeconds === null && row.createdAt >= notBefore)
            row.durationSeconds = seconds;
        },
        async insertEvent(event) {
          analyticsEventRows.push(event);
        },
        async attributionFor(visitorHash): Promise<Attribution | null> {
          const mine = pageViewRows
            .filter((v) => v.visitorHash === visitorHash && !v.isBot)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
          const latest = mine.at(-1);
          if (!latest) return null;
          const first = mine.find((v) => v.isEntry);
          return {
            sessionId: latest.sessionId,
            source: first?.source ?? 'Direct',
            medium: first?.medium ?? 'direct',
            campaign: first?.campaign ?? null,
            country: first?.country ?? null,
            region: first?.region ?? null,
          };
        },
        /** The real aggregates are tested against Postgres (analytics.db.test.ts); this is a stub. */
        async report(w) {
          const human = pageViewRows.filter(
            (v) => !v.isBot && v.createdAt >= w.from && v.createdAt < w.to,
          );
          const visitors = new Set(human.map((v) => v.visitorHash)).size;
          const sessions = new Set(human.map((v) => v.sessionId)).size;
          const empty = {
            views: 0,
            visitors: 0,
            sessions: 0,
            bounceRate: 0,
            avgVisitSeconds: 0,
            viewsPerVisit: 0,
          };
          return {
            totals: {
              ...empty,
              views: human.length,
              visitors,
              sessions,
              viewsPerVisit: sessions ? human.length / sessions : 0,
            },
            previous: empty,
            botViews: pageViewRows.filter((v) => v.isBot).length,
            liveVisitors: visitors,
            series: [],
            pages: [],
            countries: [],
            regions: [],
            cities: [],
            sources: [],
            campaigns: [],
            devices: [],
            browsers: [],
            systems: [],
            languages: [],
            weekdays: [0, 0, 0, 0, 0, 0, 0],
            hours: Array.from({ length: 24 }, () => 0),
            events: [],
          };
        },
        async rollupAndPurge(before) {
          const keepViews = pageViewRows.filter((v) => v.createdAt >= before);
          const keepEvents = analyticsEventRows.filter((e) => e.createdAt >= before);
          const removed = {
            views: pageViewRows.length - keepViews.length,
            events: analyticsEventRows.length - keepEvents.length,
          };
          pageViewRows.splice(0, pageViewRows.length, ...keepViews);
          analyticsEventRows.splice(0, analyticsEventRows.length, ...keepEvents);
          return removed;
        },
      } satisfies AnalyticsRepository,
      trials: {
        find: async (userId) => {
          const row = freeTrials.find((t) => t.userId === userId);
          return row ? { ...row } : null;
        },
        async create(input) {
          const row: FreeTrial = {
            ...input,
            startedAt: new Date(),
            cancelledAt: null,
            endNotifiedAt: null,
            warnedAt: null,
          };
          freeTrials.push(row);
          return { ...row };
        },
        async cancel(userId, now, deactivateAt) {
          const row = freeTrials.find((t) => t.userId === userId);
          if (row) Object.assign(row, { cancelledAt: now, endsAt: now, deactivateAt });
        },
        listEndedUnnotified: async (now) =>
          withUser(freeTrials.filter((t) => t.endsAt <= now && !t.endNotifiedAt)),
        listDueWarning: async (now, soon) =>
          withUser(
            freeTrials.filter(
              (t) =>
                t.deactivateAt > now &&
                t.deactivateAt <= soon &&
                !t.warnedAt &&
                isActiveNeverSubscribed(t.userId),
            ),
          ),
        listDueDeactivation: async (now) =>
          withUser(
            freeTrials.filter((t) => t.deactivateAt <= now && isActiveNeverSubscribed(t.userId)),
          ),
        async markEndNotified(userId, at) {
          const row = freeTrials.find((t) => t.userId === userId);
          if (row) row.endNotifiedAt = at;
        },
        async markWarned(userId, at) {
          const row = freeTrials.find((t) => t.userId === userId);
          if (row) row.warnedAt = at;
        },
        async resetDeadline(userId, deactivateAt) {
          const row = freeTrials.find((t) => t.userId === userId);
          if (row) Object.assign(row, { deactivateAt, warnedAt: null });
        },
      },
    },
  };

  return {
    deps,
    sentMail,
    contactRows,
    users,
    sessions,
    tokens,
    subscriptions,
    stripeSubscriptions,
    freeTrials,
    scannerState,
    smsLog,
    sentTexts,
    recovery,
    pageViewRows,
    analyticsEventRows,
  };
}

/** Pulls the ?token=... out of the most recent email whose subject matches. */
export function tokenFromMail(sentMail: MailMessage[], subjectIncludes: string): string {
  const mail = [...sentMail].reverse().find((m) => m.subject.includes(subjectIncludes));
  const match = mail?.text.match(/token=([A-Za-z0-9_-]+)/);
  if (!match?.[1]) throw new Error(`No token found in email "${subjectIncludes}"`);
  return match[1];
}
