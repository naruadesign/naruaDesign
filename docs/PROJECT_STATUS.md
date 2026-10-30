# Project Status & Handoff

> Read this first when resuming work (Claude Code: the `resume` skill does it for you).
> Interview guides: architecture in plain words [`INTERVIEW_ARCHITECTURE.md`](INTERVIEW_ARCHITECTURE.md); AI features and non-deterministic behavior (the project has no AI feature) [`INTERVIEW_AI_PRODUCTS.md`](INTERVIEW_AI_PRODUCTS.md). Staging guide: [`STAGING.md`](STAGING.md). Server and deployment, end to end: [`SERVER_AND_DEPLOYMENT.md`](SERVER_AND_DEPLOYMENT.md). Architecture details: [`ARCHITECTURE.md`](ARCHITECTURE.md). Commands/conventions: [`../CLAUDE.md`](../CLAUDE.md).
>
> **Last updated:** 2026-10-16 · **Nothing has been committed to git yet** (owner asked to hold commits). Everything below is verified locally; nothing is deployed.

---

## 1. Where we are

| Area                             | Status          | Summary                                                                                                                                                                                                                                                                              |
| -------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Foundation + public pages     | ✅ Done         | Monorepo, React Router (pre-rendered), CSS Modules + tokens, one smooth gradient hero, legal pages                                                                                                                                                                                   |
| 2. Contact form ("Get in touch") | ✅ Done         | A **call request**: name, email, phone, country, preferred date/time (+ browser time zone), message; Turnstile, honeypot, rate limit; emailed + shown in the admin inbox                                                                                                             |
| 3. Accounts                      | ✅ Done         | Register, email activation, login + remember me, reset, change email/password/phone, devices, export, delete; **passwords 8+ chars with a capital letter and a number** (live checklist, no breach check)                                                                            |
| 4. Billing (Stripe)              | ✅ Code done    | **Payment Links** opened from five dashboard plan cards; webhooks; Customer Portal; cancel in Account settings; duplicate subscriptions cancel the older one; failed payment → email + SMS. Needs the Stripe sandbox set up (skill `stripe-sandbox-setup`)                           |
| 4b. Free trial + deactivation    | ✅ Done         | **In-app** 7-day Pro trial (no card), confirm dialog, dashboard banner Yes/No; used trial + never subscribed → deactivated after 3 months (never deleted), admin can re-activate                                                                                                     |
| 5. Admin panel                   | ✅ Done         | Owner/admins, mandatory TOTP 2FA, users, subscriptions, messages, audit log, team; **admin task page with 3 tabs** (Client Task read-only / Provide Update with attachments + status / Chat); admins cannot create or edit tasks                                                     |
| 5b. Client workspace             | ✅ Done         | Dashboard: collapsible subscription panel, two-column workspace (search + sort), tabs Details / Narua Response / Chat, **one open task at a time**, close task, Add Task form (type, priority, summary, template, attachments with **ClamAV virus scan**, 2 MB limit, drag-and-drop) |
| 5c. Activity log                 | ✅ Done         | Daily plain-text log in `logs/` (UTC, today + yesterday kept): requests, actions, emails, scans, webhooks, jobs, browser events (local + staging)                                                                                                                                    |
| 5d. Site analytics               | ✅ Done (local) | Admin → Analytics: page views, visitors, countries/states/cities, sources, campaigns, devices, hours, conversions; cookieless, no IP stored; DB-IP location file; not yet deployed to staging                                                                                        |
| 6. Trello integration            | ⏳ Not started  | **Needs a decision**: tasks are now written by clients in the app, with chat and updates. Is Trello still wanted?                                                                                                                                                                    |
| 7. Deployment (Hetzner)          | 🔧 In progress  | Docker images, Caddy (CSP, br/gzip), prod compose (+ ClamAV, logs volume), `npm run prod:local`, GitHub deploy workflows written (not run). Still to do: shared front Caddy for staging + production, backups, monitoring, staging basic-auth, hardening                             |
| 8. AI progress summary           | ⏳ Later        | Optional; deferred by owner                                                                                                                                                                                                                                                          |

**Tests (all passing, 2026-10-20):** 152 API unit · 47 web · 38 shared · 49 database · 7 browser journeys · `npm audit --omit=dev`: 0 vulnerabilities · `npm run prod:local` stack verified (incl. the location database downloading and loading in the container). The `security-reviewer` agent has **not** yet reviewed chat, uploads, the activity log, the admin changes or the new public analytics endpoints.

---

## 2. Decisions made by the owner (don't re-ask)

**Product**

- Rewrite of the old Astro site (`/Users/hawckins/Documents/narua`) as React + Node. **Design stays the same.** Blog/MDX removed for now.
- Light theme by default; dark only via the header toggle.
- Feature cards use glassy gradients from the hero stripe palette (`styles/palette.ts`). In pricing, only the **Pro card and pricing buttons** use the "rosewood" gradient (section background stays default).
- Starter plan card **kept as is** on pricing (its feature list text may need updating, see open questions).

**Accounts**

- Email-only login. Register = email + country code (all countries) + phone (unique per account) + password.
- "Remember me" as long as possible (400 days). **No 2FA for clients.** Forgot/reset password included.

**Free trial & deactivation (decided 2026-10-16)**

- The 7-day free trial is **in-app, not Stripe**: no card, one per account, full Pro access. The Free card opens a dialog (From / To, Confirm / Cancel). Stripe-side trial links were dropped.
- Trial dashboard: banner under "Signed in as" (plan, expiry date and time, "Continue subscription?" Yes → `/plans`, No → ends the trial **immediately**), task list with **Add Task**, no plan cards. The Yes/No banner is for **trial users only**.
- If the trial runs out unanswered, **access ends automatically**. Tasks stay saved.
- Trial used and never subscribed: dashboard alert with the deactivation date and time, **3 months after the trial ended** (wording says "deactivated", not "deleted"). After that the account is **deactivated, never deleted**; admins see it (Users, "disabled" filter, reason) and can **Activate** it, which gives a **fresh 3 months**.
- Emails: trial started, trial ended, warning 7 days before deactivation, deactivated notice.

**Client tasks (decided 2026-10-16)**

- New task form: **Project Name**, **Task Type** (Digital Design, Experience Design, Component Development, Web Development, Others), **Priority** (Blocker, Critical, High, Medium, Low), **Summary**: all required. **Details** pre-filled with three template headings (real editable content). **Attachments** optional: images, PDF, Word/Excel/PowerPoint, TXT, CSV **and ZIP** (≤ 2 MB each; checked by content; **scanned by free ClamAV before storing**: infected and password-protected files are refused, scanner down = uploads refused; needs 1.5-2 GB RAM on the server).
- Applies to the **client form only**: the admin task form is unchanged (admin tasks default to Others / Medium); existing tasks migrated to Others / Medium.
- Admin list shows Priority + Type badges, filters by both, sorts open tasks Blocker-first.

**Client dashboard workspace and chat (decided 2026-10-16)**

- Dashboard tasks use two columns: list with search + sort (left), selected task in three tabs (right, opens on **Narua Response**): Details (read-only requirement), Narua Response (read-only), Chat.
- **One task at a time**: any task that is not Done (Requested, In progress, In review, On hold) blocks a new one; Add Task is disabled and the API refuses (409).
- **Close task** button (top right of the task panel): the client marks their own task Done at any time while it is open, after a confirmation; cannot be undone. Sort control is an icon next to the search box. List rows show the **Summary** (one line, ellipsis), not the project name.
- Chat: polling every few seconds (no WebSockets) plus email to the other side, at most once per 15 minutes per task; **read-only once the task is Done**. Admins reply from the admin task page.

**Activity log (decided 2026-10-16)**

- A plain-text log of every request and action (server and browser) in one file per **UTC** day; only today's and yesterday's kept. Runs in **local, staging and production**; **browser/render logging only on local and staging**. **Emails and IPs logged in full**, for **all users**. Privacy Policy updated (2-day retention).

**Activity log location and coverage (decided 2026-10-16)**

- Log folder moved to the project root: **`logs/`** (git-ignored). Backend activity is fully included: requests, route actions, emails, texts, virus scans, Stripe webhooks and calls, background jobs, start/stop, crashes, and SQL in debug mode.

**Contact form (decided 2026-10-16)**

- "Get in touch" form: **Subject removed**; **Preferred date and time** (required, future, ≤ 1 year) and **Country** (by name, required) added, with the visitor's browser time zone read automatically and shown. The team email and admin inbox show the time in the visitor's zone and in UTC.

**Admin task page (decided 2026-10-16)**

- **Admins cannot create tasks or edit what the client wrote** (read-only "Client Task"). The admin page has three tabs, opening on Client Task: **Client Task**, **Provide Update** (updates + attachments + at the bottom status/progress/due date with their own Save) and **Chat with the client**. Admin attachments are **per update**, same file types, size, checks and virus scan as the client's. A new client message shows as a count badge on the chat tab.

**Site analytics (decided 2026-10-20)**

- Built **inside the admin** (not a separate tool like Umami): `/admin/analytics`. Counts **public pages of naruadesign.com only**. Location = **country, state/province, and city** (city shown only with ≥ 5 visitors) from the offline **DB-IP City Lite** database. **Cookieless, no IP stored**, no consent banner planned (visitors worldwide; a lawyer must confirm and read the Privacy Policy text). Raw rows kept **14 months**, then rolled up into daily totals kept forever. Marketing extras included: sources and `utm_*` campaigns, entry/exit pages, bounce rate, time per visit, devices, languages, busiest hours, conversions (button clicks, contact form, sign-ups, trials) credited to the first source of the day.

**Environments and launch (decided 2026-10-20)**

- **One server only**, so: the server runs **production** (behind the password gate with Stripe in test mode until launch: the pre-launch phase), and **staging is the owner's Mac** (`npm run prod:local`). A second server for staging may come later (`DEPLOY_STAGING=true`). Pipeline switches: `DEPLOY_PRODUCTION`, `PRODUCTION_GATE`, `DEPLOY_STAGING`. Launch = back up, wipe the pre-launch test data, switch to live Stripe keys, remove the gate. Runbook `docs/PRODUCTION.md`.

**Billing**

- Stripe **Payment Links** (embedded Checkout was tried on 2026-10-16 and dropped at the owner's request: customers go to the Payment Link and come back to the dashboard), monthly + yearly;
- **Clients create their own tasks** once subscribed or trialing (status starts `Requested`; admins manage status/progress); owner is emailed; yearly = 12 × monthly − 10% (Pro $20,520, Enterprise $52,920, pending confirmation).
- Cancel → access until period end. Failed renewal → notify user + owner by email **and** SMS immediately, **do not cut access** (for customers who paid before).
- **Free trial:** "Start free trial" (Pro) = **7 days full access, card upfront via Stripe**. If not paid → normal user who sees only the plans.
- SMS budget: **max $10/month** (enforced in code). Owner alert phone: **+1 949-282-9597** (assumed US; stored only in local `.env`).

**Admin**

- Owner + up to 10 admins. **2FA required for admins** (authenticator app).
- Task fields: title, description, status, progress, due date, **rich text editor (any content)**, **multiple image upload**, updates timeline with links, internal notes.
- Clients are emailed **immediately** on each update and when a task is marked Done.

**Infrastructure**

- Email: **Resend** (SMTP). Domain DNS: **Squarespace**. info@naruadesign.com already exists as an inbox.
- Database: **PostgreSQL**, self-hosted. Hosting: owner's existing **Hetzner** server.
- Environments: **dev (local), staging (`staging.naruadesign.com`, same server, password-protected, Stripe test mode), production (`naruadesign.com`)**.
- Staging deploys automatically from `main`; **production deploys automatically after the owner approves on GitHub**.
- Production must use **compiled, minified and pre-compressed (Brotli/gzip) builds**; build/compress tooling must run locally too; **local, staging and production run the same Docker images/architecture**. Owner's Mac is **arm64**.
- **Do not commit anything** until the owner says so.

---

## 3. Open questions for the owner

1. **Hetzner server**: ARM (CAX) or Intel/AMD? ClamAV needs about 1.5-2 GB RAM, so recommend **4 GB+ in total**. Also OS and what already runs on it (no passwords).
2. **Yearly prices**: Stripe has $20,500 / $52,900; the app calculates $20,520 / $52,920. Which is right?
3. **Owner phone**: confirm +1 949-282-9597 is a US number.
4. **Legal placeholders** in `apps/web/app/content/legal/*.md` (entity name, address, governing law, dates, retention). The Privacy Policy now mentions the 2-day activity log (emails and IPs are logged in full): a lawyer should read it.
5. **Trello (Phase 6)**: still wanted now that tasks, updates and chat live in the app?
6. **In-product AI summary**: deferred.
7. Run the **security-reviewer** agent before staging? (recommended)

---

## 4. Next steps

### Owner (outside the code)

- [ ] **Stripe sandbox** (one account for everything; see skill `stripe-sandbox-setup`): 4 recurring Prices with lookup keys, 4 Payment Links without a trial (redirect `<APP_URL>/billing/success`), delete the old $0 one-time link, keys in `.env`, `stripe listen` running. Then test billing (manual flow §8).
- [ ] **Resend** (domain + DNS in Squarespace + API key), **Cloudflare Turnstile** widget (site key + secret), **Twilio** number + US texting registration.
- [ ] Answer the open questions above.
- [ ] Finish the manual test (`docs/MANUAL_TEST_FLOW.md`; skill `local-manual-test`): sections 8, 11, 12 are still open; new sections 4b, 7b, 10-10d (user menu, trial, admin task page, client tasks, workspace + chat, activity log) have not been walked through by the owner yet.

### Developer (Claude)

1. Run `security-reviewer` on auth, billing, uploads, chat, activity log and admin changes; fix findings.
2. Phase 7: GitHub environments + secrets (`deploy.yml`, `deploy-env.yml`), **shared front Caddy** so staging and production share ports 80/443, staging basic-auth + `noindex` (Stripe webhook must bypass it), `CLIENT_LOG=on` in the staging env file only, backups (nightly `pg_dump` + uploads to a Storage Box), uptime + error monitoring, server hardening (firewall 22/80/443, SSH keys, unattended upgrades).
3. Phase 6 Trello only after the owner decides (question 5).
4. Phase 8 AI summary: optional, later.

---

## 5. Known caveats

- `npm audit` (dev only) shows 4 moderate issues inside `drizzle-kit`'s bundled esbuild dev server. Not shipped; fine.
- Vite dev server occasionally reloads once when it discovers a new dependency on first run; the editor libs are pre-bundled (`optimizeDeps`) to avoid this. If an e2e test flakes once on a fresh machine, re-run.
- Headless Chrome won't render narrower than ~500 px; use Playwright viewports for mobile screenshots.
- Node 22 is at `/opt/homebrew/opt/node@22/bin` on the owner's Mac (prefix `export PATH=…` in shells).

---

## 6. Session log (most recent last)

- **2026-10-03**: Plan agreed; Phase 1 (foundation + public pages), Phase 2 (contact).
- **2026-10-04**: Phase 3 (accounts), Phase 4 (Stripe), light theme default, glassy feature cards, rosewood Pro card/buttons.
- **2026-10-05**: Phase 5 (admin panel + 2FA + tasks/images/updates), free trial + plans-only gate, architecture docs and Claude skills written. Next: Phase 7 deployment once the server type is known.
- **2026-10-15**: Phase 7 items 1-3 (Dockerfile, Caddy, prod compose, compressed build + verify). Next: GitHub Actions (staging/prod), backups, monitoring, basic-auth for staging (Stripe webhook must bypass it), hardening; needs server CPU type.
- **2026-10-15 (later)**: Phase 7 item 4 written, not yet run on GitHub: `.github/workflows/deploy.yml` (CI → multi-arch API image to GHCR → staging → production, which waits for approval via the `production` environment's required reviewers) and `deploy-env.yml` (per-environment web image because the Turnstile key is baked in; SSH rollout with `docker compose pull` + `up -d --no-build`). `docker-compose.prod.yml` now accepts `API_IMAGE`/`WEB_IMAGE`. Open design point: staging and production on one server both want ports 80/443, so they need a shared front Caddy or separate ports before first deploy.
- **2026-10-16**: Local testing steps 1-11 passed (public pages, contact + phone, accounts, password rules 8+ chars with capital + number, no breach check, admin + 2FA, tasks, security, prod:local). Added admin sign-out. Dashboard shows five glossy plan cards (Free, Pro monthly/yearly, Enterprise monthly/yearly) that open the Stripe Payment Links; `/billing/success` forwards to the dashboard. Clients can now create their own tasks (`/projects/new`, `POST /api/projects`). Next: manual test of Stripe (MANUAL_TEST_FLOW §8) and client task creation (§10b).
- **2026-10-16 (later)**: Account settings now has a Subscription card (plan, amount, end date, cancel at period end; `POST /api/billing/cancel`, migration `0006` adds `amount_cents`/`currency`). The Stripe restricted key needs Subscriptions: Write.
- **2026-10-16 (later)**: A new subscription now cancels any older live one for the same person (duplicate/orphan checkouts). Restricted key also needs Customers: Read.
- **2026-10-16 (free trial)**: Built the in-app free trial and deactivation: `free_trials` table + `users.disabled_reason` (migration `0007`), `modules/trial/*` (service, repository, routes, emails), hourly `runTrialMaintenance`, `TrialDialog`, `TrialBanner`, `/plans` page, dashboard states, Subscription card support, admin labels ("Deactivated (trial)", "Activate account"). Removed `STRIPE_LINK_PRO_*_TRIAL`. Tests: API trial tests, DB tests for deactivation/reactivation, e2e `trial.spec.ts`. New skills: `free-trial-and-deactivation`, `stripe-sandbox-setup`, `local-manual-test`, `document-feature`. Owner standing rule: always document and add skills.
- **Stripe sandbox findings (2026-10-16)**: payments only arrive when the CLI account, the Payment Links, the Prices and `STRIPE_SECRET_KEY` are all the **same sandbox**; Prices need lookup keys; the old $0 one-time link must be deleted (see skill `stripe-sandbox-setup`). Yearly prices in Stripe ($20,500 / $52,900) differ from the app's calculation ($20,520 / $52,920): still unconfirmed.
- **2026-10-16 (polish, verified)**: Dashboard plan cards are tinted (Free soft orange, Pro peach, Enterprise pearl), the trial dialog is centered, the "Contact details" card was removed from the dashboard, admin sign-out added. Owner confirmed it runs smoothly locally. `verify-all`: format ok, 87 + 9 + 24 unit, 20 database, 4 browser tests passed, `npm audit --omit=dev` 0 vulnerabilities. Next: manual test sections 8 (real Stripe in the sandbox) and 11-12, then Phase 7 (GitHub Actions staging/production, shared Caddy for staging + production, backups, monitoring, hardening).
- **2026-10-16 (user menu)**: Owner decision: signed-in email, Account settings and Log out moved from the dashboard (and admin sidebar) into a header **user menu** (round avatar after the Dashboard/Admin button, every page, clients and admins), with extra links Subscription (clients) / Admin panel (admins). Added `UserMenu` + unit tests, updated `e2e/account.spec.ts`. Note: the browser tests register users, and sign-ups are limited to 5 per hour per IP on the running dev API, so several e2e runs in one hour need a restart of `npm run dev`.
- **2026-10-16 (subscription panel)**: Owner decision: the subscription details moved into one collapsible card at the very top of the dashboard (before the title), expanded by default, collapsed = one small summary line. Replaces the separate "Your plan" card, plan line and trial banner box. Added `SubscriptionPanel` + 3 unit tests and a collapse/expand step in `e2e/trial.spec.ts`. The browser test could not be re-run because the dev API's sign-up limit (5/hour) was used up; restart `npm run dev` and run `npm run test:e2e`.
- **2026-10-16 (client task fields)**: Added Task Type, Priority (migration `0008`: enums + `task_files`), required Project Name / Summary, template headings, optional attachments incl. ZIP with content checks and a secure download route, admin badges/filters/sort. Replaced `POST /api/projects/:id/images` with `/attachments`. Tests: shared schema tests, 5 new database tests (fields, attachments, downloads, filters), `e2e/client-task.spec.ts`. New skill `task-fields-and-attachments`.
- **2026-10-16 (virus scanning + drop zone)**: ClamAV is free, so ZIP stays and is now scanned (owner decision). Added `lib/virusScan.ts` (clamd INSTREAM client, tested against a fake clamd and the real one with EICAR, also inside ZIP and encrypted ZIP), `clamav` service in dev (`npm run services:scan`) and production compose (`clamav/clamav-debian:stable`, works on ARM and Intel), fail-closed uploads, `CLAMAV_HOST` required in production. Attachments are a drag-and-drop / click-anywhere `FileDropzone`. **Impact on Phase 7:** the Hetzner server needs about 2 GB RAM extra for ClamAV (recommend 4 GB+ in total); this refines open question 1 (server size).
- **2026-10-16 (2 MB limit)**: Owner decision: no uploaded file may exceed **2 MB** (`MAX_UPLOAD_BYTES` in `packages/shared/src/schemas/tasks.ts`, used by attachments, admin images, the multer limit and the browser checks). Phone photos are often larger than 2 MB, so clients may need to shrink them first.
- **2026-10-16 (workspace + chat)**: Built the two-column client dashboard (`TaskWorkspace`, `TaskPanel`, `TaskChat`, `Tabs`, `lib/taskList.ts`), the one-open-task rule, and the task chat (migration `0009`: `task_messages`, email-throttle columns; routes for client and admin; admin chat card). `/projects/:id` now redirects to the dashboard. Tests: 5 new database tests (rule, chat, emails, done), list helper unit tests, updated `client-task` and `admin` browser tests. New skill `client-workspace-and-chat`.
- **2026-10-16 (close task)**: Added `POST /api/projects/:id/close` and the Close task button with confirmation; moved the sort control into an icon next to the search box. Tests: database test "client closes their own task", extended `client-task` browser test.
- **2026-10-16 (tab + button polish)**: Tab renamed "Narua Response" and made the default tab of the task panel; the Close task button is now a glossy green Apple-Card-style button.
- **2026-10-16 (activity log)**: Built `lib/actionLog.ts` (daily UTC files, keep-one-previous, 50 MB cap, redaction), request + service tracing, `POST /api/log` + browser logger (`clientLog.ts`, `ClientLogger`, `useRenderLog`), Docker `/data/logs` volume, `npm run logs`. Tests: 13 core, 7 integration, 4 browser-logger unit tests. Phase 7 note: set `CLIENT_LOG=on` in the staging env file only.
- **2026-10-16 (log folder + backend coverage)**: Moved the log folder to `logs/` in the project root and extended the log to emails, texts, virus scans, Stripe webhooks/calls, background jobs, crashes and (debug) SQL. Loose text arguments are now reduced to a length unless they are ids/emails (so a stray code can never be written).
- **2026-10-16 (hero)**: The hero background is now one smooth gradient (palette top colors fading over bottom colors, left to right) instead of repeated blurred stripes; the palette itself is unchanged.
- **2026-10-16 (contact form)**: Replaced Subject with a required preferred date/time + country (migration `0010`: `country`, `time_zone`, `preferred_at` on `contact_messages`), new email wording "New call request", admin inbox shows the request. Fixed: stale field errors stayed visible until the bot check finished. Tests: shared schema, API contact tests, database inbox test, `e2e/contact.spec.ts`. New skill `contact-form`.
- **2026-10-16 (panel default)**: The dashboard Subscription panel now starts **collapsed** (one line) for paying users and **expanded** only for free-trial users.
- **2026-10-16 (admin task page)**: Rebuilt `/admin/tasks/:id` as three tabs; removed admin task creation/editing (routes, `TaskForm`, `task-new`, admin image routes/uploader); added `PATCH /api/admin/tasks/:id/status`, update attachments (multipart, shared screening with client uploads, migration `0011`: `update_id` on images/files, `chat_team_seen_at`), internal-note attachment privacy, unread chat badge, download links on images. Tests: new database tests for each rule, rewritten `e2e/admin.spec.ts`. New skill `admin-task-workspace`.
- **2026-10-16 (draft by default + History)**: Owner decision: Provide Update has one button; the Internal note checkbox is on by default (Save draft), unticked = Post update. New **History** tab on the admin task page lists everything sent to the client. Updated `UpdatesPanel`, `admin/task.tsx`, `e2e/admin.spec.ts`, docs and skill.
- **2026-10-16 (single update form + readable views)**: Owner decision: Provide Update is one form (Status/Progress/Due date first, no Save status button); Client Task and History tabs are readable titled content with no inputs. `TaskStatusForm` became `TaskStatusFields`; `TaskRequirement` got `variant="readable"`; `Timeline` got `titled`. Status changes are saved by either button (draft or post). e2e updated, all 6 browser tests pass.
- **2026-10-16 (full verification + cleanup)**: Ran everything: format, lint, types, 116 API + 26 web + 30 shared unit, 34 database, 6 browser journeys, build, `npm audit --omit=dev` 0, and `npm run prod:local` (all containers healthy; pages, health, Brotli and CSP ok). Dead-code scan (knip) and duplicate scan (jscpd, 0.27%, only test set-up boilerplate): removed 18 needless `export`s and ~25 unused CSS rules (account pages, plan card, admin, status form). No unused files (`migrate.ts` is used by the production compose). Wrote `docs/STAGING.md` (step-by-step staging guide with the three blocking gaps: shared Caddy for 80/443, staging basic-auth, deploy.yml also deploying production).
- **2026-10-16 (staging server + password gate)**: Owner rebuilt the Hetzner server clean (jobsNow dropped), so Narua's own Caddy owns 80/443. Built the staging password gate: `deploy/staging-gate.caddy` + `deploy/docker-compose.staging.yml` (basic auth from `STAGING_USER` / `STAGING_PASSWORD_HASH`, `/api/billing/webhook` open, `X-Robots-Tag: noindex`); `Caddyfile` imports `/etc/caddy/gate/*.caddy` (empty in production); `deploy-env.yml` adds the staging files for staging only. Tested locally: 401 without password, 200 with, webhook reaches the API, production unchanged. Still pending from the owner: resize to 4 GB+, DNS `staging` A/AAAA, ssh-keyscan line + deploy public key. `docs/STAGING.md` updated.
- **2026-10-20 (staging live)**: https://staging.naruadesign.com is deployed (Hetzner 5.78.220.73, 3.7 GB RAM, Ubuntu 22.04, Docker from Docker's apt repo, own Caddy on 80/443, password gate, Let's Encrypt). Found and fixed on the way: a unit test that hung on Linux (`/proc` path in `actionLog.test.ts`), secret-scan false positives (`.gitleaks.toml`), production deploy switched off unless repo variable `DEPLOY_PRODUCTION=true`, Hetzner blocking SMTP port 465 (use `2465`), Resend domain verification. Contact form email to info@naruadesign.com confirmed working. Still open: Stripe sandbox values (placeholders in `prod.env`), first owner account + 2FA, manual test on staging, backups, uptime monitoring, 15 Dependabot PRs (several failing CI), shorter SMTP timeout (the form waited 4 minutes when mail was unreachable). Guide + troubleshooting: `docs/STAGING.md`.
- **2026-10-20 (Stripe + docs)**: Stripe sandbox wired on staging (webhook destination must be payload style **Snapshot**; a Thin destination gives 400 "Invalid signature"). Wrote `docs/SERVER_AND_DEPLOYMENT.md` (server set-up, files, volumes, images and where the compiled build lives, URL-to-service map, CI/deploy pipeline, rollback, operations, open items).
- **2026-10-20 (site analytics)**: Built admin → Analytics (migration `0012_site_analytics`: `page_views`, `analytics_events`, `analytics_daily`). Browser tracker (`lib/analytics.ts`, `PageviewTracker`, opt-out on the Privacy page), API module `modules/analytics` (daily-rotating visitor hash, sessions, referrer/utm channels, bowser + isbot, offline DB-IP location via `maxmind`, `conversionTracker` for contact/sign-up/trial, 14-month roll-up and purge in the hourly clean-up), dashboard with plain SVG charts (hover + keyboard + table view, light/dark, phone), dev scripts `analytics:seed` and `geoip:update`, `geoip` Docker volume. Privacy Policy text extended. Tests: shared schema, 35 API unit, 15 database (real SQL), browser tracker + chart components, 2 browser journeys. **To do before production:** deploy to staging (location file downloads on first start, ~130 MB more RAM), `www` redirect, lawyer review of the Privacy Policy, archive view for data older than 14 months (stored but not shown).
- **2026-10-20 (one-server plan)**: Owner chose option A: test on the Mac, run production behind a password until launch. Added `PRODUCTION_GATE` (the staging password gate can protect production), `DEPLOY_STAGING` (staging deploys only when on; production no longer waits for it), `deploy/docker-compose.production.yml` + `www-redirect.caddy` (`www` → bare domain), `deploy/backup.sh` (database dump + uploads archive, 14 days, optional `BACKUP_REMOTE`; backup and restore rehearsed locally against the prod:local stack), `docs/LOCAL_STAGING.md`, `docs/PRODUCTION.md`, skills `local-staging` and `production-launch`. Workflows pass actionlint; Caddy validated with and without the add-ons. **Not done yet (owner):** GitHub `production` environment + variables, DNS for the bare domain and `www`, production Turnstile widget, moving the Stripe sandbox links/webhook to `naruadesign.com`, `~/narua-production/prod.env`, then stop the staging stack and deploy (Phase 1 of `PRODUCTION.md`); before launch: legal text, yearly prices, backups cron + off-server copy, monitoring, security review, Stripe live.
- **2026-10-23 (manual deployment)**: Owner decision: no Git-based deployment. Deleted `.github/workflows/deploy.yml` and `deploy-env.yml` (`ci.yml` checks stay). Added `deploy/release/{build,upload,install,rollback}.sh`, `deploy/release.env.example`, `npm run release:build` / `release:upload`, and the guide `docs/Production_Release.md` (images built on the Mac for linux/amd64, copied with rsync, loaded on the server; `--gate`/`--no-gate` chosen explicitly; three newest releases kept; rollback script). Scripts are syntax-checked but a full build/upload/install run has not been done yet.
- **2026-10-27 (live chat)**: Owner asked for WebSocket + typing indicator. Added `modules/realtime` (`ws`), `session.authenticate`, `tasks.chatSideFor`, `lib/realtime.ts`, typing hint in `TaskChat`, live unread badge; polling kept as fallback. 8 new API tests; live/typing assertions in `e2e/admin.spec.ts` (passed with `client-task.spec.ts`). Not yet tried through the production Caddy stack (`npm run prod:local`) or on the server.
