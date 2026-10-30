import type { Server } from 'node:http';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Env } from './config/env';
import { createEncryptor } from './lib/encryption';
import type { ImageStore } from './lib/imageStore';
import type { VirusScanner } from './lib/virusScan';
import type { Mailer } from './lib/mailer';
import type { PasswordHasher } from './lib/password';
import type { CaptchaVerifier } from './lib/turnstile';
import type { Logger } from './logger';
import { createClientLogRouter } from './modules/clientlog/clientlog.routes';
import {
  loggedMailer,
  loggedScanner,
  loggedSms,
  requestLog,
  traced,
  type ActionLog,
} from './lib/actionLog';
import { errorHandler, notFound } from './middleware/errors';
import { sameOriginOnly } from './middleware/sameOrigin';
import { createAccountRouter } from './modules/account/account.routes';
import { createAccountService } from './modules/account/account.service';
import type { AdminRepository } from './modules/admin/admin.repository';
import { createAdminRouter } from './modules/admin/admin.routes';
import { createAdminService } from './modules/admin/admin.service';
import { createAuthRouter } from './modules/auth/auth.routes';
import type { BillingRepository } from './modules/billing/billing.repository';
import {
  createBillingRouter,
  createStripeWebhookRouter,
  requireSubscription,
} from './modules/billing/billing.routes';
import { createBillingService } from './modules/billing/billing.service';
import type { BillingGateway } from './modules/billing/stripe.gateway';
import { createAuthService } from './modules/auth/auth.service';
import type { AnalyticsRepository } from './modules/analytics/analytics.repository';
import {
  conversionTracker,
  createAdminAnalyticsRouter,
  createAnalyticsRouter,
} from './modules/analytics/analytics.routes';
import { createAnalyticsService } from './modules/analytics/analytics.service';
import type { GeoLocator } from './modules/analytics/geoip';
import type { EmailTokensRepository } from './modules/auth/emailTokens.repository';
import type { RecoveryCodesRepository } from './modules/auth/recoveryCodes.repository';
import { createTwoFactorService } from './modules/auth/twoFactor.service';
import { createSessionManager } from './modules/auth/session';
import type { SessionsRepository } from './modules/auth/sessions.repository';
import type { ContactRepository } from './modules/contact/contact.repository';
import { createContactRouter } from './modules/contact/contact.routes';
import { createContactService } from './modules/contact/contact.service';
import { createRealtime } from './modules/realtime/realtime';
import { healthRouter } from './modules/health/health.routes';
import { createNotifier } from './modules/notifications/notifier';
import { billingMessages } from './modules/billing/billing.emails';
import type { SmsRepository } from './modules/sms/sms.repository';
import { createSmsService, type SmsProvider } from './modules/sms/sms.service';
import { createFilesRouter, createProjectsRouter } from './modules/tasks/projects.routes';
import type { TasksRepository } from './modules/tasks/tasks.repository';
import { createTasksService } from './modules/tasks/tasks.service';
import { createTrialRouter } from './modules/trial/trial.routes';
import { createTrialService } from './modules/trial/trial.service';
import type { TrialsRepository } from './modules/trial/trial.repository';
import type { UsersRepository } from './modules/users/users.repository';

/** Everything the app depends on. server.ts passes real ones; tests pass fakes. */
export interface AppDeps {
  env: Env;
  logger: Logger;
  mailer: Mailer;
  captcha: CaptchaVerifier;
  hasher: PasswordHasher;
  /** Stripe, or null when billing isn't configured. */
  billingGateway: BillingGateway | null;
  /** Twilio, or null to log texts instead of sending them. */
  smsProvider: SmsProvider | null;
  /** The plain-text activity log (daily files). A no-op when ACTION_LOG=off and in most tests. */
  actionLog: ActionLog;
  /** Where task images are written. */
  imageStore: ImageStore;
  /** ClamAV, or null when scanning is not configured (local development only). */
  virusScanner: VirusScanner | null;
  /** Looks up a visitor's country, state and city from their IP (offline database). */
  geo: GeoLocator;
  repositories: {
    contact: ContactRepository;
    users: UsersRepository;
    sessions: SessionsRepository;
    tokens: EmailTokensRepository;
    billing: BillingRepository;
    sms: SmsRepository;
    recovery: RecoveryCodesRepository;
    admin: AdminRepository;
    tasks: TasksRepository;
    trials: TrialsRepository;
    analytics: AnalyticsRepository;
  };
}

/** Builds the Express app without starting it, so tests can call it directly. */
export function createApp(rawDeps: AppDeps) {
  // Everything the backend does to the outside world is written to the activity log too:
  // emails, text messages, virus scans and Stripe calls.
  const log = rawDeps.actionLog;
  const deps: AppDeps = {
    ...rawDeps,
    mailer: loggedMailer(rawDeps.mailer, log),
    smsProvider: rawDeps.smsProvider && loggedSms(rawDeps.smsProvider, log),
    virusScanner: rawDeps.virusScanner && loggedScanner(rawDeps.virusScanner, log),
    billingGateway:
      rawDeps.billingGateway && traced('stripe.gateway.ts', rawDeps.billingGateway, log),
  };
  const { env, logger, actionLog, repositories: repos } = deps;
  const app = express();

  // Caddy sits in front of the API in production; trust exactly one proxy hop for client IPs.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Shared services
  const sms = createSmsService({
    env,
    logger,
    provider: deps.smsProvider,
    repository: repos.sms,
    onBudgetReached: () => notify.owner(billingMessages.owner.smsBudgetReached(sms.maxPerMonth)),
  });
  const notify = createNotifier({ env, logger, mailer: deps.mailer, sms });
  const billing = createBillingService({
    env,
    logger,
    gateway: deps.billingGateway,
    billing: repos.billing,
    trials: repos.trials,
    users: repos.users,
    notify,
    log: actionLog,
  });
  const trial = createTrialService({
    env,
    logger,
    trials: repos.trials,
    billing: repos.billing,
    admin: repos.admin,
    sessions: repos.sessions,
    notify,
    log: actionLog,
  });
  // server.ts runs this on a timer; tests call it directly.
  app.locals.runTrialMaintenance = trial.runMaintenance;

  app.use(helmet());
  app.use(pinoHttp({ logger }));
  app.use(requestLog(actionLog)); // one line per request in the daily log file
  // Must come before express.json(): Stripe signatures are checked against the raw body.
  app.use(
    '/api/billing/webhook',
    createStripeWebhookRouter(traced('billing.service.ts', billing, actionLog)),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(sameOriginOnly(env.APP_URL));
  // API responses are personal or time-sensitive: never let browsers or proxies cache them.
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const session = createSessionManager({ env, sessions: repos.sessions, users: repos.users });
  app.use(session.load);

  const analytics = createAnalyticsService({
    env,
    logger,
    repository: repos.analytics,
    geo: deps.geo,
    log: actionLog,
  });
  // Sign-ups, contact requests and trials are counted as marketing conversions when they succeed.
  app.use(conversionTracker(analytics, logger));
  // server.ts calls this from the hourly clean-up; tests call it directly.
  app.locals.purgeOldAnalytics = analytics.purgeOld;

  const auth = createAuthService({
    ...deps,
    users: repos.users,
    sessions: repos.sessions,
    tokens: repos.tokens,
  });
  const twoFactor = createTwoFactorService({
    users: repos.users,
    sessions: repos.sessions,
    recovery: repos.recovery,
    encryptor: createEncryptor(env.ENCRYPTION_KEY),
  });
  const realtime = createRealtime(actionLog);
  const tasks = createTasksService({
    env,
    realtime,
    logger,
    tasks: repos.tasks,
    users: repos.users,
    admin: repos.admin,
    images: deps.imageStore,
    scanner: deps.virusScanner,
    notify,
  });
  const adminService = createAdminService({
    env,
    admin: repos.admin,
    users: repos.users,
    sessions: repos.sessions,
    auth,
    billing,
    tasks,
    trial,
    twoFactor,
    notify,
  });
  const account = createAccountService({
    auth,
    hasher: deps.hasher,
    users: repos.users,
    sessions: repos.sessions,
    hasRenewingSubscription: billing.hasRenewingSubscription,
  });

  // server.ts opens the WebSocket (/api/ws) on its HTTP server and closes it on shutdown.
  app.locals.realtime = realtime;
  app.locals.attachRealtime = (server: Server) =>
    realtime.attach({
      server,
      appOrigin: new URL(env.APP_URL).origin,
      authenticate: session.authenticate,
      chatSide: tasks.chatSideFor,
    });

  // The routers get "traced" copies of the services, so every action they run is written to
  // the activity log with its source file. Services calling each other use the plain ones.
  const t = <S extends object>(file: string, service: S) => traced(file, service, actionLog);

  app.use('/api/health', healthRouter);
  app.use('/api/log', createClientLogRouter({ env, log: actionLog }));
  app.use('/api/analytics', createAnalyticsRouter(t('analytics.service.ts', analytics)));
  app.use('/api/admin/analytics', createAdminAnalyticsRouter(t('analytics.service.ts', analytics)));
  app.use(
    '/api/contact',
    createContactRouter(
      t('contact.service.ts', createContactService({ ...deps, repository: repos.contact })),
    ),
  );
  app.use(
    '/api/auth',
    createAuthRouter(t('auth.service.ts', auth), session, t('twoFactor.service.ts', twoFactor)),
  );
  app.use(
    '/api/account',
    createAccountRouter(
      t('account.service.ts', account),
      session,
      t('twoFactor.service.ts', twoFactor),
    ),
  );
  const paidOnly = requireSubscription(billing);
  app.use('/api/projects', createProjectsRouter(t('tasks.service.ts', tasks), paidOnly));
  app.use('/api/files', createFilesRouter(t('tasks.service.ts', tasks), paidOnly));
  app.use(
    '/api/admin',
    createAdminRouter(t('admin.service.ts', adminService), t('tasks.service.ts', tasks)),
  );
  app.use('/api/billing', createBillingRouter(t('billing.service.ts', billing)));
  app.use(
    '/api/trial',
    createTrialRouter(t('trial.service.ts', trial), t('billing.service.ts', billing)),
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
