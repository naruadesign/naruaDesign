import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Database tables. After changing this file run `npm run db:generate -w @narua/api`
 * to create a migration, then `npm run db:migrate -w @narua/api` to apply it.
 */

export const contactMessages = pgTable(
  'contact_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 100 }).notNull(),
    phoneCountry: varchar('phone_country', { length: 2 }).notNull().default(''),
    phoneE164: varchar('phone_e164', { length: 20 }).notNull().default(''),
    email: varchar('email', { length: 254 }).notNull(),
    subject: varchar('subject', { length: 150 }).notNull().default(''),
    message: text('message').notNull(),
    /** The visitor's country (ISO code), time zone and preferred call time (UTC). Null on old messages. */
    country: varchar('country', { length: 2 }),
    timeZone: varchar('time_zone', { length: 64 }),
    preferredAt: timestamp('preferred_at', { withTimezone: true }),
    /** HMAC of the sender's IP: lets us spot abuse without storing the raw IP. */
    ipHash: varchar('ip_hash', { length: 64 }),
    /** False if the notification email failed; the message is still safe here. */
    emailSent: boolean('email_sent').notNull().default(false),
    /** Admin inbox state. */
    readAt: timestamp('read_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('contact_messages_created_at_idx').on(table.createdAt)],
);

/** owner: the business owner (manages admins). admin: staff. client: customers. */
export const userRole = pgEnum('user_role', ['client', 'admin', 'owner']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Always stored lowercased (the shared emailSchema normalises it). */
  email: varchar('email', { length: 254 }).notNull().unique(),
  /** ISO country picked in the dropdown, e.g. "IN". */
  phoneCountry: varchar('phone_country', { length: 2 }).notNull(),
  /** Full international number, e.g. "+919876543210". One account per number. */
  phoneE164: varchar('phone_e164', { length: 20 }).notNull().unique(),
  /** argon2id hash. The plain password is never stored or logged. */
  passwordHash: text('password_hash').notNull(),
  role: userRole('role').notNull().default('client'),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  termsVersion: varchar('terms_version', { length: 20 }).notNull(),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }).notNull().defaultNow(),
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
  /** Why the account is disabled: 'trial_expired' (automatic) or null (an admin did it). */
  disabledReason: varchar('disabled_reason', { length: 40 }),
  /** Stripe customer ("cus_…"), set after the first checkout. Used to open the billing portal. */
  stripeCustomerId: varchar('stripe_customer_id', { length: 64 }).unique(),
  /** Authenticator-app (TOTP) secret, AES-256-GCM encrypted. Required for admins. */
  totpSecretEncrypted: text('totp_secret_encrypted'),
  /** Set once the user has confirmed a code; 2FA is enforced from then on. */
  totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
  /** Last accepted 30-second time step, so the same code can't be used twice. */
  totpLastStep: integer('totp_last_step'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** SHA-256 of the cookie value. A database leak alone cannot be used to log in. */
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    remember: boolean('remember').notNull().default(false),
    /** True once the second factor was checked in this session (only matters if 2FA is on). */
    twoFactorVerified: boolean('two_factor_verified').notNull().default(false),
    userAgent: varchar('user_agent', { length: 300 }),
    ipHash: varchar('ip_hash', { length: 64 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)],
);

export const emailTokenPurpose = pgEnum('email_token_purpose', [
  'verify_email',
  'reset_password',
  'change_email',
]);

/** Single-use links sent by email (activation, password reset, email change). */
export const emailTokens = pgTable(
  'email_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** SHA-256 of the token in the link. */
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    purpose: emailTokenPurpose('purpose').notNull(),
    /** Only for change_email: the address being confirmed. */
    newEmail: varchar('new_email', { length: 254 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('email_tokens_user_id_idx').on(table.userId)],
);

export const paidPlan = pgEnum('paid_plan', ['pro', 'enterprise']);
export const billingInterval = pgEnum('billing_interval', ['month', 'year']);

/**
 * Local copy of each Stripe subscription, kept in sync by webhooks.
 * Stripe is the source of truth; this table answers "does this user have access?" quickly.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    stripeSubscriptionId: varchar('stripe_subscription_id', { length: 64 }).notNull().unique(),
    stripeCustomerId: varchar('stripe_customer_id', { length: 64 }).notNull(),
    plan: paidPlan('plan').notNull(),
    interval: billingInterval('interval').notNull(),
    /** What the plan costs per billing period, in the smallest currency unit (cents). */
    amountCents: integer('amount_cents'),
    /** ISO currency code, lowercase, e.g. "usd". */
    currency: varchar('currency', { length: 3 }),
    /** Stripe status: active, trialing, past_due, canceled, unpaid, incomplete, … */
    status: varchar('status', { length: 32 }).notNull(),
    /** True after the customer cancels: access continues until currentPeriodEnd. */
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
    /** When the free trial ends (null if there was no trial). */
    trialEnd: timestamp('trial_end', { withTimezone: true }),
    /**
     * First successful payment. Until set, a failed charge (e.g. at the end of the trial)
     * removes access immediately instead of keeping it during Stripe's retries.
     */
    firstPaidAt: timestamp('first_paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index('subscriptions_user_id_idx').on(table.userId)],
);

/**
 * The in-app 7-day free trial (no card, no Stripe). One row per account: a user gets one trial.
 * An account that used its trial and never subscribes is deactivated at `deactivateAt`.
 */
export const freeTrials = pgTable('free_trials', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  /** When access stops. Moved to "now" if the user cancels early. */
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  /** After this moment an account that never subscribed is deactivated (not deleted). */
  deactivateAt: timestamp('deactivate_at', { withTimezone: true }).notNull(),
  /** "Your trial has ended" email sent. */
  endNotifiedAt: timestamp('end_notified_at', { withTimezone: true }),
  /** "Your account will be deactivated soon" email sent. */
  warnedAt: timestamp('warned_at', { withTimezone: true }),
});

/** Stripe event IDs already handled. Stripe can deliver an event more than once. */
export const stripeEvents = pgTable('stripe_events', {
  id: varchar('id', { length: 255 }).primaryKey(),
  type: varchar('type', { length: 100 }).notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Every text message we send or skip, so the monthly SMS budget can be enforced. */
export const smsMessages = pgTable(
  'sms_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    to: varchar('to', { length: 20 }).notNull(),
    purpose: varchar('purpose', { length: 50 }).notNull(),
    /** sent | failed | skipped_budget | skipped_unconfigured */
    status: varchar('status', { length: 30 }).notNull(),
    providerId: varchar('provider_id', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('sms_messages_created_at_idx').on(table.createdAt)],
);

/** One-time backup codes for when the authenticator app is unavailable. Stored hashed. */
export const recoveryCodes = pgTable(
  'recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: varchar('code_hash', { length: 64 }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('recovery_codes_user_id_idx').on(table.userId)],
);

export const taskStatus = pgEnum('task_status', [
  'requested',
  'in_progress',
  'in_review',
  'on_hold',
  'done',
]);

/** A piece of work for a client, entered and updated by an admin. */
export const taskType = pgEnum('task_type', [
  'digital_design',
  'experience_design',
  'component_development',
  'web_development',
  'others',
]);
export const taskPriority = pgEnum('task_priority', [
  'blocker',
  'critical',
  'high',
  'medium',
  'low',
]);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** The client this task belongs to. */
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').notNull().default(''),
    /** Rich text from the editor. Always sanitized on the server before saving. */
    contentHtml: text('content_html').notNull().default(''),
    status: taskStatus('status').notNull().default('requested'),
    /** What kind of work this is. Chosen by the client; existing/admin-created tasks use 'others'. */
    taskType: taskType('task_type').notNull().default('others'),
    /** How urgent it is. Chosen by the client; existing/admin-created tasks use 'medium'. */
    priority: taskPriority('priority').notNull().default('medium'),
    progress: integer('progress').notNull().default(0),
    dueDate: date('due_date'),
    /** When the client / the team was last emailed about a new chat message (throttles emails). */
    /** When the team last opened the chat: client messages after this are "new" for them. */
    chatTeamSeenAt: timestamp('chat_team_seen_at', { withTimezone: true }),
    chatNotifiedClientAt: timestamp('chat_notified_client_at', { withTimezone: true }),
    chatNotifiedTeamAt: timestamp('chat_notified_team_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('tasks_user_id_idx').on(table.userId),
    index('tasks_status_idx').on(table.status),
  ],
);

/** Images attached to a task. Files live on disk (UPLOAD_DIR); this is the index. */
export const taskImages = pgTable(
  'task_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    /** The admin update this image belongs to; null = attached by the client to their task. */
    updateId: uuid('update_id').references(() => taskUpdates.id, { onDelete: 'cascade' }),
    originalName: varchar('original_name', { length: 255 }).notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('task_images_task_id_idx').on(table.taskId)],
);

/** The chat on a task between the client and the Narua team. Plain text only. */
export const taskMessages = pgTable(
  'task_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('task_messages_task_id_created_at_idx').on(table.taskId, table.createdAt)],
);

/**
 * Non-image attachments (PDF, Office, text, ZIP). The file lives on disk at
 * UPLOAD_DIR/tasks/<taskId>/files/<id> (no extension); this is the index.
 */
export const taskFiles = pgTable(
  'task_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    /** The admin update this file belongs to; null = attached by the client to their task. */
    updateId: uuid('update_id').references(() => taskUpdates.id, { onDelete: 'cascade' }),
    /** Cleaned name shown to people, e.g. "brief.pdf". */
    originalName: varchar('original_name', { length: 255 }).notNull(),
    /** Lowercase extension that was checked against the file's contents, e.g. "pdf". */
    extension: varchar('extension', { length: 8 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('task_files_task_id_idx').on(table.taskId)],
);

export interface TaskLink {
  label: string;
  url: string;
}

/** Timeline entries on a task. Internal ones are visible to admins only. */
export const taskUpdates = pgTable(
  'task_updates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    links: jsonb('links').$type<TaskLink[]>().notNull().default([]),
    internal: boolean('internal').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('task_updates_task_id_idx').on(table.taskId)],
);

/** Who did what in the admin panel. Kept even if the admin account is removed. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: varchar('actor_email', { length: 254 }).notNull(),
    action: varchar('action', { length: 100 }).notNull(),
    targetType: varchar('target_type', { length: 50 }),
    targetId: varchar('target_id', { length: 64 }),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('audit_log_created_at_idx').on(table.createdAt)],
);

/**
 * Site analytics: one row per view of a public page. No cookie and no IP address are stored. The
 * visitor is a daily-rotating HMAC of IP + browser, so the same person cannot be followed across
 * days. Rows older than the retention period are rolled up into `analytics_daily` and deleted.
 */
export const pageViews = pgTable(
  'page_views',
  {
    /** Made by the browser, so the "leave" message can update the same row. */
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** One of the public pages, e.g. "/pricing". */
    path: varchar('path', { length: 100 }).notNull(),
    /** Where they came from. Host only, never the full URL. Null = direct or our own site. */
    referrerHost: varchar('referrer_host', { length: 120 }),
    /** Channel name, e.g. "Google", "LinkedIn", the utm_source, or "Direct". */
    source: varchar('source', { length: 100 }).notNull().default('Direct'),
    /** search / social / referral / direct, or the utm_medium. */
    medium: varchar('medium', { length: 100 }).notNull().default('direct'),
    campaign: varchar('campaign', { length: 100 }),
    /** From the visitor's IP via the offline DB-IP database. The IP itself is not kept. */
    country: varchar('country', { length: 2 }),
    region: varchar('region', { length: 100 }),
    city: varchar('city', { length: 100 }),
    /** desktop / mobile / tablet / bot / unknown, from the browser's user agent. */
    device: varchar('device', { length: 10 }).notNull().default('unknown'),
    browser: varchar('browser', { length: 40 }),
    os: varchar('os', { length: 40 }),
    /** Primary language ("en"), time zone and window-width bucket from the browser. */
    language: varchar('language', { length: 10 }),
    timeZone: varchar('time_zone', { length: 64 }),
    colorScheme: varchar('color_scheme', { length: 5 }),
    /** Daily-rotating hash of IP + user agent (32 hex characters). */
    visitorHash: varchar('visitor_hash', { length: 32 }).notNull(),
    /** A visit: views by the same visitor less than 30 minutes apart. */
    sessionId: uuid('session_id').notNull(),
    /** First page of its visit. */
    isEntry: boolean('is_entry').notNull().default(false),
    /** Crawlers and scripts that run JavaScript. Kept apart from human traffic. */
    isBot: boolean('is_bot').notNull().default(false),
    /** Seconds the page was visible, reported when the visitor leaves (null if never reported). */
    durationSeconds: integer('duration_seconds'),
  },
  (table) => [
    index('page_views_created_at_idx').on(table.createdAt),
    index('page_views_visitor_idx').on(table.visitorHash, table.createdAt),
    index('page_views_session_idx').on(table.sessionId),
  ],
);

/** Marketing actions: button clicks (from the browser) and sign-ups, contact form, trials (server). */
export const analyticsEvents = pgTable(
  'analytics_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    name: varchar('name', { length: 40 }).notNull(),
    /** Which button, for button clicks. */
    label: varchar('label', { length: 40 }),
    visitorHash: varchar('visitor_hash', { length: 32 }).notNull(),
    /** First-touch attribution, copied from the visitor's first page view that day. Null if unknown. */
    sessionId: uuid('session_id'),
    source: varchar('source', { length: 100 }),
    medium: varchar('medium', { length: 100 }),
    campaign: varchar('campaign', { length: 100 }),
    country: varchar('country', { length: 2 }),
    region: varchar('region', { length: 100 }),
  },
  (table) => [index('analytics_events_created_at_idx').on(table.createdAt)],
);

/**
 * What is left of old page views after the raw rows are deleted: one row per day, kind of
 * breakdown ("total", "country", "source"…) and value. Kept forever; contains no personal data.
 */
export const analyticsDaily = pgTable(
  'analytics_daily',
  {
    day: date('day').notNull(),
    dimension: varchar('dimension', { length: 20 }).notNull(),
    value: varchar('value', { length: 150 }).notNull(),
    views: integer('views').notNull(),
    visitors: integer('visitors').notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.dimension, table.value] })],
);

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type EmailTokenRow = typeof emailTokens.$inferSelect;
export type EmailTokenPurpose = EmailTokenRow['purpose'];
export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type FreeTrialRow = typeof freeTrials.$inferSelect;
export type TaskRow = typeof tasks.$inferSelect;
export type TaskImageRow = typeof taskImages.$inferSelect;
export type TaskFileRow = typeof taskFiles.$inferSelect;
export type TaskMessageRow = typeof taskMessages.$inferSelect;
export type TaskUpdateRow = typeof taskUpdates.$inferSelect;
export type AuditLogRow = typeof auditLog.$inferSelect;
export type ContactMessageRow = typeof contactMessages.$inferSelect;
export type PageViewRow = typeof pageViews.$inferSelect;
export type AnalyticsEventRow = typeof analyticsEvents.$inferSelect;
