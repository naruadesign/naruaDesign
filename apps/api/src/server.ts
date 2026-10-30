import type { Server } from 'node:http';
import { createApp } from './app';
import { billingEnabled, clientLogEnabled, geoAutoUpdate, loadEnv } from './config/env';
import { createDb } from './db/client';
import { createImageStore } from './lib/imageStore';
import { createClamdScanner } from './lib/virusScan';
import { createActionLog, createFileSink, noopActionLog, sqlLogger } from './lib/actionLog';
import { createSmtpMailer } from './lib/mailer';
import { argon2Hasher } from './lib/password';
import { createTurnstileVerifier } from './lib/turnstile';
import { createLogger } from './logger';
import { createEmailTokensRepository } from './modules/auth/emailTokens.repository';
import { createSessionsRepository } from './modules/auth/sessions.repository';
import { createAdminRepository } from './modules/admin/admin.repository';
import { createAnalyticsRepository } from './modules/analytics/analytics.repository';
import { createGeoLocator, refreshGeoDatabase } from './modules/analytics/geoip';
import { createRecoveryCodesRepository } from './modules/auth/recoveryCodes.repository';
import { createBillingRepository } from './modules/billing/billing.repository';
import { createStripeGateway } from './modules/billing/stripe.gateway';
import { createContactRepository } from './modules/contact/contact.repository';
import { scheduleCleanup } from './modules/maintenance/cleanup';
import { createSmsRepository } from './modules/sms/sms.repository';
import { createTwilioProvider } from './modules/sms/sms.service';
import { createTasksRepository } from './modules/tasks/tasks.repository';
import { createTrialsRepository } from './modules/trial/trial.repository';
import type { Realtime } from './modules/realtime/realtime';
import { createUsersRepository } from './modules/users/users.repository';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
// The plain-text activity log: one file per UTC day in LOG_DIR; today's and yesterday's are kept.
const logSink = createFileSink({ dir: env.LOG_DIR });
const actionLog =
  env.ACTION_LOG === 'off'
    ? noopActionLog
    : createActionLog({ sink: logSink, mode: env.ACTION_LOG });
actionLog.log('info', 'server.ts', 'API starting', {
  environment: env.NODE_ENV,
  mode: env.ACTION_LOG,
  dir: env.LOG_DIR,
  browserLog: clientLogEnabled(env),
});

// In debug mode every SQL statement (text only, never the values) is logged too.
const { db, pool } = createDb(
  env.DATABASE_URL,
  env.ACTION_LOG === 'debug' ? sqlLogger(actionLog) : undefined,
);

const repositories = {
  contact: createContactRepository(db),
  users: createUsersRepository(db),
  sessions: createSessionsRepository(db),
  tokens: createEmailTokensRepository(db),
  billing: createBillingRepository(db),
  sms: createSmsRepository(db),
  recovery: createRecoveryCodesRepository(db),
  admin: createAdminRepository(db),
  tasks: createTasksRepository(db),
  trials: createTrialsRepository(db),
  analytics: createAnalyticsRepository(db),
};

// Visitor locations come from an offline database on this server (no IP leaves it).
const geo = createGeoLocator(env.GEOIP_DB_PATH, logger);

const app = createApp({
  actionLog,
  env,
  logger,
  mailer: createSmtpMailer(env),
  captcha: createTurnstileVerifier(env.TURNSTILE_SECRET),
  hasher: argon2Hasher,
  billingGateway:
    billingEnabled(env) && env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET
      ? createStripeGateway(env.STRIPE_SECRET_KEY, env.STRIPE_WEBHOOK_SECRET)
      : null,
  smsProvider: createTwilioProvider(env),
  imageStore: createImageStore(env.UPLOAD_DIR),
  virusScanner: env.CLAMAV_HOST
    ? createClamdScanner({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT })
    : null,
  geo,
  repositories,
});

const purgeOldAnalytics = app.locals.purgeOldAnalytics as (
  months: number,
) => Promise<{ views: number; events: number }>;
const stopCleanup = scheduleCleanup({
  logger,
  actionLog,
  ...repositories,
  purgeAnalytics: () => purgeOldAnalytics(env.ANALYTICS_RETENTION_MONTHS),
});

// Load the location database, and (where enabled) download it first and refresh it monthly.
const updateGeo = async () => {
  if (geoAutoUpdate(env)) {
    const updated = await refreshGeoDatabase({ file: env.GEOIP_DB_PATH, logger });
    if (updated || !geo.available) await geo.load();
  } else if (!geo.available) {
    await geo.load();
  }
};
void geo
  .load()
  .then(() => updateGeo())
  .catch((err) => logger.error({ err }, 'Geo update failed'));
const geoTimer = setInterval(
  () => void updateGeo().catch((err) => logger.error({ err }, 'Geo update failed')),
  24 * 60 * 60 * 1000,
);
geoTimer.unref();

// Free-trial emails and deactivation of accounts that used the trial but never subscribed.
const runTrialMaintenance = app.locals.runTrialMaintenance as () => Promise<void>;
const run = () =>
  runTrialMaintenance().catch((err) => logger.error({ err }, 'Trial maintenance failed'));
void run();
const trialTimer = setInterval(run, 60 * 60 * 1000);
trialTimer.unref();

const server = app.listen(env.API_PORT, () => {
  logger.info(`API listening on http://localhost:${env.API_PORT}`);
  if (!billingEnabled(env)) logger.warn('Stripe keys not set: billing is disabled');
  if (!env.CLAMAV_HOST) logger.warn('CLAMAV_HOST not set: uploaded files are NOT virus-scanned');
  if (env.STRIPE_SECRET_KEY && !env.STRIPE_SECRET_KEY.includes('_test_')) {
    logger.warn('Stripe is in LIVE mode: real payments will be taken');
  }
});

// Live chat updates and typing indicators (WebSocket on /api/ws, same port as the API).
const realtime = app.locals.realtime as Realtime;
(app.locals.attachRealtime as (server: Server) => void)(server);

// A crash that nothing caught: write it to the activity log (with its stack), then exit as Node would.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (error) => {
    actionLog.log('error', 'process', event, {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    logger.fatal({ err: error }, event);
    logSink.close();
    process.exit(1);
  });
}

// Finish in-flight requests and close DB connections on deploy/restart.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info(`${signal} received, shutting down`);
    stopCleanup();
    realtime.close();
    actionLog.log('info', 'server.ts', `${signal} received, shutting down`);
    logSink.close();
    server.close(() => void pool.end().then(() => process.exit(0)));
  });
}
