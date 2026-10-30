import { z } from 'zod';

const DEV_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

/** Cloudflare's official test secret: every token passes. Only allowed outside production. */
export const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';
const DEV_APP_SECRET = 'dev-only-secret-change-me-in-production-0000';

/**
 * Every environment variable the API reads is declared and validated here.
 * The process refuses to start if something is missing or malformed.
 */
const e164 = z.string().regex(/^\+[1-9]\d{6,14}$/, 'Use international format, e.g. +19492829597');

/** A Stripe Payment Link, e.g. https://buy.stripe.com/test_8wM… (the code after the slash is required). */
const paymentLink = z
  .url()
  .regex(
    /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9_]{8,}(\?.*)?$/,
    'Copy the full Payment Link from the Stripe Dashboard (https://buy.stripe.com/test_…)',
  )
  .optional();

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().positive().default(4000),
    APP_URL: z.url().default('http://localhost:5173'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    /** Used to sign/hash internal values (e.g. visitor IPs). At least 32 random characters. */
    APP_SECRET: z.string().min(32).default(DEV_APP_SECRET),

    /**
     * 32-byte key (base64) for encrypting secrets stored in the database, e.g. admins'
     * authenticator secrets. Generate with: openssl rand -base64 32. Never change it casually:
     * data encrypted with the old key can no longer be read.
     */
    ENCRYPTION_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'Must be 32 bytes, base64-encoded')
      .default(DEV_ENCRYPTION_KEY),

    /** Where uploaded task images are stored on disk (a Docker volume in production). */
    /** off = no activity log; actions = every request and action; debug = also render/poll detail. */
    ACTION_LOG: z.enum(['off', 'actions', 'debug']).default('actions'),
    /** Where the daily log files go (narua-YYYY-MM-DD.log; today and yesterday are kept). The default is `logs/` in the project root (the API runs from apps/api). */
    LOG_DIR: z.string().default('../../logs'),
    /** Browser activity in the log: on for local and staging, off in production unless set. */
    CLIENT_LOG: z.enum(['on', 'off']).optional(),
    UPLOAD_DIR: z.string().default('./data/uploads'),
    /** Offline visitor-location database (DB-IP "City Lite"). Missing file = countries show as unknown. */
    GEOIP_DB_PATH: z.string().default('./data/geoip/dbip-city-lite.mmdb'),
    /** Download and refresh the database monthly. Default: on in production, off elsewhere. */
    GEOIP_AUTO_UPDATE: z.stringbool().optional(),
    /** How long raw page views are kept; older ones are rolled up into daily summaries. */
    ANALYTICS_RETENTION_MONTHS: z.coerce.number().int().min(1).max(120).default(14),
    /** Maximum number of admin accounts (not counting the owner). */
    MAX_ADMINS: z.coerce.number().int().min(0).default(10),

    DATABASE_URL: z.string().default('postgres://narua:narua_dev_password@127.0.0.1:5432/narua'),

    SMTP_HOST: z.string().default('127.0.0.1'),
    SMTP_PORT: z.coerce.number().int().positive().default(1025),
    /** true for port 465 (implicit TLS, e.g. Resend); false for Mailpit locally. */
    SMTP_SECURE: z.stringbool().default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().default('Narua Design <no-reply@naruadesign.com>'),
    CONTACT_INBOX: z.email().default('info@naruadesign.com'),

    TURNSTILE_SECRET: z.string().default(TURNSTILE_TEST_SECRET),

    /** Who gets owner alerts (new subscriber, failed payment, …). */
    OWNER_EMAIL: z.email().default('info@naruadesign.com'),
    /** Owner's mobile in international format, e.g. +19492829597. Optional. */
    OWNER_PHONE: e164.optional(),

    // --- Stripe (billing is disabled when these are missing, e.g. in local dev) ---
    /** Restricted key ("rk_…") or secret key ("sk_…"). Test keys contain "_test_". */
    STRIPE_SECRET_KEY: z
      .string()
      .regex(/^(sk|rk)_/)
      .optional(),
    STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
    STRIPE_LINK_PRO_MONTHLY: paymentLink,
    STRIPE_LINK_PRO_YEARLY: paymentLink,
    STRIPE_LINK_ENTERPRISE_MONTHLY: paymentLink,
    STRIPE_LINK_ENTERPRISE_YEARLY: paymentLink,

    // --- Virus scanning of uploaded files (ClamAV; free). Off when CLAMAV_HOST is not set. ---
    /** Host of the clamd daemon, e.g. "clamav" in Docker. Required in production. */
    CLAMAV_HOST: z.string().min(1).optional(),
    CLAMAV_PORT: z.coerce.number().int().positive().default(3310),

    // --- Twilio SMS (texts are logged instead of sent when these are missing) ---
    TWILIO_ACCOUNT_SID: z.string().startsWith('AC').optional(),
    TWILIO_AUTH_TOKEN: z.string().min(16).optional(),
    TWILIO_FROM_NUMBER: e164.optional(),
    /** Hard monthly cap on SMS spend. Texts beyond it are skipped (email still goes out). */
    SMS_MONTHLY_BUDGET_USD: z.coerce.number().nonnegative().default(10),
    /** Conservative cost per text used to enforce the cap (real prices vary by country). */
    SMS_COST_PER_MESSAGE_USD: z.coerce.number().positive().default(0.1),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    // Fail fast if production is accidentally started with development settings.
    if (env.APP_SECRET === DEV_APP_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_SECRET'],
        message: 'Set a real secret in production',
      });
    }
    if (env.ENCRYPTION_KEY === DEV_ENCRYPTION_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['ENCRYPTION_KEY'],
        message: 'Set a real key in production',
      });
    }
    if (env.TURNSTILE_SECRET === TURNSTILE_TEST_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['TURNSTILE_SECRET'],
        message: 'Test secret not allowed in production',
      });
    }
    for (const key of [
      'STRIPE_SECRET_KEY',
      'STRIPE_WEBHOOK_SECRET',
      'CLAMAV_HOST',
      'STRIPE_LINK_PRO_MONTHLY',
      'STRIPE_LINK_PRO_YEARLY',
      'STRIPE_LINK_ENTERPRISE_MONTHLY',
      'STRIPE_LINK_ENTERPRISE_YEARLY',
    ] as const) {
      if (!env[key])
        ctx.addIssue({ code: 'custom', path: [key], message: 'Required in production' });
    }
    if (!env.SMTP_USER || !env.SMTP_PASS) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_USER'],
        message: 'SMTP credentials are required in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Whether the visitor-location database is downloaded and refreshed automatically. */
export function geoAutoUpdate(env: Env): boolean {
  return env.GEOIP_AUTO_UPDATE ?? env.NODE_ENV === 'production';
}

/** Whether the browser may send its activity (clicks, page changes, errors) to the log. */
export function clientLogEnabled(env: Env): boolean {
  return (env.CLIENT_LOG ?? (env.NODE_ENV === 'production' ? 'off' : 'on')) === 'on';
}

/** Billing is on only when the Stripe key and webhook secret are configured. */
export function billingEnabled(env: Env): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Treat "KEY=" (blank) the same as not set, so optional settings can be left empty in .env.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    console.error('Invalid environment configuration:\n' + z.prettifyError(result.error));
    process.exit(1);
  }
  return result.data;
}
