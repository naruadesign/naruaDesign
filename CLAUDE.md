# Narua Design — Operating Manual

Read this file before making changes.

## Start here (every session)

1. **`docs/PROJECT_STATUS.md`**: what's done, the owner's decisions (don't re-ask), open questions, next steps. Use the **`resume`** skill.
2. **`docs/ARCHITECTURE.md`**: end-to-end architecture: every folder and file, what calls what, every endpoint and table, step-by-step flows with examples.
3. Never commit or push until the owner explicitly asks. Never request secrets in chat.
4. Before reporting work as done, run the **`verify-all`** skill. Update `docs/PROJECT_STATUS.md` when a phase or decision changes.

## Stack

- **apps/web** — React 19 + React Router (framework mode, `ssr: false`) + Vite + TypeScript + CSS Modules
- **apps/api** — Node 22 + Express 5 + TypeScript (bundled with esbuild)
- **packages/shared** — zod schemas and helpers used by BOTH web and api
- **Database** — PostgreSQL (Docker), accessed with Drizzle ORM. Schema: `apps/api/src/db/schema.ts`, migrations: `apps/api/drizzle/`
- **Hosting** — **one** Hetzner server running **production only**, Docker Compose, Caddy (HTTPS) on `naruadesign.com`; `/api/*` goes to the API, everything else is static files. Until launch production runs behind a password with Stripe in test mode (`PRODUCTION_GATE`); **staging is the Mac** (`npm run prod:local`, `docs/LOCAL_STAGING.md`); **deployment is manual** (no GitHub deploy, no registry): `npm run release:build` on the Mac, `npm run release:upload`, then `./install.sh --gate|--no-gate` on the server; step-by-step in `docs/Production_Release.md`. Staging adds a password gate (`deploy/docker-compose.staging.yml`, `deploy/staging-gate.caddy`); step-by-step in `docs/STAGING.md`; how the server and the deployment work end to end (files, images, endpoints, CI): `docs/SERVER_AND_DEPLOYMENT.md`

Node 22 is required: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`

## Commands (run from the repo root)

```bash
npm install
npm run services:up   # Postgres + Mailpit (email inbox UI at http://localhost:8025)
npm run dev           # web at http://localhost:5173, api at http://localhost:4000
npm run check         # lint + typecheck + tests + build — must pass before every commit
npm run db:generate -w @narua/api   # after editing db/schema.ts: create a migration
npm run db:migrate -w @narua/api    # apply migrations to the database
npm run test:db -w @narua/api       # API tests against a real Postgres ("narua_test"; needs services:up)
npm run test:e2e      # browser tests: accounts, pricing, admin (needs services:up + db:migrate)
npm run admin:promote -w @narua/api -- you@example.com owner   # make an activated account the owner
npm run analytics:seed -w @narua/api -- --clear 60   # fill the DEV database with 60 days of sample visits (admin → Analytics); refuses anything but a local database
npm run geoip:update -w @narua/api   # download the visitor-location database (DB-IP City Lite, ~100 MB) for local use
npm run prod:local    # exact production Docker stack on http://localhost:8080 (first: cp deploy/local.env.example deploy/local.env)
npm run prod:local:down
npm run release:build   # manual release: checks + production images + release/<version>/ (docs/Production_Release.md)
npm run release:upload  # copy the newest release/ folder to the server over SSH
npm run format        # Prettier
```

## Where things live

| What to change                                             | File                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Hero, features, how-it-works, contact intro copy           | `apps/web/app/content/home.ts`                                                             |
| About and Contact page copy                                | `apps/web/app/content/about.ts`                                                            |
| Pricing tiers (monthly price; yearly = 12 × monthly − 10%) | `apps/web/app/content/pricing.ts`                                                          |
| Yearly discount                                            | `packages/shared/src/pricing.ts`                                                           |
| Nav and footer links                                       | `apps/web/app/content/navigation.ts`                                                       |
| Site name, email, logo                                     | `apps/web/app/content/site.ts`                                                             |
| Which pages are counted by analytics                       | `packages/shared/src/schemas/analytics.ts` (`ANALYTICS_PATHS`)                             |
| Terms / Privacy text                                       | `apps/web/app/content/legal/*.md` (fill the `[PLACEHOLDERS]`)                              |
| Colors, fonts, spacing (light + dark)                      | `apps/web/app/styles/tokens.css`                                                           |
| Global reset / element defaults                            | `apps/web/app/styles/base.css`                                                             |
| A component's look                                         | its own `ComponentName.module.css`                                                         |
| URLs / pages                                               | `apps/web/app/routes.ts` (+ `prerender` list in `react-router.config.ts` for public pages) |
| Release scripts (build, install, rollback)                 | `deploy/release/*.sh`, `deploy/release.env.example`                                        |
| API env vars                                               | `apps/api/src/config/env.ts` + `.env.example`                                              |

## Conventions

- **Styles:** each component owns a `.module.css` next to it. Only tokens, reset and tiny utilities are global. No styled-components, no Tailwind.
- **Components:** `components/ui` = generic building blocks, `components/layout` = header/footer/shells, `components/sections` = page sections. One folder per component.
- **Copy** lives in `app/content`, not inside components.
- **Validation:** define zod schemas once in `packages/shared`; the web uses them for instant feedback, the API enforces them.
- **API structure:** `src/modules/<feature>/` with `*.routes.ts` → `*.service.ts` → `*.repository.ts`. Throw `HttpError` for expected failures; parse input with `validate(schema, body)`.
- **Dependencies are injected** through `AppDeps` in `apps/api/src/app.ts` (`server.ts` wires real ones). Tests use in-memory fakes from `apps/api/test/fakes.ts` — no DB, SMTP or network needed.
- **Email:** Mailpit locally (see every email at http://localhost:8025), Resend SMTP in production. Escape user input with `escapeHtml` in HTML emails.
- **The browser only talks to `/api` on the same origin** (`apps/web/app/lib/api.ts`). Session cookies are httpOnly; never store tokens in localStorage.
- **Secrets** only in `.env` (git-ignored). Never commit them.

## Accounts & security (how auth works)

- **Sessions:** random 256-bit token in an httpOnly, SameSite=Lax cookie (`__Host-narua_session` in production). Only its SHA-256 is stored (`sessions` table). "Remember me" = 400-day sliding cookie; otherwise a browser-session cookie with a 7-day idle limit on the server.
- **Passwords:** argon2id (`apps/api/src/lib/password.ts`), min 8 chars with one capital letter and one number (`PASSWORD_RULES` in `packages/shared`; the forms tick them live). No breach-list check: owner decision, users may reuse any password that meets the rules.
- **Email links** (activate 24h, reset 1h, change email 24h): stored hashed in `email_tokens`, consumed atomically, single-use. The web app removes `?token=` from the URL after reading it.
- **No account enumeration:** register / forgot-password / resend respond identically whether or not the email exists; login uses one message for unknown email and wrong password (with equal timing). Phone uniqueness is the deliberate exception.
- **CSRF:** `sameOriginOnly` middleware rejects foreign `Origin` and non-JSON bodies on unsafe methods.
- **Rate limits:** per IP and per email on login (5 failures / 15 min), register, reset, resend, contact.
- **Route guards (web):** `RequireAuth` / `GuestOnly` layouts in `routes.ts`. They are UX only — the API enforces everything.
- **Cleanup job** (`modules/maintenance/cleanup.ts`, hourly): expired sessions, used/expired links, unactivated accounts older than 7 days.
- **Account emails** are all in `apps/api/src/modules/auth/auth.emails.ts`.

## Billing (Stripe Payment Links)

- **Flow:** the dashboard shows five plan cards (Free, Pro monthly/yearly, Enterprise monthly/yearly); a paid card calls `POST /api/billing/checkout`, the API returns the Payment Link with `client_reference_id=<userId>` and `prefilled_email`, and the browser goes to buy.stripe.com. After paying, Stripe redirects to `/billing/success`, which waits for the webhook and then sends the customer to `/dashboard`. The pricing page buttons go via `/subscribe?plan=&interval=` (sign-in required).
- **Access is granted only by webhooks** (`POST /api/billing/webhook`, signature-verified on the raw body, each event handled once via `stripe_events`). Handlers re-read the subscription from the Stripe API, so out-of-order events are harmless.
- **Plans are matched by Price lookup key:** `pro_monthly`, `pro_yearly`, `enterprise_monthly`, `enterprise_yearly` (`packages/shared/src/billing.ts`). A price without one triggers an owner alert.
- **Access rule** (`hasPaidAccess` in `packages/shared/src/billing.ts`): period not ended AND (`active` or `trialing`, or `past_due` **only if the customer has paid before** — `subscriptions.first_paid_at`). Cancelling keeps access to period end; a failed renewal keeps access while Stripe retries; a failed first charge after the trial removes access at once.
- **Free trial:** see "Free trial & deactivation" below (in-app, no Stripe, no card). The Stripe-side trial and `STRIPE_LINK_*_TRIAL` were removed.
- **Clients create tasks:** see "Client tasks: fields and attachments" below.
- **No plan or trial = plans only:** the dashboard shows just the plans; `/api/projects` and `/api/files` return 403 `SUBSCRIPTION_REQUIRED` (`requireSubscription`; admins exempt).
- **Cancel in the app:** Account settings has a Subscription card (plan, amount, end date). "Cancel subscription" calls `POST /api/billing/cancel`, which sets `cancel_at_period_end` on Stripe (access continues to the period end, or the trial end with nothing charged), re-syncs, and sends the same cancellation emails as the webhook (only once). `subscriptions.amount_cents/currency` come from the Stripe Price.
- **One live subscription per person:** when `checkout.session.completed` creates a new subscription, every older live one (same Stripe customer or same email) is cancelled immediately (`replaceOlderSubscriptions`); if that fails, the owner is emailed. Checkout for a user the app already knows to be subscribed is refused with 409.
- **Notifications** (`modules/billing/billing.emails.ts`): activation, cancellation scheduled, ended, payment failed (email + SMS to user and owner).
- **SMS** (`modules/sms`): Twilio via REST; capped at `SMS_MONTHLY_BUDGET_USD / SMS_COST_PER_MESSAGE_USD` texts per month; without Twilio keys texts are logged, not sent.
- **Restricted Stripe key permissions:** Subscriptions → Write (cancelling updates the subscription), Customers → Read (finds duplicates by email), Customer portal → Write.
- **Webhook events to enable:** `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.trial_will_end`, `invoice.paid`, `invoice.payment_failed`.
- **Local webhooks:** `stripe listen --forward-to localhost:4000/api/billing/webhook` (prints the `whsec_…` for `.env`).
- Accounts with a renewing subscription cannot be deleted until it is cancelled.

## Contact form (Get in touch)

- Fields: Name, Email, Phone (+ country code), **Preferred date and time** (`datetime-local` picker, required, future, within a year), **Country** (list of country names, required, guessed from the browser), Message. **No subject** (old messages keep theirs; the DB column stays). The browser sends the picker's local time as a UTC moment (`preferredAt`) plus its IANA `timeZone` (shown under the picker), so "3 PM" is never ambiguous; the API checks both again (`contactSchema`, `isTimeZone`).
- The email to `CONTACT_INBOX` is "New call request from <name>" with phone, country name, preferred time in the visitor's zone and in UTC (`contact.email.ts`); the admin inbox shows it as "Call request: <time>". Skill: `contact-form`.

## Activity log (debugging)

- **What:** a plain-text file with every request and every action, for all users: `LOG_DIR/narua-YYYY-MM-DD.log` (`logs/` in the project root locally, `/data/logs` volume in Docker). **One new file per UTC day; only today's and yesterday's are kept**, older files are deleted automatically (`lib/actionLog.ts`, also at start-up). Max 50 MB per day, files are mode 0600 and never served. Follow it with `npm run logs`.
- **Backend coverage:** requests (`[http]`); every action a route runs (`[<service>.ts]`); **plus** what the backend does on its own or to the outside world: emails sent/failed (`[mailer]`, recipient + subject only), text messages (`[sms]`), every virus scan result (`[virusScan]`), every Stripe webhook handled or repeated (`[stripe]`) and Stripe API calls (`[stripe.gateway.ts]`), background jobs (`[cleanup.ts]` hourly clean-up, `[trial.service.ts]` trial-ended / warning / deactivation per user), start-up and shutdown (`[server.ts]`), crashes nobody caught (`[process]` with stack), and in `debug` mode every SQL statement (`[db]`, text only, never the values). Calls that services make to each other are not logged separately (only the route-level action is).
- **Lines:** `2026-10-16T19:15:48Z INFO  [auth.service.ts] register  args={email,…} ms=363`. Three sources: `[http]` (every request: status, ms, user id + email, IP), `[<service>.ts]` (every service call made by a route, wrapped by `traced()` in `app.ts`: method, safe arguments, time, FAILED + status/error/stack) and `[browser]` (page changes, clicks, form submits, API calls, errors, with `src=` the page/source file; sent to `POST /api/log`).
- **Never logged:** passwords, tokens, cookies, codes, signatures (redacted by key name); free text (chat, rich text, summaries) as length only; field values typed in the browser. **Emails and IPs are logged in full** (owner decision) in all environments; the Privacy Policy says so (2-day retention).
- **Settings:** `ACTION_LOG=off|actions|debug` (default `actions`; `debug` adds health/polling calls, full argument keys and React render logging via `useRenderLog('File.tsx', props)`), `LOG_DIR`, `CLIENT_LOG=on|off` (browser events: **on locally and on staging, off in production**; set `CLIENT_LOG=on` in the staging env file).
- Skill: `activity-log`.

## Admin task page (`/admin/tasks/:id`)

- **Admins cannot create tasks and cannot edit what a client wrote.** No "New task" for admins; the API has no create/edit route for task text (`POST/PUT /api/admin/tasks` and the admin image routes were removed). Tasks come from clients only; the admin works on them.
- **Four tabs**, opening on the first: **Client Task** (read-only, shown as titled readable content with no input elements: Project name, Task type, Priority, Summary, Details, the client's attachments and images, all viewable and downloadable; `TaskRequirement variant="readable"`), **Provide Update**, **History** (every update sent to the client as titled content: Update, Attachments, Links; internal notes are not shown) and **Chat with the client**. Header keeps Back to client and Delete task.
- **Provide Update** (`UpdatesPanel` + `TaskStatusFields`): **one form with one button**: first **Status, Progress and Due date** (no separate Save status button; saved with either button when changed, Done emails the client), then the update (text, links, **attachments**). The **Internal note** checkbox is **ticked by default** (and again after every save) so nothing reaches the client by accident: ticked = button **Save draft** (admins only, listed below the form as "Internal notes and drafts"); unticked = button **Post update** (emailed to the client, listed in History). The form calls `PATCH /api/admin/tasks/:id/status` (only these three fields) and then `POST …/updates`.
- **Update attachments:** the same drop zone, file types, 2 MB limit, content checks and ClamAV scan as client attachments. Sent as multipart (`POST /api/admin/tasks/:id/updates`, field `attachments`, ≤ 10): every file is checked first and **if any is refused nothing is posted**. Stored with `update_id` (tables `task_images` / `task_files`); the client sees them with that update under **Narua Response**; attachments of an **internal** note are served to admins only.
- **New client messages:** the Chat tab shows a red count badge while the team has not opened the chat (`GET /api/admin/tasks/:id/messages/unread`, polled every 5 s; opening the tab calls `POST …/messages/seen`; one shared "seen" marker per task, `tasks.chat_team_seen_at`).
- Skill: `admin-task-workspace`.

## Client dashboard workspace & task chat

- **Layout** (`components/projects/TaskWorkspace`, shown to clients with a plan or trial): two columns. **Left:** "Your tasks" with **Add Task**, a search box (project name + summary) with the **sort control as a small icon button right next to it** (an invisible native `<select>` on top of the icon: Newest, Oldest, Priority, Status, Name; `lib/taskList.ts`), then the task list. Each list row shows the task's **Summary on one line, cut with …** (falls back to the project name if empty; hovering shows the project name) plus priority and status badges. **Right:** the selected task (`TaskPanel`) in three tabs (it opens on **Narua Response**): **Details** (what the client posted, as read-only fields + attachments/images), **Narua Response** (status, progress, due date and the team's public updates, read-only) and **Chat**. `?task=<id>` preselects a task; `/projects/:id` just redirects to `/dashboard?task=<id>` (old email links keep working).
- **Close task:** a glossy **green** (Apple-Card style, no drop shadow) button at the top right of the task panel, next to the title (hidden on Done tasks). After a confirmation it calls `POST /api/projects/:id/close` (`tasks.closeForClient`): status **Done**, progress 100%, completion time set, audit `task.client_close`, owner + admins emailed, chat read-only, Add Task enabled again. Allowed at any time while the task is open (finished work or a request made by mistake); it cannot be undone (a new task is needed).
- **One task at a time:** a client may have only one task that is not Done (Requested, In progress, In review and On hold all count). While one exists **Add Task is disabled** (a flat light-gray button, with a hint); the API enforces it too (`POST /api/projects` → 409). Tasks created by admins are kept; the client just cannot add another until all are Done.
- **Chat** (`TaskChat`, table `task_messages`, plain text ≤ 2000 chars): `GET/POST /api/projects/:id/messages` (client) and `GET/POST /api/admin/tasks/:id/messages` (admin task page has a "Chat with the client" card). New messages arrive live over the WebSocket (see below), with polling every 5 s (`?after=<time>`, paused while the tab is hidden) as the fallback; Enter sends, Shift+Enter is a new line. **Emails:** a client message emails the owner + admins, a team message emails the client, each side at most once per 15 minutes per task (`tasks.chat_notified_*_at`). **Read-only once the task is Done** (409 on post).
- **Live updates (WebSocket, `/api/ws`):** new chat messages and a **typing indicator** arrive instantly. The socket carries only small signals (`task-message`, `typing`); the browser then reads the data through the normal REST routes, so permissions and what each side sees stay in one place. API: `apps/api/src/modules/realtime/realtime.ts` (`ws` library, attached to the API's HTTP server by `server.ts`; checks `Origin` against `APP_URL` and the session cookie via `session.authenticate`; subscribe only to a task you own or as an admin (`tasks.chatSideFor`); max 5 sockets per user, 10 tasks per socket, 1 KB messages, flood limit, heartbeat, session re-check every 5 min). `tasks.service.postMessage` calls `realtime.publishMessage`. Web: `lib/realtime.ts` (one shared socket, auto-reconnect with backoff, `watchTask`, `sendTyping`, `useRealtimeConnected`), used by `TaskChat` and the admin unread badge. **Polling is the fallback**: 5 s without the socket, once a minute as a safety net with it, and an immediate catch-up when the socket (re)opens. In-memory hub: right for the one API container; a second API instance would need Redis or Postgres LISTEN/NOTIFY. Caddy proxies the upgrade as-is. Not logged: message text (only open/close/subscribe in `[realtime]`).
- Skill: `client-workspace-and-chat`.

## Client tasks: fields and attachments

- **New task form** (`routes/project-new.tsx`, button **Add Task** on the dashboard; needs a plan or trial): **Project Name** (stored as `tasks.title`), **Task Type** (Digital Design, Experience Design, Component Development, Web Development, Others), **Priority** (Blocker, Critical, High, Medium, Low), **Summary** (stored as `tasks.description`): all four required (`clientTaskSchema` in `packages/shared/src/schemas/tasks.ts`, enforced by the API too). **Details** is the rich-text editor, pre-filled with the template headings "Provide detailed description / Any useful links I can refer / Key Notes" (`TASK_TEMPLATE_HTML`; real, editable content). **Attachments** are optional.
- **Attachments** (`POST /api/projects/:id/attachments`, field `attachments`, ≤ 10 per upload, ≤ 50 per task, ≤ 2 MB each (`MAX_UPLOAD_BYTES`)): images are re-encoded and shown in the gallery (existing `task_images`); PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, CSV and **ZIP** go to `task_files` (`lib/attachments.ts` checks the first bytes against the extension; renamed programs/scripts are refused; virus-scanned, see below). Files are stored without an extension under `UPLOAD_DIR/tasks/<taskId>/files/` and downloaded only through `GET /api/files/task-files/:id` (task owner or admin, `Content-Disposition: attachment`, `nosniff`).
- **Virus scanning (free ClamAV):** every non-image file is checked by content, then streamed to ClamAV (`lib/virusScan.ts`, clamd `INSTREAM`; also looks inside ZIP/Office files) **before** anything is stored. Infected files → `infected` list in the response and an audit entry `task.file_blocked`; password-protected archives (`Heuristics.Encrypted.*`, unscannable) → `encrypted` list; scanner down → **503, nothing stored (fail closed)**. Config: `CLAMAV_HOST` (+ `CLAMAV_PORT`), required in production; the `clamav` service is in `deploy/docker-compose.prod.yml` (`clamav/clamav-debian:stable`, works on ARM and Intel; **needs about 1.5-2 GB RAM**, so use a server with 4 GB+). Locally: `npm run services:scan` and `CLAMAV_HOST=127.0.0.1`; without it uploads are not scanned (dev only; a warning is logged). Images are re-encoded by sharp instead of scanned.
- **Attachment input:** `components/ui/FileDropzone` - drag files onto the box or click **anywhere** on it (the whole box is a `<label>` for a hidden, keyboard-focusable file input).
- **Admin side:** see "Admin task page" below. Existing tasks were migrated to `others` / `medium`.
- Skill: `task-fields-and-attachments`.

## Dashboard subscription panel

- For users with a plan or trial, the **first thing on the dashboard, above the "Dashboard" title**, is `components/billing/SubscriptionPanel`: **collapsed by default** (one small summary line) for paying users and **expanded by default for free-trial users** (they are asked "Continue subscription?"); click the header to open or close it. Expanded: the trial question (`TrialBanner`: expiry, "Continue subscription?" Yes / No) for free-trial users, or the plan details with Manage billing (`PlanDetails`) for paid users. **Collapsed: everything in one small line** (`subscriptionSummaryLine`, e.g. "Pro · Monthly · $1,900.00/month · renews Nov 16, 2026" or "Free trial · Pro access · expires …").
- Users without access see the plan cards (and the deactivation alert) instead; the panel is not shown.

## Site analytics (Admin → Analytics)

- **What:** who views the **public pages only** (`/`, `/about`, `/pricing`, `/contact`, `/terms`, `/privacy`; `ANALYTICS_PATHS` in `packages/shared/src/schemas/analytics.ts`): views, visitors, visits, bounce rate, time per visit, pages per visit (each against the period before), top pages with entry/exit, sources and campaigns (`utm_*`), countries / **states and provinces** / cities (a city only shows with ≥ 5 visitors), devices, browsers, systems, languages, busiest weekdays and hours, and conversions (button clicks, contact form sent, accounts created, trials started, each credited to the visitor's first source and country that day). Page `/admin/analytics`, API `GET /api/admin/analytics?range=today|7d|30d|90d|12m&tz=<browser time zone>`.
- **Privacy design (owner decisions 2026-10-20):** no cookie, **no IP address stored**, no fingerprinting. A visitor is `HMAC(APP_SECRET, UTC day | IP | user agent)`: the same person is one visitor within a day and never recognisable across days, so "visitors" over a week are visitor-days. Location comes from an **offline** database on our server (DB-IP "City Lite", free, CC BY 4.0, credited on the admin page; the IP is looked up in memory and dropped). Not counted: staff (admin/owner sessions), "Do Not Track", Global Privacy Control, visitors who tick the opt-out at the bottom of the Privacy page (`AnalyticsOptOut`, saved in that browser), private pages. Crawlers that run JavaScript are flagged (`is_bot`) and shown separately. The Privacy Policy text (`content/legal/privacy.md`) describes all this: a lawyer must read it (worldwide visitors; no consent banner planned).
- **Data:** tables `page_views`, `analytics_events`, `analytics_daily` (migration `0012`). Raw rows are kept **14 months** (`ANALYTICS_RETENTION_MONTHS`); the hourly clean-up rolls older rows into `analytics_daily` (day × dimension × value, no personal data, kept forever) and deletes them. The archive is stored but **not displayed yet**.
- **Code:** browser `apps/web/app/lib/analytics.ts` + `components/layout/PageviewTracker` (in `SiteLayout`; first page of a visit sends the referrer and `utm_*`, later pages don't; `navigator.sendBeacon`; button clicks = links to `#contact`, `/contact`, `/register`, `/subscribe`, labelled by their text); API `apps/api/src/modules/analytics/` (`analytics.lib.ts` pure helpers, `geoip.ts`, `analytics.repository.ts` all SQL, `analytics.service.ts`, `analytics.routes.ts` incl. `conversionTracker`); admin page `routes/admin/analytics.tsx` with `components/admin/analytics/` (`TrendChart`, `BarList`, `ColumnChart`, `format.ts`). Charts are plain SVG/HTML (no chart library), follow the dataviz rules (thin marks, legend, hover + keyboard readout, table view, light/dark).
- **Location database:** `GEOIP_DB_PATH` (`/data/geoip` volume in Docker). Servers download it at start-up and refresh it monthly (`GEOIP_AUTO_UPDATE`, default on in production); it needs about 130 MB of RAM in the API. Without the file everything is "Unknown" and the dashboard says so. Locally all visits come from 127.0.0.1 (no location): use `npm run analytics:seed` to see the dashboard.
- The statistics beacons (`POST /api/analytics/view|leave|event`) are **left out of the activity log** except in `ACTION_LOG=debug` (so the log does not collect visitors' IPs for them).
- **Open for production:** `www.naruadesign.com` must redirect to `naruadesign.com` (or the other way round), otherwise the numbers and the search ranking split; the Caddy site address is a single host today.
- Skill: `site-analytics`.

## Header user menu (clients and admins)

- When signed in, the site header shows the Dashboard (Admin) button and, right after it, a round **avatar** (first letter of the email) = `components/layout/UserMenu`. Its dropdown: "Signed in as <email>", **Account settings**, **Subscription** (clients, `/account#subscription`) or **Admin panel** (admins), **Log out**. Closes on Escape, outside click and navigation. On phones the same items are listed in the hamburger menu (`UserMenuList`).
- Email, Account settings and Log out are **not** on the dashboard or in the admin sidebar any more: one place only.

## Free trial & deactivation (in-app, no Stripe)

- **Start:** the Free card on the plans view opens `TrialDialog` (From / To, Confirm / Cancel) → `POST /api/trial/start`. One trial per account (`free_trials` row; refused if the account ever subscribed). 7 days of full Pro access (`TRIAL_DAYS`), no card.
- **During the trial:** `billing.summary()` returns `status: 'free_trial'`, `hasAccess: true`, `freeTrial`. Dashboard shows `SubscriptionPanel` with `TrialBanner` inside (plan, expiry date and time, "Continue subscription?"), the task list and **Add Task**, no plan cards. **Yes** → `/plans` (paid plans only, trial hidden). **No** → `POST /api/trial/cancel`, access ends immediately, tasks stay.
- **After the trial** (expired or cancelled) and never subscribed: dashboard shows plan cards (trial hidden) and a red alert with the exact deactivation date/time = **3 months** after the trial ended (`DEACTIVATION_MONTHS`).
- **Deactivation** (`trial.service.runMaintenance`, hourly from `server.ts`): sets `users.disabled_at` + `disabled_reason='trial_expired'`, signs the user out, emails them. **Nothing is deleted.** Accounts that ever subscribed are never touched. Emails: trial started, trial ended, warning 7 days before, deactivated.
- **Reactivation:** admin → Users → user → **Activate account** (`/api/admin/users/:id/enable`); it clears the reason and restarts a fresh 3 months (`restartCountdown`). Deactivated users show as "Deactivated (trial)" and under the "disabled" filter.
- **Account settings:** Subscription card also shows the trial with "End free trial".
- Skill: `free-trial-and-deactivation`.

## Admin panel (/admin)

- **Roles:** `owner` (manages the admin team, max `MAX_ADMINS`=10 admins), `admin` (clients, tasks, messages), `client`. The first owner is created with `npm run admin:promote`.
- **2FA is mandatory for admins** (authenticator app, TOTP). Secret is AES-256-GCM encrypted with `ENCRYPTION_KEY`; codes can't be replayed; 10 hashed one-time recovery codes. A password-only session stays "pending" (`req.pendingTwoFactor`) until `/api/auth/2fa/verify`. The owner can reset an admin's 2FA.
- **Guards:** API `requireAdmin` / `requireOwner` (`modules/admin/admin.guards.ts`); web `RequireAdmin` layout.
- **Tasks** (`modules/tasks`): written by **clients** (see "Client tasks"); admins cannot create or edit them (see "Admin task page"). Rich text from the client is sanitized server-side (`lib/sanitize.ts`); images are re-encoded (`lib/imageStore.ts`), other files are checked and virus-scanned; everything is served by `/api/files/...` to the task's client and admins only. **Updates timeline** (emailed to the client immediately unless internal); marking Done emails the client.
- **Audit log:** every admin action is recorded (`audit_log`).
- **Tests:** SQL-heavy features are tested in `*.db.test.ts` against a real database; the rest uses in-memory fakes (`apps/api/test/fakes.ts`).
- **Tests** sit next to the code (`*.test.ts(x)`).

## Agents and skills

Project skills (workflows) in `.claude/skills/`:

- `resume` — pick up where the last session stopped
- `new-api-endpoint` — schema → repository → service → route → tests
- `new-web-page` — routes.ts, guards, CSS Modules, tokens, content
- `db-change` — schema → migration → repositories → fakes
- `verify-all` — every check + cleanup
- `free-trial-and-deactivation` — change the trial, the 3-month deactivation or reactivation rules
- `stripe-sandbox-setup` — Stripe account/prices/links/webhook setup and the debugging checklist
- `local-manual-test` — walk the owner through `docs/MANUAL_TEST_FLOW.md` one step at a time
- `document-feature` — definition of done: docs + skills + decisions for every feature
- `task-fields-and-attachments` — client task form fields, drop-downs, template, attachment rules
- `contact-form` — the Get in touch / call request form, its fields, email and admin inbox
- `activity-log` — the daily plain-text activity log (format, redaction, rotation, browser events)
- `admin-task-workspace` — the admin's three-tab task page, update attachments, status form, unread chat badge
- `client-workspace-and-chat` — dashboard two-column workspace, tabs, search/sort, one-open-task rule, task chat
- `site-analytics` — admin Analytics page, page-view tracking, privacy rules, location database, retention
- `local-staging` — test on the Mac with the production Docker stack (`prod:local`), Stripe CLI webhooks
- `production-launch` — manual release to the one server (`docs/Production_Release.md`), pre-launch gate, launch day, backups/restore, rollback

Project agents in `.claude/agents/`:

- `component-builder` — new UI following these conventions
- `test-writer` — Vitest / Supertest tests
- `security-reviewer` — run after any change to API, auth, billing, admin, or forms

Built-in: `/security-review`, `/code-review`.

## Always (owner's standing rule)

Every feature or requirement is **documented and gets skills/workflows**, every time: update this file, `docs/ARCHITECTURE.md`, `docs/PROJECT_STATUS.md` (decisions + log) and `docs/MANUAL_TEST_FLOW.md`, and add or extend a skill in `.claude/skills/`. Use the `document-feature` skill before saying work is done.

## Gotchas (learned the hard way)

- **Sign-ups are limited to 5 per hour per IP**, so several browser-test runs in one hour fail at registration ("Too many attempts"). Restarting the dev API resets it: `touch apps/api/src/server.ts` (tsx watch restarts) or restart `npm run dev`.
- Browser tests leave `client-/owner-/trial-/task-<n>@example.com` accounts in the dev DB; clean with `delete from users where email ~ '^(client|owner|trial|task)-[0-9]+@example.com$'` (via `docker compose -f docker-compose.dev.yml exec -T postgres psql -U narua`). Do not delete other `@example.com` accounts: the owner uses some for manual tests.
- Never read or print `.env` secrets (the harness blocks it). For Stripe use the read-only CLI checks in the `stripe-sandbox-setup` skill.
- Vite dev: a first e2e run after adding a dependency can flake once; re-run. `npm run dev` starts API (4000) and web (5173) together.
- Prettier reformats code between edits; when a scripted edit "does not match", re-read the file instead of guessing.
- The owner often says "ask any question before you do": then ask (AskUserQuestion) and do not edit until answered. Record decisions in `docs/PROJECT_STATUS.md` so they are never re-asked.

## Commit messages

`feat:` new feature · `fix:` bug · `content:` copy/pricing/legal · `style:` CSS only · `chore:` tooling/deps · `docs:` docs

## Roadmap

1. ✅ Foundation + public pages + legal pages
2. ✅ Contact form API (stored in DB, emailed to info@naruadesign.com, Turnstile, honeypot, rate limit)
3. ✅ Accounts: register (email, country code + phone, password, terms), email activation, login + remember me, forgot/reset password, change email/password/phone, devices list, data export, account deletion
4. ✅ Stripe Payment Links from dashboard plan cards (monthly + yearly), webhooks, customer portal, failed-payment email + SMS, in-app 7-day free trial (no card) with 3-month deactivation, plans-only view without a plan (code done; needs Stripe/Twilio accounts to go live)
5. ✅ Admin panel (2FA): users, subscriptions, client tasks (updates with attachments, status, chat), contact inbox, audit log, admin team
6. Trello: per-client board, webhook sync of cards into the client dashboard
7. Hardening + Hetzner deployment (Caddy, CSP, backups, monitoring)
8. Optional: AI summary of task progress
