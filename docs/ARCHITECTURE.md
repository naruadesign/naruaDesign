# Narua Design: Architecture & Developer Guide

> **Who this is for:** anyone working on this codebase (including future you). Read it top to
> bottom once, and you'll know how every folder and file fits together, what calls what, and how a
> click in the browser turns into rows in the database and emails in someone's inbox.
>
> **Companion files:**
>
> - [`PROJECT_STATUS.md`](PROJECT_STATUS.md): where the project stands, decisions made, open questions, next steps.
> - [`../CLAUDE.md`](../CLAUDE.md): short operating manual (commands, conventions) loaded by Claude Code.
> - [`../.claude/`](../.claude/): Claude Code agents and skills (workflows) for this project.

---

## Contents

1. [What the application is](#1-what-the-application-is)
2. [User stories](#2-user-stories)
3. [The big picture](#3-the-big-picture)
4. [Repository layout (every folder and file)](#4-repository-layout)
5. [The web app (`apps/web`)](#5-the-web-app-appsweb)
6. [The API (`apps/api`)](#6-the-api-appsapi)
7. [The shared package (`packages/shared`)](#7-the-shared-package-packagesshared)
8. [The database](#8-the-database)
9. [End-to-end flows, step by step (with examples)](#9-end-to-end-flows)
10. [Security model](#10-security-model)
11. [Configuration (environment variables)](#11-configuration)
12. [Testing](#12-testing)
13. [Day-to-day developer workflows](#13-developer-workflows)
14. [Glossary](#14-glossary)

---

## 1. What the application is

**naruadesign.com** is two things in one codebase:

1. **A public marketing website**: home (hero, features, how it works, pricing, contact form),
   about, pricing, contact, terms, privacy. Pages are pre-rendered to plain HTML for search engines.
2. **A client portal for a design-subscription business:**
   - Visitors create an account (email + phone with country code + password), activate it by email, and sign in.
   - They subscribe to **Pro** or **Enterprise** (monthly or yearly, 10% off yearly) through **Stripe Payment Links** (chosen from five plan cards on the dashboard). Pro offers a **7-day free trial** (card collected upfront).
   - Subscribed (or trialing) clients see their **projects (tasks)** with status, progress,
     rich-text details, images and an updates timeline.
   - The **owner/admins** manage clients, write task content, upload images and post updates
     (clients are emailed immediately) in an **admin panel** protected by two-factor sign-in.

**Tech stack:** React 19 + React Router (framework mode, static pre-rendering) + CSS Modules ·
Node 22 + Express 5 + TypeScript · PostgreSQL + Drizzle ORM · zod for validation everywhere ·
Stripe (payments) · SMTP/Resend (email) · Twilio (SMS) · Cloudflare Turnstile (bot check) ·
Vitest, Supertest, Playwright (tests) · Docker for local services.

---

## 2. User stories

| As a…                             | I want to…                                            | How it works (where to look)                                                                                |
| --------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Visitor**                       | read about Narua and see prices                       | Pre-rendered pages: `apps/web/app/routes/home.tsx` and others; copy is in `apps/web/app/content/*`          |
| Visitor                           | send a message without an account                     | Contact form → `POST /api/contact` → saved in `contact_messages` + emailed to `info@naruadesign.com` (§9.1) |
| Visitor                           | create an account                                     | `/register` → `POST /api/auth/register` → activation email (§9.2)                                           |
| **New user**                      | activate my account                                   | Email link → `/verify-email?token=…` → `POST /api/auth/verify-email` (§9.2)                                 |
| User                              | sign in and stay signed in                            | `/login` (+ "Remember me" = 400-day cookie) → `POST /api/auth/login` (§9.3)                                 |
| User                              | reset a forgotten password                            | `/forgot-password` → email → `/reset-password?token=…` (§9.4)                                               |
| **Signed-in user without a plan** | see the plans and start a trial or subscribe          | Dashboard shows _only_ "Choose a plan" (`ChoosePlan` in `components/billing/PlanCard.tsx`) (§9.6)           |
| User                              | try Pro free for 7 days                               | "Start 7-day free trial" → confirm dialog → in-app trial, no card (§9.6b)                                   |
| **Subscriber / trial user**       | follow my projects task by task                       | Dashboard "Your projects" → `/projects/:id` → `GET /api/projects/:id` (§9.8)                                |
| Subscriber                        | change card, plan, or cancel                          | "Manage billing" → Stripe Customer Portal → webhooks update our DB (§9.7)                                   |
| Subscriber                        | be told if a payment fails                            | `invoice.payment_failed` webhook → email + SMS to me and the owner (§9.7)                                   |
| Any user                          | manage my account                                     | `/account`: phone, email change (re-confirmed), password, devices, data export, delete                      |
| **Owner**                         | run the admin panel securely                          | `/admin`, password + authenticator code (TOTP), recovery codes (§9.9)                                       |
| Owner/admin                       | work on a client's task                               | Tasks → task → tabs Client Task (read-only), Provide Update (updates + attachments + status), Chat (§9.10)  |
| Owner/admin                       | post progress updates the client is emailed about     | Task page → "Post update" (internal notes are never emailed) (§9.10)                                        |
| Owner/admin                       | read contact messages                                 | `/admin/messages` (read / archive)                                                                          |
| **Owner**                         | add up to 10 admins                                   | `/admin/team` (owner only)                                                                                  |
| Owner/admin                       | see who visits the site, from where, and what they do | `/admin/analytics` (§9.12): page views, visitors, countries/states, sources, devices, conversions           |
| Owner                             | know who changed what                                 | `/admin/audit`: every admin action is logged                                                                |

---

## 3. The big picture

```
                           ┌──────────────────────────── Browser ────────────────────────────┐
                           │  React app (apps/web)                                             │
                           │  • Public pages arrive as pre-rendered HTML (SEO)                 │
                           │  • Then React "hydrates" and takes over navigation                │
                           │  • All data: fetch('/api/...') with an httpOnly session cookie    │
                           └──────────────┬──────────────────────────────────────┬────────────┘
                                          │ same origin (naruadesign.com)        │ redirect to pay
                       static files       │ /api/*                               ▼
                 (Caddy in production,    ▼                                 ┌─────────┐
                  Vite in development) ┌──────────────────────────────────┐ │ Stripe  │
                                       │ Express API (apps/api)           │ │ checkout│
                                       │                                  │ └────┬────┘
                                       │ middleware → routes → services   │      │ webhooks
                                       │            → repositories        │◀─────┘ (signed)
                                       └──┬──────────┬──────────┬────────┘
                                          │          │          │
                               ┌──────────▼──┐  ┌────▼─────┐  ┌─▼────────────────────────┐
                               │ PostgreSQL  │  │ Disk:    │  │ External services         │
                               │ (Drizzle)   │  │ task     │  │ • SMTP (Mailpit / Resend) │
                               │ users, tasks│  │ images   │  │ • Twilio SMS              │
                               │ sessions, … │  │ (WebP)   │  │ • Cloudflare Turnstile    │
                               └─────────────┘  └──────────┘  │                           │
                                                              └───────────────────────────┘
```

**Key design choices (and why):**

- **One domain.** The website and API share `naruadesign.com` (`/api/*` → Node). Cookies stay
  first-party, no CORS is needed, and the session cookie can be locked down (`__Host-` prefix).
- **Static-first web app.** `ssr: false` + `prerender: [...]` in `react-router.config.ts`: public
  pages are real HTML files; logged-in pages are a single-page app (via `__spa-fallback.html`). No
  Node process is needed to serve the website itself.
- **Layered API:** _routes_ (HTTP only) → _services_ (business rules) → _repositories_ (SQL).
  Everything is wired together in one place (`app.ts`) through **dependency injection**, so tests
  swap the database, mailer, Stripe, etc. for fakes.
- **One validation source.** zod schemas live in `packages/shared` and are used by **both** the
  browser (instant feedback) and the API (security).
- **The API is the security boundary.** Web route guards only improve the experience; every rule is
  enforced again on the server.

---

## 4. Repository layout

npm **workspaces** monorepo: `apps/web`, `apps/api`, `packages/shared`.

```
naruaDesign/
├── CLAUDE.md                 Operating manual for Claude Code (and humans): commands, conventions
├── README.md                 Quick start
├── package.json              Root scripts (dev, check, test:e2e, services:up…) + workspaces
├── package-lock.json         Exact dependency versions (commit it)
├── tsconfig.base.json        Strict TypeScript settings shared by all packages
├── tsconfig.json             Type-checking for e2e/ and playwright.config.ts
├── eslint.config.js          Lint rules (TypeScript + React hooks)
├── .prettierrc.json/.prettierignore   Formatting
├── .editorconfig, .nvmrc     Editor settings; Node version (22)
├── .env.example              Every setting, documented. Copy to .env (never commit .env)
├── .gitignore                Ignores .env, builds, uploads (data/), test output…
├── docker-compose.dev.yml    Local Postgres + Mailpit (email catcher, UI on :8025)
├── playwright.config.ts      Browser (e2e) tests; starts API + web automatically
├── e2e/                      Browser tests (see §12)
│   ├── account.spec.ts       register → activate → login → settings → reset → delete
│   ├── admin.spec.ts         owner 2FA setup → task + images + updates → client view
│   ├── pricing.spec.ts       pricing buttons → checkout links
│   ├── helpers.ts            registerAndActivate, signIn, promote (CLI), grantPlan (DB)
│   └── mailpit.ts            reads emails sent during tests
├── docs/
│   ├── ARCHITECTURE.md       ← this file
│   └── PROJECT_STATUS.md     where we are, decisions, open questions, next steps
├── .github/
│   ├── workflows/ci.yml      On push/PR: format, lint, typecheck, tests, build, audit,
│   │                         database tests (Postgres service), secret scan (gitleaks)
│   └── dependabot.yml        Weekly dependency update PRs
├── .claude/
│   ├── agents/               Specialist Claude agents (security-reviewer, test-writer, component-builder)
│   └── skills/               Step-by-step workflows (resume, new endpoint, new page, DB change, verify)
├── apps/web/                 The React website + client portal + admin panel (§5)
├── apps/api/                 The Express API (§6)
└── packages/shared/          Code used by both web and api (§7)
```

---

## 5. The web app (`apps/web`)

### 5.1 Files at the root of `apps/web`

| File                                  | Purpose                                                                                                                                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                        | Scripts: `dev` (Vite dev server :5173), `build`, `typecheck`, `test`                                                                                                                                                            |
| `react-router.config.ts`              | `ssr: false` + **`prerender`** list: the public URLs turned into HTML at build time. **Add new public pages here.**                                                                                                             |
| `vite.config.ts`                      | React Router plugin; `envDir: '../../'` (one `.env` at the root; only `VITE_*` vars reach the browser); CSS-module class naming; `optimizeDeps` (pre-bundles the editor in dev); **dev proxy `/api` → `http://localhost:4000`** |
| `vitest.config.ts`, `vitest.setup.ts` | Unit tests in jsdom                                                                                                                                                                                                             |
| `tsconfig.json`                       | `~/*` → `app/*` path alias                                                                                                                                                                                                      |
| `public/`                             | Files served as-is: `favicon.svg`, `narua-logo.svg`                                                                                                                                                                             |

### 5.2 `app/` overview

```
app/
├── root.tsx          <html> shell: fonts, theme script (no dark-mode flash), <AuthProvider>, error page
├── routes.ts         THE list of every URL → which file renders it (and which guard wraps it)
├── routes/           One file per page (see 5.3)
├── components/       Reusable pieces (see 5.5)
├── content/          Editable copy: site name, nav links, pricing tiers, home/about text, legal .md
├── lib/              Non-visual helpers: API client, auth context, hooks, theme, formatting
└── styles/           Global CSS: tokens (colors/spacing), base reset, utilities, palette.ts
```

### 5.3 Routing (`app/routes.ts`): every URL

```
SiteLayout (Header + page + Footer)            components/layout/SiteLayout/SiteLayout.tsx
├── /                    routes/home.tsx            ┐
├── /about               routes/about.tsx           │ Public. PRE-RENDERED to HTML
├── /pricing             routes/pricing.tsx         │ (listed in react-router.config.ts)
├── /contact             routes/contact.tsx         │
├── /terms               routes/terms.tsx           │ renders content/legal/terms.md
├── /privacy             routes/privacy.tsx         ┘ renders content/legal/privacy.md
│
├── GuestOnly  (signed-in users are sent on to ?next= or their home)
│   ├── /login            routes/login.tsx    (+ 2FA code step for admins)
│   ├── /register         routes/register.tsx
│   └── /forgot-password  routes/forgot-password.tsx
│
├── /verify-email           routes/verify-email.tsx          ┐ links from emails;
├── /reset-password         routes/reset-password.tsx        │ work signed in or out
├── /confirm-email-change   routes/confirm-email-change.tsx  ┘
│
├── RequireAuth  (signed-out → /login?next=…)
│   ├── /dashboard        routes/dashboard.tsx      plans only, OR plan + projects + details
│   ├── /account          routes/account.tsx        profile, email, password, devices, data
│   ├── /plans            routes/plans.tsx          paid plans ("Continue subscription? Yes"); free trial hidden once used
│   ├── /subscribe        routes/subscribe.tsx      ?plan=&interval= → redirects to the Stripe Payment Link
│   ├── /billing/success  routes/billing-success.tsx  waits for the Stripe webhook
│   └── /projects/:id     routes/project.tsx        redirects to /dashboard?task=<id> (old links)
│
├── RequireAdmin  (admin/owner only; no 2FA yet → /admin/setup-2fa)
│   ├── /admin/setup-2fa  routes/admin/setup-2fa.tsx  QR code → code → recovery codes
│   └── AdminLayout (sidebar)                         components/admin/AdminLayout
│       ├── /admin                routes/admin/overview.tsx   stat cards
│       ├── /admin/users          routes/admin/users.tsx      search, filters, pages
│       ├── /admin/users/:id      routes/admin/user.tsx       details, tasks, actions
│       ├── /admin/tasks          routes/admin/tasks.tsx      all tasks by status
│       ├── /admin/tasks/:id      routes/admin/task.tsx       4 tabs: Client Task / Provide Update / History / Chat
│       ├── /admin/messages       routes/admin/messages.tsx   contact inbox
│       ├── /admin/analytics      routes/admin/analytics.tsx  who visits the public pages, from where, what they do
│       ├── /admin/audit          routes/admin/audit.tsx      who did what
│       └── /admin/team           routes/admin/team.tsx       owner only
│
└── *                    routes/not-found.tsx → 404 page (root ErrorBoundary)
```

**How a route file looks:** it default-exports a React component and usually a `meta` function
(`export const meta = () => pageMeta('Title')`, from `content/site.ts`) for `<title>` and description.

**Guards** (`components/auth/`):

| Guard          | Behaviour                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `RequireAuth`  | `loading` → spinner; not `authenticated` → `<Navigate to="/login?next=…">`                                              |
| `GuestOnly`    | already signed in → `<Navigate to={safeNext(next, homeFor(user))}>`. **This is also what moves people on after login.** |
| `RequireAdmin` | not signed in → login; client → `/dashboard`; admin without 2FA → `/admin/setup-2fa`                                    |
| `safeNext.ts`  | only allows internal redirects (`/x`), never `//evil.com` (open-redirect protection)                                    |
| `homeFor.ts`   | admins land on `/admin`, clients on `/dashboard`                                                                        |

### 5.4 State and data: `app/lib/`

| File              | What it does                                                                                                                                                                                                                                                                                 | Used by                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `api.ts`          | **The only way the web app talks to the server.** `api.get/post/put/patch/delete('/path')` → `fetch('/api/path')`, JSON in/out, throws `ApiError(status, message, fields, code)`. `uploadFiles()` uses XHR for upload progress.                                                              | everything                                         |
| `auth.tsx`        | `<AuthProvider>` + `useAuth()`. On load calls `GET /api/auth/me`. `status`: `loading` / `authenticated` / `twoFactor` (password OK, code needed) / `guest`. Exposes `user`, `setUser`, `setTwoFactorPending`, `refresh`, `logout(redirect)` (full page reload to wipe memory), `leave(url)`. | guards, header, pages                              |
| `useApiForm.ts`   | Standard form behaviour: read `FormData` → validate with a shared zod schema → call `onSubmit` → map API `fields` errors to inputs. Returns `{handleSubmit, pending, errors, formError, errorCode}`.                                                                                         | all forms                                          |
| `useApiData.ts`   | `const {data, error, loading, reload, setData} = useApiData<T>('/path')`: load JSON, re-load when the path changes.                                                                                                                                                                          | admin pages, projects                              |
| `useLinkToken.ts` | Reads `?token=` from an emailed link and removes it from the address bar. `useLinkAction(path)` POSTs it once (guards against React's double effects).                                                                                                                                       | verify-email, reset-password, confirm-email-change |
| `billing.ts`      | `useBillingSummary()`, `startCheckout(plan, interval)`, `openBillingPortal()`, `subscribeHref()`                                                                                                                                                                                             | dashboard, pricing, subscribe                      |
| `theme.ts`        | Inline `<head>` script: **light by default**, dark only if chosen. `toggleTheme()`, `subscribeToTheme()`                                                                                                                                                                                     | root, ThemeToggle                                  |
| `format.ts`       | `formatPrice(1900)` → `"$1.9k"`                                                                                                                                                                                                                                                              | pricing                                            |
| `userAgent.ts`    | `"Chrome on macOS"` for the devices list                                                                                                                                                                                                                                                     | SessionsList                                       |

### 5.5 Components: `app/components/`

`components/billing/SubscriptionPanel` is the collapsible subscription card at the top of the dashboard (collapsed by default except for free-trial users; collapsed = one summary line); it contains `TrialBanner` (free trial) or `PlanDetails` (paid plan).

`components/layout/UserMenu` is the header avatar dropdown (email, Account settings, Subscription or Admin panel, Log out) plus `UserMenuList` for the mobile menu; it reads the user from `useAuth()`.

**Convention:** one folder per component, `Name/Name.tsx` + `Name/Name.module.css` (scoped styles).
Colors, spacing and fonts always come from CSS variables in `styles/tokens.css`.

| Folder                          | Components                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Notes                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `ui/` (generic building blocks) | `Button`/`ButtonLink` (variants: primary, secondary, danger, dark, glass, inverse), `Container`, `Card`, `Alert`, `FormField` (label + input/textarea + hint + error), `PasswordField` (show/hide), `PhoneField` (all countries, compact "🇮🇳 +91" picker), `Checkbox`, `Loading`, `Pagination`, `StatusBadge`, `ProgressBar`, `Icon`, `SectionHeading`, `PageShell`, `Markdown` (legal pages), `RichTextEditor` (TipTap), `RichContent` (shows sanitized HTML), `ImageUploader` (drag & drop, many files, progress), `ImageGallery`, `Turnstile` (bot check widget) | No business logic          |
| `layout/`                       | `SiteLayout`, `Header` (nav, active-section highlight, mobile menu, Login/Dashboard/Admin button), `Footer`, `ThemeToggle`                                                                                                                                                                                                                                                                                                                                                                                                                                          |                            |
| `sections/`                     | Home-page sections: `Hero` (one smooth gradient background built from the 12 palette colors in `styles/palette.ts`), `Features` (glassy gradient cards), `HowItWorks`, `PricingTable` (monthly/yearly toggle; Pro card + buttons use the "rosewood" gradient), `ContactForm`                                                                                                                                                                                                                                                                                        | Copy comes from `content/` |
| `auth/`                         | `AuthCard` (centered card for sign-in pages), `RequireAuth`, `GuestOnly`, `RequireAdmin`, `safeNext`, `homeFor`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |                            |
| `account/`                      | `ProfileForm`, `ChangeEmailForm`, `ChangePasswordForm`, `SessionsList`, `DangerZone` (export/delete)                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `/account` page            |
| `billing/`                      | `ChoosePlan` (plans-only view with trial button), `PlanCard` (current plan / trial / manage billing)                                                                                                                                                                                                                                                                                                                                                                                                                                                                | dashboard                  |
| `projects/`                     | `TaskWorkspace` (two-column dashboard), `TaskPanel` (3 tabs), `TaskChat`, `Timeline` (updates, links, internal tag)                                                                                                                                                                                                                                                                                                                                                                                                                                                 | client + admin             |
| `admin/`                        | `AdminLayout` (sidebar + unread badge), `TaskStatusFields` (status, progress, due date), `UpdatesPanel` (post update with attachments/internal note + timeline), `TaskList` (table), `admin.module.css` (shared admin look)                                                                                                                                                                                                                                                                                                                                         | admin pages                |

### 5.6 Styles

- `styles/tokens.css`: **the only place raw colors/sizes are defined.** Brand + gray palettes,
  _semantic_ tokens (`--color-text`, `--color-surface`, …) and their dark-mode values under `:root.dark`.
- `styles/base.css`: reset and element defaults. `styles/utilities.css`: `.visually-hidden`.
- `styles/index.css`: imports the three above (imported once in `root.tsx`).
- `styles/palette.ts`: the hero's 12 **stripe colors** and named gradients `GLASS.slate`,
  `GLASS.rosewood`, `GLASS.peach` (with text colors). `palette.test.ts` fails if a combination drops
  below WCAG AA contrast (4.5:1).
- Dark mode = `class="dark"` on `<html>` (toggle in the header, remembered in `localStorage`).

### 5.7 Content you can edit without touching components

| What                                             | File                                                 |
| ------------------------------------------------ | ---------------------------------------------------- |
| Hero, features, how-it-works, contact intro      | `content/home.ts`                                    |
| About + contact page copy                        | `content/about.ts`                                   |
| Pricing tiers (monthly price; yearly = ×12 −10%) | `content/pricing.ts` (+ `YEARLY_DISCOUNT` in shared) |
| Nav and footer links                             | `content/navigation.ts`                              |
| Site name, email, logo, `pageMeta()`             | `content/site.ts`                                    |
| Terms / Privacy (fill the `[PLACEHOLDERS]`)      | `content/legal/terms.md`, `privacy.md`               |

---

## 6. The API (`apps/api`)

### 6.1 Files

```
apps/api/
├── package.json          dev (tsx watch), build (esbuild bundle → dist/server.js), test, test:db,
│                         db:generate, db:migrate, db:studio, admin:promote
├── drizzle.config.ts     Where the schema and migrations live (for drizzle-kit)
├── drizzle/              SQL migrations 0000…0004 (+ meta/ snapshots). Generated; never hand-edit applied ones
├── vitest.config.ts      Two test projects: "unit" and "db"
├── test/
│   ├── fakes.ts          createTestDeps(): in-memory DB, mailer, Stripe, Twilio, etc.
│   ├── db.ts             createDbTestDeps(): same but with the real test database
│   └── db.globalSetup.ts creates "narua_test" and runs migrations once per run
└── src/
    ├── server.ts         ENTRY POINT: loads env, creates DB pool + real dependencies,
    │                     createApp(), listen(), hourly cleanup, graceful shutdown
    ├── app.ts            COMPOSITION ROOT: builds every service and mounts every router
    ├── config/env.ts     Every env var validated with zod; refuses to start if wrong
    ├── logger.ts         pino logger that redacts passwords, tokens, cookies
    ├── db/
    │   ├── schema.ts     ALL tables (Drizzle). Change here → db:generate → db:migrate
    │   ├── client.ts     createDb(url) → { db (Drizzle), pool (pg) }
    │   └── errors.ts     isUniqueViolation(err) for Postgres error 23505
    ├── middleware/
    │   ├── errors.ts     HttpError class, 404 handler, last-resort error handler
    │   ├── validate.ts   validate(schema, input) → typed data, or 400 with per-field messages
    │   ├── rateLimit.ts  createRateLimit({windowMinutes, max, keyBy?, onlyFailures?}), emailKey
    │   └── sameOrigin.ts CSRF protection (foreign Origin → 403; non-JSON body → 415)
    ├── lib/              Small, framework-free helpers (each has a test)
    │   ├── crypto.ts       hmac(), randomToken() (256-bit), hashToken() (SHA-256)
    │   ├── password.ts     argon2id hasher + verifyAgainstDummy (timing-safe "no such user")
    │   ├── encryption.ts   AES-256-GCM for secrets stored in the DB (2FA secrets)
    │   ├── totp.ts         authenticator codes (create secret + QR, verify with replay protection)
    │   ├── sanitize.ts     rich-text HTML allow-list (no scripts, safe links only)
    │   ├── imageStore.ts   sharp: validate, strip metadata, resize, WebP + thumbnail, save to disk
    │   ├── mailer.ts       Mailer interface + SMTP implementation (nodemailer)
    │   ├── emailTemplate.ts renderEmail({heading, paragraphs, button, note}) → {html, text}
    │   ├── html.ts         escapeHtml(), singleLine() (header-injection safe)
    │   └── turnstile.ts    Cloudflare Turnstile server-side verification
    ├── scripts/promote.ts  CLI: make an activated account owner/admin
    └── modules/            One folder per feature (see 6.3)
```

### 6.2 How a request flows through Express (`app.ts`, in order)

```
request
  │ 1 helmet()                    security headers (CSP, HSTS, nosniff, …)
  │ 2 pinoHttp()                  request log (secrets redacted)
  │ 3 /api/billing/webhook        Stripe webhooks: RAW body (signature check), BEFORE json parser
  │ 4 express.json(100kb)         parse JSON bodies
  │ 5 cookieParser()              read the session cookie
  │ 6 sameOriginOnly(APP_URL)     CSRF guard on POST/PUT/PATCH/DELETE
  │ 7 Cache-Control: no-store     API responses are never cached
  │ 8 session.load                cookie → sessions table → users table →
  │                                 req.auth = {user, session}          (fully signed in)
  │                                 or req.pendingTwoFactor = {…}       (password OK, 2FA code pending)
  │ 9 routers:
  │     /api/health    /api/contact    /api/auth     /api/account
  │     /api/projects  /api/files      /api/admin    /api/billing
  │10 notFound → 404 JSON
  ▼11 errorHandler → HttpError → {error, fields?, code?}; anything else → 500 (logged, not leaked)
```

**Dependency injection** (`AppDeps` in `app.ts`): `server.ts` passes the real implementations;
tests pass fakes. This is why tests never need a real SMTP server, Stripe, or Twilio.

```ts
createApp({
  env,
  logger,
  mailer, // SMTP (Mailpit locally, Resend in production)
  captcha, // Turnstile
  hasher, // argon2id
  billingGateway, // Stripe, or null when not configured (billing disabled)
  smsProvider, // Twilio, or null (texts are logged instead)
  imageStore, // disk storage for task images
  repositories: { contact, users, sessions, tokens, billing, sms, recovery, admin, tasks },
});
```

### 6.3 Modules (features): what calls what

Pattern: **`*.routes.ts`** (HTTP: parse params, call service, send JSON) → **`*.service.ts`**
(rules, validation via shared zod, emails, audit) → **`*.repository.ts`** (SQL via Drizzle).

| Module                                           | Files                                                                                                                                        | Responsibilities                                                                                                                                                                                                          |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `analytics`                                      | `analytics.routes/service/repository`, `analytics.lib.ts`, `geoip.ts`                                                                        | Counts public page views and marketing events (no IP stored), location via the offline DB-IP database, dashboard SQL, daily roll-up and purge. `conversionTracker` middleware records contact / sign-up / trial successes |
| `health`                                         | `health.routes.ts`                                                                                                                           | `GET /api/health` → `{status:"ok"}` (uptime checks)                                                                                                                                                                       |
| `POST /api/analytics/view` · `/leave` · `/event` | 🌐                                                                                                                                           | website beacons (answer 204, no cookie; rate limit 90/min/IP). Public pages only, never counted for staff / DNT / GPC                                                                                                     |
| `GET /api/log/config` · `POST /api/log`          | 🌐                                                                                                                                           | browser activity for the debug log (events batch ≤ 50; no-op unless `CLIENT_LOG` is on)                                                                                                                                   |
| `contact`                                        | `routes`, `service`, `repository`, `contact.email.ts`                                                                                        | Validate → honeypot → Turnstile → **save first** → email the inbox (Reply-To = visitor)                                                                                                                                   |
| `users`                                          | `users.repository.ts`                                                                                                                        | All reads/writes of `users` (find, create, verify, password, email, phone, 2FA fields, Stripe customer, delete)                                                                                                           |
| `auth`                                           | `auth.routes/service/emails`, `session.ts`, `sessions.repository`, `emailTokens.repository`, `recoveryCodes.repository`, `twoFactor.service` | Register, activate, login, logout, me, forgot/reset password, confirm email change, 2FA verify. `session.ts` = cookie + `load` middleware + `requireAuth` + `authOf(req)`                                                 |
| `account`                                        | `account.routes/service`                                                                                                                     | Signed-in user: profile, change password/email, sessions, 2FA setup, export, delete (blocked while a subscription renews)                                                                                                 |
| `billing`                                        | `billing.routes/service/repository/emails`, `stripe.gateway.ts`                                                                              | Checkout links (trial link for first-time Pro), Customer Portal, **webhooks**, `summary()`, access rule, `requireSubscription` middleware                                                                                 |
| `notifications`                                  | `notifier.ts`                                                                                                                                | `notify.user(user, email, sms?)`, `notify.owner(email, sms?)`: never throws                                                                                                                                               |
| `sms`                                            | `sms.service.ts`, `sms.repository.ts`                                                                                                        | Twilio REST + **monthly budget cap**; logs instead of sending if Twilio isn't configured                                                                                                                                  |
| `tasks`                                          | `tasks.service/repository/emails`, `projects.routes.ts`                                                                                      | Tasks CRUD, rich text (sanitized), images (imageStore), updates timeline + client emails. `projects.routes.ts` = client API `/api/projects` and image files `/api/files`                                                  |
| `admin`                                          | `admin.routes/service/repository`, `admin.guards.ts`                                                                                         | Stats, users (list/filter/detail/actions), contact inbox, audit log, admin team. Guards: `requireAdmin` (role + 2FA), `requireOwner`                                                                                      |
| `maintenance`                                    | `cleanup.ts`                                                                                                                                 | Hourly: delete expired sessions, used/expired email links, never-activated accounts (>7 days)                                                                                                                             |

### 6.4 Every API endpoint

Auth column: 🌐 public · 🔑 signed in · 💳 signed in **+ plan or trial** (admins exempt) · 🛡 admin (+2FA) · 👑 owner.

| Method & path                                                                                             | Auth             | Purpose                                                                                                                                |
| --------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                                                                                         | 🌐               | liveness                                                                                                                               |
| `POST /api/contact`                                                                                       | 🌐               | contact form = call request: name, email, phone, country, time zone, preferred date/time (future, ≤ 1 year), message (5 / 15 min / IP) |
| `POST /api/auth/register`                                                                                 | 🌐               | create account (5 / hour / IP)                                                                                                         |
| `POST /api/auth/verify-email`                                                                             | 🌐               | `{token}` → activate                                                                                                                   |
| `POST /api/auth/resend-verification`                                                                      | 🌐               | `{email}` (always 200)                                                                                                                 |
| `POST /api/auth/login`                                                                                    | 🌐               | `{email,password,remember}` → `{user}` or `{user:null, twoFactorRequired:true}`                                                        |
| `POST /api/auth/2fa/verify`                                                                               | pending          | `{code}` → completes admin sign-in                                                                                                     |
| `POST /api/auth/logout`                                                                                   | 🔑               | ends session                                                                                                                           |
| `GET /api/auth/me`                                                                                        | 🌐               | `{user, twoFactorRequired}` (user = null when signed out)                                                                              |
| `POST /api/auth/forgot-password`                                                                          | 🌐               | `{email}` (always 200)                                                                                                                 |
| `POST /api/auth/reset-password`                                                                           | 🌐               | `{token,password}` → signs out everywhere                                                                                              |
| `POST /api/auth/confirm-email-change`                                                                     | 🌐               | `{token}`                                                                                                                              |
| `GET /api/account`                                                                                        | 🔑               | current user                                                                                                                           |
| `PATCH /api/account/profile`                                                                              | 🔑               | `{phoneCountry, phone}`                                                                                                                |
| `POST /api/account/change-password`                                                                       | 🔑               | `{currentPassword,newPassword}` (signs out other devices)                                                                              |
| `POST /api/account/change-email`                                                                          | 🔑               | `{newEmail,password}` → confirmation link to the new address                                                                           |
| `GET /api/account/sessions` · `POST …/sessions/revoke-others` · `DELETE …/sessions/:id`                   | 🔑               | devices                                                                                                                                |
| `GET /api/account/2fa` · `POST …/2fa/setup` · `POST …/2fa/enable` · `POST …/2fa/recovery-codes`           | 🔑 (admins)      | authenticator app                                                                                                                      |
| `GET /api/account/export`                                                                                 | 🔑               | download my data (JSON)                                                                                                                |
| `DELETE /api/account`                                                                                     | 🔑               | `{password}` → delete account                                                                                                          |
| `GET /api/billing/summary`                                                                                | 🔑               | plan, access, trial, payment problems                                                                                                  |
| `POST /api/billing/checkout`                                                                              | 🔑               | `{plan,interval}` → `{url}` (Stripe Payment Link)                                                                                      |
| `POST /api/billing/portal`                                                                                | 🔑               | → `{url}` (Stripe Customer Portal)                                                                                                     |
| `POST /api/billing/cancel`                                                                                | 🔑               | cancels at the end of the period → `{ok}`                                                                                              |
| `POST /api/trial/start`                                                                                   | 🔑               | starts the in-app 7-day free trial (once per account) → `{billing}`                                                                    |
| `POST /api/trial/cancel`                                                                                  | 🔑               | ends the free trial now → `{billing}`                                                                                                  |
| `POST /api/billing/webhook`                                                                               | Stripe signature | Stripe → us                                                                                                                            |
| `GET /api/projects` · `GET /api/projects/:id`                                                             | 💳               | client's tasks (no internal notes)                                                                                                     |
| `GET /api/files/task-images/:id/:variant`                                                                 | 💳               | `full` or `thumb` WebP (task owner or admin)                                                                                           |
| `GET /api/admin/stats`                                                                                    | 🛡                | overview numbers                                                                                                                       |
| `GET /api/admin/users?q=&filter=&page=` · `GET /api/admin/users/:id`                                      | 🛡                | users                                                                                                                                  |
| `POST /api/admin/users/:id/{disable,enable,sign-out,resend-verification}` · `DELETE /api/admin/users/:id` | 🛡                | user actions (only the owner may act on admins)                                                                                        |
| `GET /api/admin/tasks` · `GET/DELETE /api/admin/tasks/:id`                                                | 🛡                | tasks written by clients (no create/edit of their text)                                                                                |
| `PATCH /api/admin/tasks/:id/status`                                                                       | 🛡                | status, progress, due date only; Done emails the client                                                                                |
| `POST /api/admin/tasks/:id/updates` (JSON, or multipart with `attachments`)                               | 🛡                | timeline entry with optional files; all files checked + scanned first, else nothing posted; emails the client unless internal          |
| `GET /api/admin/tasks/:id/messages/unread` · `POST …/messages/seen`                                       | 🛡                | new client messages for the chat tab badge; mark them seen                                                                             |
| `POST /api/projects`                                                                                      | 💳               | client creates a task (project name, type, priority, summary, details) → `{project:{id}}`                                              |
| `POST /api/projects/:id/attachments` (multipart `attachments`)                                            | 💳               | images + PDF/Office/text/ZIP on the client's own task → `{images, files, rejected}`                                                    |
| `GET /api/projects/:id/messages` (`?after=`) · `POST …/messages`                                          | 💳               | client's chat on their own task (read-only once Done)                                                                                  |
| `POST /api/projects/:id/close`                                                                            | 💳               | the client marks their own task Done (finished or cancelled); emails the team                                                          |
| `GET /api/admin/tasks/:id/messages` · `POST …/messages`                                                   | 🛡                | the team's side of the same chat                                                                                                       |
| `GET /api/files/task-files/:id`                                                                           | 💳               | download a non-image attachment (task owner or admin)                                                                                  |
| `GET /api/admin/messages?archived=&page=` · `PATCH /api/admin/messages/:id`                               | 🛡                | contact inbox                                                                                                                          |
| `GET /api/admin/analytics?range=&tz=`                                                                     | 🛡                | the Analytics dashboard (one JSON report; range today/7d/30d/90d/12m, days cut in the admin's time zone `tz`)                          |
| `GET /api/admin/audit?page=`                                                                              | 🛡                | audit log                                                                                                                              |
| `GET/POST /api/admin/admins` · `DELETE /api/admin/admins/:id` · `POST …/:id/reset-2fa`                    | 👑               | admin team                                                                                                                             |

**Error format (always):**

```json
{
  "error": "Please check the highlighted fields.",
  "fields": { "email": "Please enter a valid email address" },
  "code": "EMAIL_NOT_VERIFIED"
}
```

`fields` and `code` are optional. Codes: `EMAIL_NOT_VERIFIED`, `TWO_FACTOR_REQUIRED`,
`TWO_FACTOR_SETUP_REQUIRED`, `SUBSCRIPTION_REQUIRED`.

---

## 7. The shared package (`packages/shared`)

Imported as `@narua/shared` by both apps (TypeScript source, no build step).

| File                 | Contents                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemas/contact.ts` | `contactSchema` (form), `contactRequestSchema` (+ honeypot `website`, `turnstileToken`)                                                        |
| `schemas/auth.ts`    | `TERMS_VERSION`, password rules (12–128 chars), `emailSchema`, `registerSchema` (adds `phoneE164`), `loginSchema`, reset/change/delete schemas |
| `schemas/tasks.ts`   | `TASK_STATUSES` + labels, `IMAGE_LIMITS`, `taskSchema`, `createTaskSchema`, `taskUpdateSchema` (http(s) links only)                            |
| `schemas/admin.ts`   | `twoFactorCodeSchema` (6 digits or `abcd-efgh`), `userListQuerySchema`, `addAdminSchema`                                                       |
| `phone.ts`           | `listCountries()` (every country + flag + calling code), `toE164()`, `formatPhone()`, `formatNational()`                                       |
| `billing.ts`         | Plans, `PRICE_LOOKUP_KEYS` (`pro_monthly`…), `TRIAL_DAYS = 7`, **`hasPaidAccess()`** (the access rule), `checkoutSchema`, `BillingSummary`     |
| `pricing.ts`         | `YEARLY_DISCOUNT = 0.1`, `yearlyPrice()`                                                                                                       |
| `types.ts`           | `PublicUser`, `PublicSession`, `UserRole`, `isAdminRole()`, `ApiErrorCode`                                                                     |
| `admin-types.ts`     | `TaskSummary`, `TaskDetail`, `PublicTaskImage/Update`, `AdminUserRow/Detail`, `Paginated<T>`, `AdminStats`, `AuditEntry`, `TwoFactorSetup`     |

**Example of shared validation in action:** `registerSchema` runs in the browser in
`routes/register.tsx` (via `useApiForm`) for instant errors, and again in
`auth.service.ts → register()` via `validate(registerSchema, req.body)`. Same rules, same messages.

---

## 8. The database

PostgreSQL, accessed only through Drizzle in `*.repository.ts` files. Schema: `apps/api/src/db/schema.ts`.

```
users ─┬─< sessions             (login sessions; token stored hashed)
       ├─< email_tokens         (activation / reset / email-change links; hashed, single-use)
       ├─< recovery_codes       (2FA backup codes; hashed)
       ├─< subscriptions        (copy of Stripe subscriptions; amount_cents + currency)
       ├─1 free_trials          (in-app 7-day trial: starts/ends, deactivate_at, email flags)
       └─< tasks ─┬─< task_messages (task chat; plain text)
                  ├─< task_images   (files on disk in UPLOAD_DIR/tasks/<taskId>/)
                  ├─< task_files    (PDF/Office/text/ZIP; on disk in UPLOAD_DIR/tasks/<taskId>/files/<id>; `update_id` set = attached to an admin update, null = the client's own; same on task_images)
                  └─< task_updates  (timeline; internal = admins only)
free_trials        (one row per account that started the in-app free trial)
contact_messages   (website contact form; read/archived for the admin inbox)
audit_log          (admin actions; actor kept even if their account is deleted)
stripe_events      (Stripe event IDs already handled; makes webhooks idempotent)
sms_messages       (every text sent/skipped; enforces the monthly SMS budget)
page_views         (site analytics: one row per view of a public page; daily-rotating visitor hash, no IP, no cookie)
analytics_events   (button clicks, contact sent, accounts created, trials started; first-touch source + country)
analytics_daily    (day × dimension × value totals; what remains after old page_views are deleted; no personal data)
```

Deleting a user **cascades** to their sessions, tokens, recovery codes, subscriptions rows, tasks,
images rows and updates (image files are removed from disk by the service).

| Table           | Important columns                                                                                                                                                                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`         | `email` (unique, lowercase), `phone_country`, `phone_e164` (unique), `password_hash` (argon2id), `role` (client/admin/owner), `email_verified_at`, `terms_version`, `disabled_at`, `stripe_customer_id`, `totp_secret_encrypted`, `totp_enabled_at`, `totp_last_step` |
| `sessions`      | `token_hash`, `remember`, `two_factor_verified`, `expires_at`, `last_seen_at`, `user_agent`, `ip_hash`                                                                                                                                                                |
| `email_tokens`  | `token_hash`, `purpose` (verify_email / reset_password / change_email), `new_email`, `expires_at`, `used_at`                                                                                                                                                          |
| `subscriptions` | `stripe_subscription_id`, `plan` (pro/enterprise), `interval`, `status`, `cancel_at_period_end`, `current_period_end`, `trial_end`, `first_paid_at`                                                                                                                   |
| `tasks`         | `user_id` (client), `title`, `description`, `content_html` (sanitized), `status`, `progress`, `due_date`, `completed_at`, `created_by`                                                                                                                                |
| `task_images`   | `task_id`, `original_name`, `width`, `height`, `size_bytes`, `sort_order`                                                                                                                                                                                             |
| `task_updates`  | `task_id`, `author_id`, `body`, `links` (JSON), `internal`                                                                                                                                                                                                            |

**Migrations:** edit `schema.ts` → `npm run db:generate -w @narua/api` (writes `drizzle/000N_*.sql`)
→ review the SQL → `npm run db:migrate -w @narua/api`. Existing migrations: `0000_contact_messages`,
`0001_auth`, `0002_billing`, `0003_admin`, `0004_trials`, … `0012_site_analytics`.

---

## 9. End-to-end flows

Each flow lists the files involved in order. Paths are relative to the repo root.

### 9.1 Contact form (visitor → your inbox)

```
ContactForm.tsx ──validate(contactSchema)──▶ Turnstile widget gives a token
   │ the picker's local time becomes a UTC moment; the browser's IANA time zone is read
   │ api.post('/contact', {name,email,phoneCountry,phone,country,timeZone,preferredAt,message,
   │                       website:"",turnstileToken})
   ▼
contact.routes.ts (rate limit 5/15min) → contact.service.submit()
   1 validate(contactRequestSchema)          → 400 + fields if invalid
   2 honeypot "website" filled? → pretend success, do nothing (bots)
   3 captcha.verify(token, ip)               → 400 if it fails
   4 contact.repository.create({..., ipHash: hmac(APP_SECRET, ip)})   ← saved FIRST
   5 mailer.send(contactNotification(...)) to CONTACT_INBOX, Reply-To = visitor
      subject "New call request from <name>"; body: phone, country NAME, preferred time in the
      visitor's own zone + the same moment in UTC
   6 markEmailSent(id)   (if sending failed: logged; admin inbox shows "email failed")
   ▼
201 {"ok":true} → "Thanks for reaching out!"
```

### 9.2 Register and activate

```http
POST /api/auth/register
{"email":"Ada@Example.com","phoneCountry":"IN","phone":"98765 43210",
 "password":"correct horse battery","acceptTerms":true}
→ 201 {"ok":true}
```

`auth.service.register()`:

1. `validate(registerSchema)`: email lowercased; phone → `+919876543210` via `toE164`.
2. Password rules (8+ characters, one capital letter, one number) are part of `registerSchema`.
3. Email already exists? Verified → send "you already have an account"; unverified → resend
   activation. **Same 201 response either way** (no account enumeration).
4. Phone taken → 409 `{fields:{phone:…}}` (deliberate trade-off; rate-limited).
5. `users.create({..., passwordHash: argon2id, termsVersion})` → `issueToken('verify_email')`:
   random token, **SHA-256 stored**, 24h expiry → email with `APP_URL/verify-email?token=…`.

Activation: `verify-email.tsx` → `useLinkAction('/auth/verify-email')` → token removed from URL →
`POST {token}` → `tokens.consume()` (**one atomic UPDATE**: unused + unexpired + right purpose) →
`markEmailVerified` → welcome email → "Account activated, sign in".

### 9.3 Sign in, sessions, "remember me"

```http
POST /api/auth/login   {"email":"ada@example.com","password":"…","remember":true}
→ 200 {"user":{"id":"…","email":"ada@example.com","role":"client","twoFactorEnabled":false,…}}
Set-Cookie: __Host-narua_session=<random>; HttpOnly; Secure; SameSite=Lax; Path=/; Expires=<+400 days>
```

- `authenticate()`: unknown email still runs a dummy argon2 verify (equal timing). Same message for
  wrong email/password. Disabled → 403. Not activated → 403 `EMAIL_NOT_VERIFIED`.
- Rate limits: 20/15 min per IP, **5 failures/15 min per email** (lockout).
- `session.start()`: new token; DB stores `sha256(token)`. `remember` → 400-day cookie + sliding
  expiry; otherwise a browser-session cookie (server forgets after 7 idle days).
- Every later request: `session.load` → find session by hash → check expiry → load user (not
  disabled, verified) → refresh `last_seen_at`/expiry at most hourly → `req.auth`.
- Web: `login.tsx` calls `setUser(user)` → `GuestOnly` redirects to `?next=` or `/dashboard`.
- Logout: `POST /api/auth/logout` → session row deleted → **full page reload** to `/login`.

### 9.4 Forgot / reset password

`/forgot-password` → `POST {email}` (always 200; emails only real accounts) → link (1 h) →
`/reset-password?token=…` → `POST {token,password}` → consume token → new hash →
**all sessions deleted** → "password changed" email → `/login?notice=reset`.

### 9.5 Account changes

- **Email change:** `POST /account/change-email {newEmail,password}` → link to the new address +
  warning to the old → `/confirm-email-change?token=…` → email updated.
- **Delete account:** `DELETE /api/account {password}` → refused (409) while a subscription
  renews → otherwise cascade delete → goodbye email → `/login?notice=deleted`.

### 9.6 Subscribing and the 7-day trial (Stripe Payment Links)

```
Pricing "Subscribe to Pro"  ─▶ /subscribe?plan=pro&interval=month   (RequireAuth: sign in first)
   dashboard plan card (or subscribe.tsx) → POST /api/billing/checkout {plan:"pro",interval:"month"}
   billing.service.checkoutUrl():
      already renewing? → 409 (use Manage billing)
      first-time Pro?   → STRIPE_LINK_PRO_MONTHLY_TRIAL, else STRIPE_LINK_PRO_MONTHLY
      → https://buy.stripe.com/…?client_reference_id=<userId>&prefilled_email=<email>
   window.location.replace → Stripe checkout (card collected) → redirect to /billing/success
   billing-success.tsx polls GET /api/billing/summary until hasAccess (max 30 s), then goes to /dashboard

Stripe ─▶ POST /api/billing/webhook  (raw body, Stripe-Signature verified)
   already in stripe_events? → ignore (idempotent)
   checkout.session.completed → match user (client_reference_id, else email)
        → users.stripe_customer_id → sync(subscriptionId): RE-READ from Stripe API
          (status, period end, trial end, price lookup key → plan/interval) → upsert
        → paid on the spot? markFirstPaid → email "trial started" / "plan active" + owner email
   customer.subscription.trial_will_end → reminder email 3 days before
   invoice.paid (amount > 0)            → markFirstPaid
   customer.subscription.updated/deleted → sync → "cancellation scheduled" / "ended" emails
   invoice.payment_failed               → see 9.7
   → INSERT stripe_events(id)
```

**Access rule** (`hasPaidAccess` in shared `billing.ts`), used by the dashboard, the
`requireSubscription` middleware and the admin SQL:

- period not over AND (`active` OR `trialing` OR (`past_due` AND has paid before))

Without access, the dashboard shows only `ChoosePlan`, and `/api/projects` + `/api/files` return
`403 SUBSCRIPTION_REQUIRED`.

### 9.6b The in-app free trial and deactivation

```
Free card ─▶ TrialDialog (From = now, To = now + 7 days) ─ Confirm ─▶ POST /api/trial/start
   trial.service.start(): refuse if a free_trials row exists or the user ever subscribed (409)
      → free_trials {endsAt = now+7d, deactivateAt = endsAt + 3 months}; email "trial started"
   billing.summary(): status "free_trial", hasAccess true (requireSubscription lets them in)
   Dashboard: TrialBanner (plan, expiry, "Continue subscription?")
      Yes → /plans (paid cards; trial hidden)       No → POST /api/trial/cancel:
      endsAt = now, deactivateAt = now + 3 months, email "trial ended"

Hourly (server.ts → app.locals.runTrialMaintenance = trial.service.runMaintenance):
   ended trials, not yet emailed        → "trial ended" email (skipped if they subscribed)
   deactivateAt within 7 days, not warned → warning email
   deactivateAt passed, never subscribed  → users.disabled_at + disabled_reason='trial_expired',
                                            sessions deleted, "deactivated" email. NOTHING deleted.
Admin → Users → Activate account → users.disabled_* cleared, free_trials.deactivate_at = now + 3 months.
```

### 9.6c A client creates a task with attachments

```
Dashboard "Add Task" → /projects/new   (editor starts with TASK_TEMPLATE_HTML)
   submit → clientTaskSchema (browser) → POST /api/projects {title, taskType, priority, description, contentHtml}
      → tasks.service.createForClient: validate again, sanitize HTML, status "requested", email owner, audit
   then, per batch of 10 files → POST /api/projects/:id/attachments (multipart "attachments")
      tasks.service.addAttachmentsForClient: owner check → for each file:
         image extension  → imageStore.save (sharp re-encode) → task_images
         other allowed    → checkAttachment (first bytes vs extension) → ClamAV scan (virusScan.ts)
                            clean → imageStore.saveFile → task_files; infected / encrypted → refused;
                            scanner down → 503, nothing stored
         anything else    → listed in "rejected"
   → /projects/:id   (type + priority badges, Attachments card with download links)
Download: GET /api/files/task-files/:id → owner/admin only → attachment + nosniff
```

### 9.7 Cancelling and failed payments

- **Cancel** (Stripe portal) → `subscription.updated` with `cancel_at_period_end` → access until
  the period ends → `subscription.deleted` → back to plans-only.
- **Failed renewal** (customer paid before) → status `past_due` → **access continues** while Stripe
  retries → email + SMS to the customer **and** the owner (`OWNER_PHONE`).
- **Failed first charge after the trial** (`first_paid_at` null) → access stops at once → "trial
  ended: payment failed" email + SMS.
- **SMS budget:** `sms.service` allows `SMS_MONTHLY_BUDGET_USD / SMS_COST_PER_MESSAGE_USD` texts per
  month (default 100). Beyond that, texts are skipped (emails still go) and the owner gets one alert.

### 9.8 Client dashboard: tasks, tabs and chat

```
dashboard.tsx → useBillingSummary() → hasAccess? → <TaskWorkspace> → GET /api/projects
   → requireAuth → requireSubscription → tasks.listForClient(user) → [{id,title,description,status,priority,…}]
   left: search + sort (lib/taskList.ts, in the browser) · Add Task disabled while any task is not Done
   right: <TaskPanel> → GET /api/projects/:id   (task.userId must equal user.id, else 404)
      tab Details        read-only fields, contentHtml (sanitized), attachments, images
      tab Narua Response status/progress/due + public updates (internal notes never sent)
      tab Chat           GET /api/projects/:id/messages (?after=<last time>) on open, when the WebSocket says
                         'task-message' and every 5 s as fallback (60 s while the socket is up); POST to send;
                         WebSocket /api/ws: subscribe {taskId} -> 'task-message' / 'typing' signals (modules/realtime)
POST /api/projects → 409 if the client has any task that is not Done (one task at a time)
POST /api/projects/:id/close → status Done, progress 100, completed_at, audit, email owner + admins
Chat post (client or team): task must not be Done → saved → email to the other side if none sent
   in the last 15 minutes for this task (owner + admins, or the client)
<img src="/api/files/task-images/<id>/thumb"> → owner/admin check → WebP, Cache-Control: private
```

### 9.9 Owner/admin sign-in with two-factor (TOTP)

```
First time: npm run admin:promote -w @narua/api -- you@example.com owner
Sign in → homeFor → /admin → RequireAdmin → no 2FA → /admin/setup-2fa
   POST /api/account/2fa/setup  → secret (AES-256-GCM encrypted in users) + QR code
   POST /api/account/2fa/enable {code} → verify (±30 s) → totp_enabled_at, totp_last_step
        → 10 recovery codes shown ONCE (stored hashed)
Later sign-ins:
   POST /api/auth/login → {user:null, twoFactorRequired:true}   session is "pending"
   login.tsx shows "Enter your code" → POST /api/auth/2fa/verify {code}
        → TOTP (a code is never accepted twice) or a recovery code (single use)
        → sessions.two_factor_verified = true → {user}
   Pending sessions can't access anything else. 5 wrong codes / 15 min → 429.
```

### 9.10 Admin works on a client's task

```
Tasks list → /admin/tasks/:id → GET /api/admin/tasks/:id  → {…, files, images, updates (+ their attachments), chatUnread}
tabs (AdminTaskView): opens on "Client Task"
  Client Task        TaskRequirement: read-only fields, attachments (download), images (full-size + Download)
  Provide Update     UpdatesPanel → POST /api/admin/tasks/:id/updates
                        JSON {body, links, internal}                      (no files)
                        multipart: body, links (JSON text), internal, attachments×≤10
                          → tasks.service.addUpdate: validate → screenAttachments (images re-encoded by sharp;
                            others: first-bytes check + ClamAV) → any refused? discard + 400, nothing posted
                          → task_updates row → commitAttachments(update_id) → not internal? email the client
                     TaskStatusFields → PATCH /api/admin/tasks/:id/status {status, progress, dueDate}
                          → completed_at set when Done → "Done: …" email
  Chat with client  TaskChat; badge = chatUnread (GET …/messages/unread when the WebSocket signals a message (poll 5 s as fallback) while another tab is open);
                    opening the tab → POST …/messages/seen (tasks.chat_team_seen_at)
Client side: updates + their attachments appear under "Narua Response"; attachments of INTERNAL notes are
refused to clients (findImage/findFile join the update's `internal` flag).
Every step → audit_log.
```

---

### 9.11 The activity log

```
every request     requestLog middleware (app.ts) → "[http] METHOD /path status ms user ip" on finish
every action      routers receive traced('<file>.ts', service): each method call → one line with safe args, ms,
                  FAILED + status/error (+ stack for crashes); polling calls only in debug
browser           ClientLogger (SiteLayout) → clientLog.ts: navigate/click/submit/api/error events, batched every 2 s
                  → POST /api/log (only when GET /api/log/config says enabled) → "[browser] …  src=… page=…"
outside world     loggedMailer / loggedSms / loggedScanner wrap the dependencies in createApp; the Stripe gateway is
                  traced; trial maintenance, clean-up and webhook handling write their own lines; server.ts logs
                  start/stop, uncaught crashes and (debug) SQL
file              createFileSink: narua-YYYY-MM-DD.log (UTC); on the first write of a new day it opens the new file
                  and deletes every narua-*.log except today's and yesterday's; stops at 50 MB; never throws
```

### 9.12 Site analytics (who visits the public pages)

```
browser   PageviewTracker (SiteLayout) → lib/analytics.ts: on each public page (/, /about, /pricing, /contact, /terms,
          /privacy) sends POST /api/analytics/view {viewId, path, referrer + utm_* (first page of a visit only), language,
          time zone, window width, light/dark} with navigator.sendBeacon; on leaving POST /leave {viewId, seconds visible};
          a click on a link to /#contact, /contact, /register or /subscribe sends POST /event {cta_click, label}.
          Nothing is sent for private pages, Do-Not-Track / Global Privacy Control, or the opt-out on the Privacy page.
server    conversionTracker (app.ts, after session.load) → when POST /api/contact, /api/auth/register or /api/trial/start
          succeeds → recordEvent(contact_submitted | signup_completed | trial_started).
          analytics.service: staff (admin/owner session) and DNT/GPC are skipped; visitorHash = HMAC(APP_SECRET, UTC day |
          IP | user agent) → same person, same day = same hash, never across days; session = same hash within 30 minutes
          (is_entry = first view); user agent → browser/OS/device (bowser) and crawlers (isbot) are flagged is_bot;
          IP → country / state / city from the offline DB-IP City Lite file (geoip.ts, maxmind) and then dropped;
          referrer → channel (Google, LinkedIn, … or host; utm_* win); events copy the first-touch source/country of
          that visitor-day from page_views (attributionFor).
store     page_views, analytics_events (raw, kept ANALYTICS_RETENTION_MONTHS = 14); the hourly clean-up (cleanup.ts)
          rolls older rows into analytics_daily and deletes them.
admin     GET /api/admin/analytics (requireAdmin) → routes/admin/analytics.tsx: totals vs the previous period, trend
          chart (TrendChart), top pages (entries/exits), sources, countries/states/cities (cities only with ≥ 5
          visitors), campaigns, devices/browsers/systems/languages, weekday/hour charts, conversions, live visitors.
location  GEOIP_DB_PATH (/data/geoip volume in Docker): downloaded at start-up and refreshed monthly by server.ts
          (production default; `npm run geoip:update -w @narua/api` locally). Missing file → "Unknown", dashboard says so.
```

---

## 10. Security model

**Activity log:** secrets are redacted by key name, free text is logged as length only, nothing typed into a field leaves the browser; emails and IPs are logged in full (owner decision) and kept 2 days; files are 0600 and not served; browser events are accepted only where `CLIENT_LOG` is on, rate-limited and size-limited.

**Uploaded files:** images are re-encoded (sharp); every other attachment is checked against its extension by content, scanned by ClamAV (free, in the `clamav` container, fail-closed when unreachable) and only then stored without an extension under `UPLOAD_DIR/tasks/<id>/files/`; downloads are owner/admin only, `Content-Disposition: attachment`, `nosniff`. ClamAV catches known malware, not everything: keep its container running so the database updates.

| Threat                                   | Defence                                                                                                 | Where                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Stolen database                          | Passwords argon2id; session/email/recovery tokens stored as SHA-256; 2FA secrets AES-256-GCM            | `lib/password.ts`, `lib/crypto.ts`, `lib/encryption.ts` |
| Session theft by script (XSS)            | httpOnly cookie; rich text sanitized on save; React escapes output; `helmet` headers                    | `session.ts`, `lib/sanitize.ts`                         |
| CSRF (forged requests)                   | SameSite=Lax cookie + `sameOriginOnly` (Origin check, JSON-only bodies, multipart only same-origin)     | `middleware/sameOrigin.ts`                              |
| Password guessing                        | Rate limits per IP and per email; 8+ characters with a capital letter and a number                      | `auth.routes.ts`, `schemas/auth.ts`                     |
| Account enumeration                      | Identical responses + equal timing for unknown emails                                                   | `auth.service.ts`                                       |
| Admin takeover                           | Mandatory TOTP 2FA, replay protection, recovery codes, owner-only team management, audit log            | `twoFactor.service.ts`, `admin.guards.ts`               |
| Forged Stripe webhooks / double delivery | Signature verification on the raw body; `stripe_events` idempotency; always re-read from the Stripe API | `billing.service.ts`                                    |
| Access without paying                    | Access only from webhooks (never the success page); `requireSubscription` on the API                    | `billing.routes.ts`                                     |
| Malicious uploads                        | Real-format detection, decompression-bomb limit, re-encoding, metadata stripping, private serving       | `lib/imageStore.ts`, `projects.routes.ts`               |
| Open redirects                           | `safeNext()`                                                                                            | `components/auth/safeNext.ts`                           |
| Email header injection / HTML injection  | `singleLine()`, `escapeHtml()`                                                                          | `lib/html.ts`                                           |
| Leaking secrets in logs                  | pino redaction; secrets only in `.env` (git-ignored)                                                    | `logger.ts`                                             |
| Misconfigured production                 | zod env validation refuses dev keys/missing secrets when `NODE_ENV=production`                          | `config/env.ts`                                         |

---

## 11. Configuration

All settings live in `.env` at the repo root (template: `.env.example`), validated by
`apps/api/src/config/env.ts`. Blank values count as "not set".

| Group         | Variables                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core          | `NODE_ENV`, `API_PORT` (4000), `APP_URL` (used in email links + CSRF origin), `LOG_LEVEL`                                                                             |
| Secrets       | `APP_SECRET` (≥32 chars; HMACs), `ENCRYPTION_KEY` (32-byte base64; **never change once in use**)                                                                      |
| Database      | `DATABASE_URL`                                                                                                                                                        |
| Email         | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `CONTACT_INBOX`                                                                       |
| Bot check     | `TURNSTILE_SECRET` (API), `VITE_TURNSTILE_SITE_KEY` (browser)                                                                                                         |
| Owner alerts  | `OWNER_EMAIL`, `OWNER_PHONE`                                                                                                                                          |
| Activity log  | `ACTION_LOG` (off/actions/debug), `LOG_DIR`, `CLIENT_LOG` (on/off)                                                                                                    |
| ClamAV        | `CLAMAV_HOST` (required in production), `CLAMAV_PORT` (3310)                                                                                                          |
| Stripe        | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_LINK_PRO_MONTHLY/YEARLY`, `STRIPE_LINK_ENTERPRISE_MONTHLY/YEARLY`, `STRIPE_LINK_PRO_MONTHLY_TRIAL/YEARLY_TRIAL` |
| SMS           | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `SMS_MONTHLY_BUDGET_USD`, `SMS_COST_PER_MESSAGE_USD`                                                 |
| Analytics     | `GEOIP_DB_PATH`, `GEOIP_AUTO_UPDATE` (default on in production), `ANALYTICS_RETENTION_MONTHS` (14)                                                                    |
| Admin/uploads | `UPLOAD_DIR`, `MAX_ADMINS`                                                                                                                                            |

Without Stripe keys, billing is simply **disabled** (dashboard says "Paid plans are coming soon").
Without Twilio keys, texts are **logged** instead of sent. Locally, emails go to **Mailpit**
(http://localhost:8025).

---

## 12. Testing

| Kind               | Command                         | What / where                                                                                                                            |
| ------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Unit (fast, no DB) | `npm test`                      | `*.test.ts(x)` next to code. API tests use `test/fakes.ts` (in-memory DB, fake Stripe that uses **real** signature checks, fake Twilio) |
| Database           | `npm run test:db -w @narua/api` | `*.db.test.ts` against real Postgres `narua_test` (auto-created + migrated; tables emptied before each test)                            |
| Browser (e2e)      | `npm run test:e2e`              | Playwright with your installed Chrome; starts API + web; reads emails from Mailpit                                                      |
| Pre-commit check   | `npm run check`                 | lint + typecheck + unit tests + build (run `npm run format` first)                                                                      |

CI (`.github/workflows/ci.yml`) runs format check, lint, typecheck, unit tests, build, production
dependency audit, **database tests** (with a Postgres service) and a secret scan.

**Current counts:** 112 unit tests, 14 database tests, 3 browser journeys.

---

## 13. Developer workflows

### Run locally

```bash
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
npm install
cp .env.example .env            # first time only
npm run services:up             # Postgres + Mailpit (Docker)
npm run db:migrate -w @narua/api
npm run dev                     # web http://localhost:5173 · api http://localhost:4000
```

Become owner: register in the browser → activate (Mailpit) →
`npm run admin:promote -w @narua/api -- you@example.com owner` → sign in → set up 2FA.

### Add a public page

1. `apps/web/app/routes/my-page.tsx` (default export + `meta`).
2. Register it in `apps/web/app/routes.ts` inside `SiteLayout`.
3. Add the path to `prerender` in `apps/web/react-router.config.ts`.
4. Copy in `apps/web/app/content/`, components in `components/…` with a `.module.css`.

### Add an API endpoint

1. zod schema in `packages/shared/src/schemas/…` (export from `index.ts`).
2. Repository method (SQL) → service function (rules; `validate()`; `HttpError` for expected failures).
3. Route in the module's `*.routes.ts` (add `requireAuth` / `requireAdmin` / rate limit as needed).
4. If it's a new module: create it in `app.ts` and mount it (before `notFound`).
5. Tests: unit (fakes) or `*.db.test.ts` for SQL-heavy code. Then `npm run check`.

### Change the database

Edit `schema.ts` → `db:generate` → read the SQL → `db:migrate` → update the repository + the
in-memory fake in `test/fakes.ts` (TypeScript will tell you what's missing).

### Add an email

Write it next to the feature (`*.emails.ts`) with `renderEmail()`; send via `notify.user/owner`
(never throws) or the module's `send()`.

### Claude Code helpers (in `.claude/`)

- Skills: `resume` (pick up where we left off), `new-api-endpoint`, `new-web-page`, `db-change`, `verify-all`, `free-trial-and-deactivation`, `stripe-sandbox-setup`, `local-manual-test`, `document-feature`, `task-fields-and-attachments`.
- Agents: `security-reviewer`, `test-writer`, `component-builder`.

---

## 14. Glossary

| Term              | Meaning                                                                        |
| ----------------- | ------------------------------------------------------------------------------ |
| **E.164**         | International phone format, e.g. `+919876543210`                               |
| **TOTP / 2FA**    | 6-digit code from an authenticator app, changes every 30 s                     |
| **Recovery code** | One-time backup code (`abcd-efgh`) if the phone is lost                        |
| **Payment Link**  | A Stripe-hosted checkout URL (`buy.stripe.com/…`)                              |
| **Webhook**       | Stripe calling our API when something happens (payment, cancellation…)         |
| **Lookup key**    | Name given to a Stripe Price (`pro_monthly`…) so we know which plan was bought |
| **Pre-rendering** | Generating HTML for public pages at build time (SEO, speed)                    |
| **Hydration**     | React taking over a pre-rendered page in the browser                           |
| **Honeypot**      | Hidden form field only bots fill in                                            |
| **Idempotent**    | Handling the same event twice has the same effect as once                      |
| **CSRF**          | A malicious site making your browser send requests to ours                     |
| **Sanitize**      | Removing dangerous HTML (scripts, event handlers) from user content            |

### WebSocket (live chat and typing)

`GET /api/ws` (upgrade) handled in `apps/api/src/modules/realtime/realtime.ts`, not by Express routers. Handshake: `Origin` must equal `APP_URL`'s origin, the session cookie must be a fully signed-in session (`session.authenticate`). Messages (JSON, max 1 KB): browser -> `subscribe|unsubscribe|typing {taskId}`; server -> `ready`, `subscribed`, `task-message {taskId}`, `typing {taskId, side}`, `error`. A task's room accepts its owning client and any admin (`tasks.chatSideFor`); typing goes to the other side only (max 1 per second per task). Limits: 5 sockets per user, 10 tasks per socket, 40 messages per 10 s, ping every 30 s, session re-check every 5 min. The web side is `apps/web/app/lib/realtime.ts`; polling remains the fallback.
