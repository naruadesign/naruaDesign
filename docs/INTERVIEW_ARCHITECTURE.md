# Architecture in plain words (interview guide)

> Written for: the owner, preparing for a backend / platform engineering interview. Every statement below is true of this repository today (Narua Design: a subscription web app with a client dashboard, an admin panel, Stripe billing and analytics). Where the project does **not** use a technology (microservices, NoSQL, Kubernetes), the guide says so plainly and explains how the design maps to it. That honesty is deliberate: interviewers probe, and "here is what I built, here is why, here is how it would change" is a stronger answer than a stretched claim.

---

## 1. The 60-second pitch

> "It is a full-stack TypeScript application. A React front end is served as static files by Caddy. A Node.js 22 / Express 5 REST API sits behind it and talks to PostgreSQL through Drizzle ORM. It integrates with Stripe for subscriptions, Resend for email, Twilio for SMS, Cloudflare Turnstile for bot protection and ClamAV for virus scanning. Everything runs as Docker containers on one Hetzner server, built and deployed by a GitHub Actions pipeline with a manual approval gate for production. I designed it as a **modular monolith**: clear module boundaries, dependency injection and a shared validation package, so it could be split into services later without a rewrite."

**The application in numbers**

| What                                 | Number                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| Backend source (non-test TypeScript) | about 8,200 lines, 14 modules, 70 route handlers                                      |
| Front end (React 19, TypeScript)     | about 8,500 lines                                                                     |
| Database                             | PostgreSQL 17, 18 tables, 13 migrations                                               |
| Automated tests                      | 152 API unit, 47 web unit, 38 shared, 49 database (real Postgres), 7 browser journeys |
| Containers in production             | 5 (web/Caddy, API, Postgres, ClamAV, one-off migrate)                                 |
| Pipeline                             | 3 parallel check jobs, image build, gated production deploy                           |

---

## 2. What the job ad says vs what this project has

| Topic                               | In this project                                                                                                                     | Honest summary                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Node.js and TypeScript backend      | Express 5, strict TypeScript, zod, Drizzle, esbuild bundle                                                                          | **Yes, the core of the project**                    |
| REST API design and integrations    | 70 route handlers, consistent errors, 6 external integrations                                                                       | **Yes**                                             |
| Microservices / distributed systems | One deployable (modular monolith); distributed-systems problems still appear (webhooks, idempotency, retries, eventual consistency) | **Monolith by choice**; I can explain the split     |
| SQL and NoSQL                       | PostgreSQL with SQL migrations; JSONB columns for flexible data; **no separate NoSQL store**                                        | **SQL yes; NoSQL no**, I know where it would fit    |
| Cloud-native architecture           | 12-factor config, stateless API, health checks, immutable images, managed third-party services; but a **single VM**                 | **Cloud-native design, not cloud-scale operations** |
| Docker / Kubernetes                 | Multi-stage Dockerfile, Compose stack with health checks and ordering; **no Kubernetes**                                            | **Docker yes; Kubernetes mapped on paper**          |
| CI/CD and production deployments    | GitHub Actions: tests, DB tests, secret scan, multi-arch images, GHCR, SSH rollout, approval gate, rollback, backups                | **Yes**                                             |

---

## 3. The whole system on one page

```
                         INTERNET
                            │  HTTPS (Let's Encrypt certificate, automatic)
                            ▼
   ┌──────────────────────────────────────────────────────────────────────────────┐
   │ HETZNER SERVER (Ubuntu, Docker Compose, firewall: 22 / 80 / 443)             │
   │                                                                              │
   │  ┌────────────────┐   /api/*   ┌───────────────────┐        ┌─────────────┐  │
   │  │ web            │ ─────────► │ api               │ ─────► │ postgres 17 │  │
   │  │ Caddy          │            │ Node 22 + Express │  SQL   │ (volume)    │  │
   │  │ • HTTPS, HSTS  │            │ • REST, sessions  │        └─────────────┘  │
   │  │ • static React │            │ • validation, DI  │        ┌─────────────┐  │
   │  │   build (/srv) │            │ • background jobs │ ─────► │ clamav      │  │
   │  │ • CSP, gzip/br │            └──┬─────┬─────┬────┘ scan   │ (virus scan)│  │
   │  └────────────────┘               │     │     │             └─────────────┘  │
   │   only container with             │     │     │   ┌──────────────┐           │
   │   published ports                 │     │     │   │ migrate      │ runs once │
   │                                   │     │     │   │ (DB changes) │ per deploy│
   └───────────────────────────────────┼─────┼─────┼───┴──────────────┴───────────┘
                                       │     │     │
                  ┌────────────────────┘     │     └───────────────────┐
                  ▼                          ▼                         ▼
          ┌───────────────┐        ┌──────────────────┐       ┌─────────────────┐
          │ Stripe        │        │ Resend (SMTP)    │       │ Twilio (SMS)    │
          │ payments,     │        │ Turnstile (bot   │       │ DB-IP (offline  │
          │ webhooks ──┐  │        │ check)           │       │ geo file)       │
          └────────────│──┘        └──────────────────┘       └─────────────────┘
                       └──► POST /api/billing/webhook  (signed, comes back in)

   Build and deploy:  GitHub ──► Actions (test, scan, build) ──► ghcr.io images ──► SSH ──► server
```

**One sentence per box.** Caddy serves the website and forwards `/api`. The API holds all business rules. Postgres holds all data. ClamAV scans uploads. `migrate` upgrades the database schema before the API starts. Everything else is a managed service that I call over HTTPS.

---

## 4. Node.js and TypeScript backend

### 4.1 The layers (the one idea to remember)

```
HTTP request
   │
   ▼
Middleware chain  ── helmet, request log, JSON parser (100 kB), cookies, CSRF origin check, session loader
   │
   ▼
ROUTE      only HTTP: read input, call the service, send the response
   │
   ▼
SERVICE    the business rules, throws HttpError for expected failures
   │
   ▼
REPOSITORY only SQL (Drizzle). The only layer that touches the database.
   │
   ▼
PostgreSQL
```

**Example: the contact form**, in three small files.

```ts
// contact.routes.ts : HTTP only
router.post('/', createRateLimit({ windowMinutes: 15, max: 5 }), async (req, res) => {
  await service.submit(req.body, req.ip)
  res.status(201).json({ ok: true })
})

// contact.service.ts : the rules
const { website, turnstileToken, ...data } = validate(contactRequestSchema, input)  // zod
if (website) return                                   // honeypot: bots fill the hidden field
if (!(await captcha.verify(turnstileToken, ip)))      // Cloudflare Turnstile
  throw new HttpError(400, 'Verification failed. Please try again.')
const { id } = await repository.create({ ...data })   // SAVE FIRST: the message is never lost
try { await mailer.send(...) } catch { logger.error(...) }   // email failure does not fail the request

// contact.repository.ts : SQL only
await db.insert(contactMessages).values(message).returning({ id: contactMessages.id })
```

**Why this matters in an interview:** it shows separation of concerns, validation at the edge, failure handling ("save first, email second") and a testable design.

### 4.2 Patterns used

| Pattern                               | Where                                                                                                                                                          | Benefit                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Dependency injection**              | `createApp(deps)` takes an `AppDeps` object (mailer, captcha, Stripe gateway, repositories…); `server.ts` passes real ones                                     | Tests pass in-memory fakes: no SMTP, no network, no database, 152 tests in a few seconds |
| **One validation schema, used twice** | `packages/shared` (zod) is imported by the React forms (instant feedback) and the API (enforcement)                                                            | The two can never disagree                                                               |
| **Typed error model**                 | `throw new HttpError(409, 'message', fields?, code?)`; one `errorHandler` turns it into JSON; unknown errors become a generic 500 and are logged, never leaked | Consistent responses, no stack traces to clients                                         |
| **Environment validated at start-up** | `config/env.ts` (zod): the process refuses to start with a missing secret, a development default in production, or a malformed Stripe link                     | Misconfiguration fails fast, in the deploy, not in front of a customer                   |
| **Proxy-based tracing**               | `traced('tasks.service.ts', service, log)` wraps a service so every call is logged (method, safe args, time, failure) without changing the service             | Observability without clutter; secrets redacted by key name                              |
| **Monorepo with workspaces**          | `apps/api`, `apps/web`, `packages/shared`                                                                                                                      | One install, shared types, one CI                                                        |
| **Bundled build**                     | `esbuild` produces a single minified file per entry point (`server.js`, `migrate.js`, `promote.js`)                                                            | Small image, fast start                                                                  |

### 4.3 Request pipeline order (and why the order matters)

1. `helmet` (security headers), request logging.
2. **Stripe webhook route first**, with the raw body: signature verification needs the exact bytes. If the JSON parser ran first, verification would fail.
3. `express.json({ limit: '100kb' })`, cookie parser.
4. **`sameOriginOnly`** (CSRF defence): rejects a foreign `Origin` on POST/PUT/PATCH/DELETE and non-JSON bodies.
5. `Cache-Control: no-store` for every API answer.
6. Session loader → routers → `notFound` → `errorHandler`.

---

## 5. REST API design and integrations

### 5.1 Design rules followed

| Rule                            | Example                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nouns and HTTP verbs            | `GET /api/projects/:id/messages`, `POST /api/projects`, `PATCH /api/admin/tasks/:id/status`                                                                                                                                                                                                                                  |
| Meaningful status codes         | `201` created, `204` beacon accepted (no body), `400` validation (with per-field messages), `401` not signed in, `403` wrong role, `404` not found **or not yours** (do not reveal that it exists), `409` conflict (a client may have only one open task), `415` non-JSON body, `429` rate limited, `503` virus scanner down |
| Predictable error body          | `{ "error": "…", "fields": { "email": "…" }, "code": "SUBSCRIPTION_REQUIRED" }`; the front end switches on `code`, not on text                                                                                                                                                                                               |
| Authentication                  | Random 256-bit token in an `httpOnly`, `SameSite=Lax` cookie; only its SHA-256 is stored in the database; "remember me" = 400-day sliding session                                                                                                                                                                            |
| Authorisation as layered guards | `requireAuth` → `requireSubscription` (paid or trial) → `requireAdmin` (role **and** 2FA) → `requireOwner`                                                                                                                                                                                                                   |
| Protection against abuse        | Per-route rate limits (login 5 failures / 15 min, sign-up 5 / hour, contact 5 / 15 min), per IP **and** per email                                                                                                                                                                                                            |
| No account enumeration          | Register / forgot-password answer identically whether or not the email exists                                                                                                                                                                                                                                                |
| Same-origin API                 | The browser only calls `/api` on its own origin: no CORS surface, cookies stay first-party                                                                                                                                                                                                                                   |
| Honest gap                      | **No versioning** (`/v1`) and **no OpenAPI file**: the only client is our own web app, so it was not needed. For public or partner use I would add both.                                                                                                                                                                     |

### 5.2 Integrations (and the pattern behind each)

| Service                  | What for                       | Pattern                                                                                                                                                                          |
| ------------------------ | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stripe**               | Subscriptions                  | Payment Links out; **signed webhooks** back in; the handler **re-reads the subscription from the Stripe API** instead of trusting the event, so out-of-order events are harmless |
| **Resend** (SMTP)        | Account and notification email | Behind a `Mailer` interface; every send is logged (recipient and subject only); failure never loses the data                                                                     |
| **Twilio**               | SMS on failed payments         | REST call; a **monthly budget cap** enforced from the `sms_messages` table                                                                                                       |
| **Cloudflare Turnstile** | Bot check on public forms      | Server-side token verification behind a `CaptchaVerifier` interface                                                                                                              |
| **ClamAV**               | Virus scan of uploads          | Network protocol (`INSTREAM`); **fail closed**: scanner down = upload refused with 503                                                                                           |
| **DB-IP** (offline file) | Visitor country/state          | Looked up in memory, no third party sees visitor IPs                                                                                                                             |
| **Let's Encrypt**        | HTTPS certificates             | Automatic through Caddy                                                                                                                                                          |

**The integration pattern in one line:** every outside system sits behind a small interface (`BillingGateway`, `Mailer`, `CaptchaVerifier`, `VirusScanner`), is injected, and has a fake for tests. The business code never imports an SDK directly.

### 5.3 Example: a payment, end to end

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant A as API
    participant S as Stripe
    participant D as PostgreSQL
    B->>A: POST /api/billing/checkout {plan, interval}
    A-->>B: 200 {url: Payment Link + client_reference_id}
    B->>S: pays on buy.stripe.com
    S-->>B: redirect to /billing/success
    S->>A: POST /api/billing/webhook (signed)
    A->>A: verify signature on the raw body
    A->>D: already processed this event id? (stripe_events)
    A->>S: re-read the subscription (source of truth)
    A->>D: save subscription, mark event processed
    loop every 2 s, up to 30 s
        B->>A: GET /api/billing/summary
        A-->>B: hasAccess false... then true
    end
    B->>B: go to /dashboard
```

Three things to point out: **access is granted only by the webhook** (the success page grants nothing; anyone can type that URL); **idempotency** (Stripe may deliver an event twice, so processed event ids are stored); and **eventual consistency** (the page polls until the webhook has landed).

---

## 6. Microservices and distributed systems

### 6.1 What this project is: a modular monolith

```
   ONE deployable API
   ┌────────────────────────────────────────────────────────────────────────┐
   │ auth │ account │ billing │ trial │ tasks │ admin │ contact │ analytics │ ...  14 modules
   │      each module: routes → service → repository, talks to the others    │
   │      only through service interfaces (never another module's tables)    │
   └─────────────────────────────────┬──────────────────────────────────────┘
                                     ▼
                              ONE PostgreSQL
```

**Why not microservices here (the answer to give):** one small team, one deployable, one transaction boundary, shared users and billing data. Splitting would add network calls, distributed transactions, per-service pipelines and monitoring for no benefit at this size. I kept the **boundaries** so that a split stays possible.

### 6.2 If it had to be split: where I would cut first

```
                 ┌─────────────┐        ┌──────────────────────────────┐
  Browser ─────► │ API gateway │ ─────► │ Core service (users, tasks,  │
                 │ (Caddy /    │        │ admin, trial)  ── own DB     │
                 │  ingress)   │        └──────────────────────────────┘
                 └──────┬──────┘        ┌──────────────────────────────┐
                        ├─────────────► │ Billing service ── own DB    │ ◄── Stripe webhooks
                        │               └───────────────┬──────────────┘
                        │                               │ events: subscription.changed
                        │                               ▼
                        │               ┌──────────────────────────────┐
                        └─────────────► │ Analytics service ── own DB  │ ◄── page-view beacons
                                        └──────────────────────────────┘
                 plus a message broker (queue) for events and for emails / SMS / virus scans
```

| Candidate                      | Why it is a natural first split                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| **Analytics**                  | Write-heavy, no shared transactions with the rest, can tolerate loss and lag, scales differently |
| **Billing**                    | Isolates the Stripe webhook and money logic; has a clear event contract ("subscription changed") |
| **Notifications** (email, SMS) | Fire-and-forget work that belongs on a queue                                                     |
| **File scanning**              | CPU and memory heavy (ClamAV): already its own container                                         |

### 6.3 Distributed-systems problems that already exist in this app

| Problem                                                  | How it is handled here                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **At-least-once delivery** (Stripe sends an event twice) | Idempotency table `stripe_events` (event id is the primary key)                                                                |
| **Out-of-order events**                                  | Handlers re-read the current state from Stripe, not the event payload                                                          |
| **Eventual consistency**                                 | The `/billing/success` page polls the API until the webhook has been processed                                                 |
| **Partial failure**                                      | "Save first, notify second": the contact message is stored even if the email fails; flagged `email_sent = false`               |
| **Fail-open vs fail-closed**                             | Bot check and statistics fail open (never block a visitor); the virus scanner fails **closed** (never store an unscanned file) |
| **Duplicates caused by users**                           | A new Stripe subscription cancels older live ones for the same person; checkout is refused (409) if one already exists         |
| **Backpressure and abuse**                               | Rate limits, body size limits, a cap of 50 attachments per task, a monthly SMS budget                                          |
| **Background work**                                      | An hourly in-process job (expired sessions, trial emails, deactivation, analytics roll-up)                                     |

### 6.4 Honest limits (say these before they ask)

- The hourly job and the **rate limiter are in memory**. With **two API instances** the jobs would run twice and limits would be per instance. The fix: a database advisory lock (or a queue worker) for jobs and Redis for the rate-limit counters.
- Emails are sent inside the request (after the data is saved). The robust version is a **transactional outbox**: write "send this email" to a table in the same transaction, and a worker sends it with retries.
- The chat uses **polling every 5 seconds**, not WebSockets: simpler, enough at this scale, and works behind any proxy.

---

## 7. SQL and NoSQL databases

### 7.1 The data model (core tables)

```mermaid
erDiagram
    users ||--o{ sessions : "logs in"
    users ||--o{ email_tokens : "activation / reset links"
    users ||--o{ subscriptions : "pays"
    users ||--o| free_trials : "tries"
    users ||--o{ tasks : "requests work"
    tasks ||--o{ task_messages : "chat"
    tasks ||--o{ task_updates : "team timeline"
    tasks ||--o{ task_images : "pictures"
    tasks ||--o{ task_files : "documents"
    users ||--o{ audit_log : "admin actions"
```

18 tables in total: the others are `contact_messages`, `recovery_codes`, `stripe_events`, `sms_messages`, `page_views`, `analytics_events`, `analytics_daily` (old page views are rolled up into daily totals after 14 months), and so on.

### 7.2 What PostgreSQL features are used (each is an interview talking point)

| Feature                                        | Where                                                                                                                        | Why                                                        |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| **Migrations as versioned SQL files**          | `apps/api/drizzle/0000…0012` (generated from the schema, reviewed, applied by a one-off `migrate` container at every deploy) | Repeatable schema changes; never edit an applied migration |
| **Constraints do the policing**                | unique `email`, unique `phone_e164`, foreign keys with `ON DELETE CASCADE`, enums for status and role                        | The database refuses bad data even if the code has a bug   |
| **Indexes for the real queries**               | `page_views (visitor_hash, created_at)`, `audit_log (created_at)`, …                                                         | The analytics "who is in a visit" lookup stays fast        |
| **Transactions**                               | Rolling old analytics rows into daily totals and deleting them happens in one transaction                                    | Never lose data half-way                                   |
| **Hashed secrets only**                        | Session tokens and email links are stored as SHA-256, passwords as argon2id                                                  | A database leak does not leak working credentials          |
| **Idempotency table**                          | `stripe_events`                                                                                                              | Safe webhook retries                                       |
| **CTEs, window functions, `FILTER`, `HAVING`** | The analytics report                                                                                                         | One round trip per panel, computed in the database         |
| **JSONB columns**                              | `task_updates.links` (list of `{label, url}`), `audit_log.details`                                                           | Flexible, rarely queried structure without a new table     |

**Example: "exit pages" with a window function** (the last page of each visit):

```sql
with v as (
  select path, visitor_hash, is_entry,
         row_number() over (partition by session_id order by created_at desc) as rn
  from page_views
  where is_bot = false and created_at >= $from and created_at < $to
)
select path,
       count(*)                                  as views,
       count(distinct visitor_hash)              as visitors,
       count(*) filter (where is_entry)          as entries,
       count(*) filter (where rn = 1)            as exits
from v group by path order by views desc limit 20;
```

**How it is tested:** SQL-heavy features have `*.db.test.ts` files that run against a **real Postgres** (a service container in CI); everything else uses in-memory fakes. 49 database tests.

### 7.3 NoSQL: not used, and where it would fit

I did not use a NoSQL database, and I would say so. The honest reasoning:

| Need                                                    | Used here                   | When I would add a NoSQL / non-relational store                                                     |
| ------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------- |
| Users, subscriptions, tasks (relational, transactional) | PostgreSQL                  | Never: this is exactly what SQL is for                                                              |
| Flexible small structures                               | JSONB inside Postgres       | A document store only if documents became large, deeply nested and queried on their own             |
| Sessions and rate-limit counters                        | Postgres table / in memory  | **Redis** (fast, expiring keys) once there are several API instances                                |
| Very high-volume page-view events                       | Postgres + 14-month roll-up | A column or time-series store (ClickHouse, TimescaleDB) if traffic reached millions of events a day |
| File attachments                                        | Files on a Docker volume    | **Object storage** (S3 compatible) when moving to several servers                                   |

**One-line answer:** "I choose the store from the access pattern: relational and transactional means Postgres, ephemeral and hot means Redis, huge append-only events mean a columnar store, blobs mean object storage."

---

## 8. Cloud-native architecture

### 8.1 The twelve-factor checklist (mapped to this repo)

| Principle                                  | How the project follows it                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Config in the environment**              | Every setting is an environment variable, validated by zod at start-up; secrets only in `prod.env` on the server and GitHub secrets, never in the repository (a secret scanner enforces it) |
| **Stateless processes**                    | The API keeps nothing in memory that matters: sessions are in PostgreSQL, uploads on a volume. Any API container can serve any request                                                      |
| **Backing services as attached resources** | Postgres, ClamAV, SMTP, Stripe are addressed by URL or host name from the environment                                                                                                       |
| **Build, release, run separated**          | GitHub builds an **immutable image** tagged with the commit (`sha-1a2b3c4d5e6f`); the server only pulls and runs it                                                                         |
| **Disposability**                          | `SIGTERM` finishes in-flight requests and closes the database pool; containers restart automatically                                                                                        |
| **Dev/prod parity**                        | `npm run prod:local` runs the exact production images on the developer's Mac                                                                                                                |
| **Logs as streams**                        | Structured JSON (pino) to stdout, collected by Docker; plus a plain-text daily activity log file                                                                                            |
| **Admin tasks as one-off processes**       | `migrate` and `promote` (make an owner) run from the same image as one-off commands                                                                                                         |
| **Health and readiness**                   | `/api/health`; Docker health checks; `depends_on: service_healthy` ordering                                                                                                                 |

### 8.2 What is managed by someone else (the cloud-native habit of not running everything yourself)

TLS certificates (Let's Encrypt via Caddy), payments (Stripe), email (Resend), SMS (Twilio), bot protection (Cloudflare Turnstile), container registry (GitHub Packages, `ghcr.io`), build machines (GitHub-hosted runners).

### 8.3 Honest limits and the scaling path

| Today                                  | Limit                                      | Next step                                                            |
| -------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------- |
| One virtual machine                    | A single point of failure, no auto-scaling | A second API instance behind a load balancer                         |
| Postgres in a container on the same VM | Backups depend on my script                | **Managed PostgreSQL** (point-in-time recovery, replicas)            |
| Uploads on a local volume              | Cannot be shared by several servers        | Object storage (S3 compatible)                                       |
| In-memory rate limits and jobs         | Per instance                               | Redis + a job lock or queue                                          |
| Logs to files and Docker               | No search, no alerts                       | Central logging, metrics, tracing (OpenTelemetry), an uptime monitor |

**The principle to state:** "the application is built so that these upgrades are configuration and infrastructure changes, not rewrites: the API is stateless, configuration is external, and the database and storage are behind interfaces."

---

## 9. Docker and Kubernetes

### 9.1 The images (one Dockerfile, two images)

```
FROM node:22-slim AS base
 ├─ deps        npm ci (all dependencies, build tools included)
 │   ├─ api-build   compiles + minifies the API with esbuild
 │   └─ web-build   builds the React app, pre-compresses (brotli + gzip), writes the CSP
 ├─ api-deps    npm ci --omit=dev      ← only production dependencies
 │
 ├─ api  (final)   node:22-slim, NODE_ENV=production, NON-ROOT user "node",
 │                 HEALTHCHECK on /api/health, CMD node dist/server.js
 └─ web  (final)   caddy:2-alpine + the static files + Caddyfile + CSP
```

**Why multi-stage:** the final images contain no compilers, no dev dependencies and no source; they start fast and have a small attack surface. The API runs as a **non-root** user.

### 9.2 The Compose stack (the "orchestration" I actually run)

```
   postgres ──healthy──►  migrate (one-off: applies SQL migrations, exits 0)
                              │ service_completed_successfully
                              ▼
                             api ──started──►  web (Caddy, the only published ports)

   clamav starts alongside. The API does not wait for it: until it is ready,
   uploads are refused (fail closed) instead of blocking the whole application.
```

| Compose feature                                                              | Used for                                                        |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `healthcheck` + `depends_on: condition: service_healthy`                     | The API never starts before the database is ready               |
| A one-off `migrate` service with `service_completed_successfully`            | **Schema changes run once, before the new API starts**          |
| Named volumes (`pgdata`, `uploads`, `logs`, `geoip`, `clamdb`, `caddy_data`) | Data survives container replacement                             |
| Only `web` publishes ports                                                   | Postgres, API and ClamAV are unreachable from outside           |
| Override files (`docker-compose.staging.yml`, `…production.yml`)             | The password gate and the `www` redirect are add-ons, not forks |

### 9.3 Kubernetes: not used; this is how it would map

I would not claim Kubernetes experience from this project. I **can** show how the same design translates, which proves I understand the concepts:

| Compose today     | Kubernetes equivalent                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `api` service     | `Deployment` (3 replicas), `Service`, `HorizontalPodAutoscaler`; readiness and liveness probes use `/api/health` |
| `web` (Caddy)     | `Deployment` serving static files (or a CDN), behind an **Ingress** with cert-manager for TLS                    |
| `migrate` one-off | A `Job`, or a Helm pre-upgrade hook, or an `initContainer`                                                       |
| `postgres`        | A **managed** database (RDS / Cloud SQL), not a `StatefulSet`, unless there is a strong reason                   |
| `clamav`          | `Deployment` + `Service` (it needs about 2 GB of memory: set requests and limits)                                |
| `prod.env`        | `ConfigMap` (non-secret) and `Secret` (credentials), ideally from a secret manager                               |
| Volumes           | `PersistentVolumeClaim` for ClamAV's database; object storage for uploads                                        |
| Deploy over SSH   | A rolling update (`maxUnavailable: 0`) or Argo CD / Flux (GitOps)                                                |
| Health checks     | `readinessProbe` (traffic) and `livenessProbe` (restart)                                                         |
| Resource planning | `requests` and `limits` per container; `PodDisruptionBudget`                                                     |

**What would change in the code:** nothing, except moving in-memory state out (rate limits, jobs) and uploads to object storage. That is the point of the stateless design.

---

## 10. CI/CD and production deployments

### 10.1 The pipeline

```mermaid
flowchart TD
    dev([Developer pushes to main]) --> ci
    subgraph ci [CI: three jobs in parallel]
        a[Lint, types, unit tests, build, npm audit]
        b[Database tests on a real Postgres]
        c[Secret scan: gitleaks]
    end
    ci --> img[Build API image: amd64 + arm64<br/>tag sha-commit, push to ghcr.io]
    img --> st{DEPLOY_STAGING on?}
    st -- yes --> stg[Deploy staging]
    st -- no --> gate
    stg --> gate{{Manual approval<br/>production environment}}
    gate --> web[Build web image<br/>with the production public key]
    web --> roll[SSH: copy compose files,<br/>docker compose pull + up -d,<br/>prune old images]
    roll --> mig[migrate container runs first,<br/>then api, then web]
    mig --> chk([Verify by hand: health URL, container status])
```

### 10.2 What each stage protects against

| Stage                                    | Catches                                       |
| ---------------------------------------- | --------------------------------------------- |
| Lint, typecheck, unit tests              | Logic and type errors                         |
| Database tests (real Postgres)           | SQL mistakes, migration problems              |
| `npm audit --omit=dev`                   | Known vulnerabilities in shipped dependencies |
| **gitleaks secret scan**                 | A key or password committed by accident       |
| Multi-architecture build (amd64 + arm64) | "Works on my Mac, fails on the server"        |
| **Environment approval**                 | An unreviewed change reaching customers       |
| `migrate` before `api`                   | New code starting against an old schema       |

### 10.3 Production practices in place

| Practice                                            | Detail                                                                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Immutable, traceable releases**                   | Image tag = commit; `docker compose ps` shows exactly which commit runs                                                                                   |
| **Secrets kept out of Git and out of the pipeline** | App secrets live only in `prod.env` on the server; GitHub holds only deploy credentials; the secret scanner enforces it                                   |
| **Environments and approvals**                      | GitHub `production` environment with a required reviewer; repository variables act as switches (`DEPLOY_PRODUCTION`, `PRODUCTION_GATE`, `DEPLOY_STAGING`) |
| **Serialised deploys**                              | `concurrency: deploy` so two releases never run at once                                                                                                   |
| **Pre-launch gate**                                 | Production starts behind a password with Stripe in test mode; launching is a documented checklist                                                         |
| **Staging strategy for one server**                 | Staging is the developer's Mac running the same images (`npm run prod:local`); documented trade-offs                                                      |
| **Rollback**                                        | Redeploy the previous image tag; migrations only move forward, so a database rollback is a restore from backup                                            |
| **Backups**                                         | `deploy/backup.sh`: database dump + uploads archive, 14 days kept, optional off-server copy; **restore rehearsed** on a scratch database                  |
| **Zero-surprise config**                            | The API refuses to start with development settings in production                                                                                          |

### 10.4 Honest limits

- **Not zero-downtime.** `docker compose up -d` replaces the containers, which causes a few seconds of interruption. In Kubernetes (rolling update) or with blue/green containers behind a load balancer this goes away.
- **Database migrations are forward-only**, so risky changes need the _expand then contract_ pattern (add a column, deploy code that writes both, backfill, then remove the old one).
- **No automated post-deploy smoke test or alerting yet.** A health URL check and an uptime monitor are the next additions.

---

## 11. Quality and security in one table (they ask about it every time)

| Area              | What is in place                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Passwords         | argon2id, 8+ characters with a capital letter and a number, equal response time for unknown emails                               |
| Sessions          | 256-bit random token, only its hash stored, `httpOnly` + `SameSite=Lax` (`__Host-` prefix in production)                         |
| Admin access      | Mandatory TOTP two-factor sign-in (secret encrypted with AES-256-GCM, codes cannot be replayed, 10 hashed recovery codes)        |
| Input             | zod validation at the edge, HTML sanitised server-side, images re-encoded, files checked by content and virus scanned            |
| Web security      | CSP generated with hashes for inline scripts (no `unsafe-inline`), HSTS, `nosniff`, `Referrer-Policy`, CSRF origin check         |
| Abuse             | Rate limits, honeypot, Turnstile, body limits                                                                                    |
| Privacy by design | Analytics without cookies or stored IPs (daily-rotating hashed visitor id, offline geo lookup), documented in the privacy policy |
| Auditability      | Every admin action in `audit_log`; every request, action, email, scan and webhook in a daily activity log with secrets redacted  |
| Tests             | 293 automated tests across unit, database and browser levels                                                                     |

---

## 12. Interview cheat sheet

### Questions you are likely to get, with short answers

1. **"Why a monolith?"** One team, one transaction boundary, shared data. A modular monolith gives clear boundaries without the cost of network calls and distributed transactions. I would split billing, analytics or notifications first, along the module lines that already exist.
2. **"How do you keep Stripe and your database consistent?"** Webhooks are the source of truth. They are signature-verified on the raw body, de-duplicated by event id, and the handler re-reads the subscription from Stripe so out-of-order delivery cannot corrupt state. The browser redirect grants nothing.
3. **"How do you test?"** Fast unit tests with injected fakes, real-Postgres tests for SQL, Playwright browser journeys, and a production-mode local stack. The same checks run in CI.
4. **"How would you scale it?"** The API is stateless, so run more instances behind a load balancer. First move rate limits and job locks to Redis and uploads to object storage; use managed Postgres with read replicas; cache hot reads.
5. **"How do you deploy without breaking things?"** Immutable images by commit, a migration job that must succeed before the API starts, a manual approval gate, health checks, and a documented rollback. For true zero downtime I would use rolling updates.
6. **"What if two instances run the hourly job?"** Today it assumes one instance. I would take a Postgres advisory lock (`pg_try_advisory_lock`) so only one runs, or move it to a queue worker.
7. **"SQL or NoSQL?"** Decide by access pattern: relational and transactional data in Postgres; ephemeral hot data in Redis; very high event volume in a columnar store; blobs in object storage. Here Postgres (with JSONB) was the right and sufficient choice.
8. **"How do you handle secrets?"** Never in Git (scanner in CI); environment variables validated at start-up; production secrets only on the server; the app refuses to boot with dev defaults.
9. **"How do you handle a failed deploy?"** Roll back to the previous tag; if a migration was involved, restore the backup taken before the release.
10. **"How do you debug production?"** Request ids and structured logs, a daily activity log with redacted fields, the health endpoint, Docker health states; next I would add metrics and alerting.
11. **"What would you improve?"** Zero-downtime deploys, central logging and alerting, an outbox for email, Redis for shared state, an OpenAPI contract, managed database and object storage.

### Phrases that keep you honest and credible

- "This project is a **modular monolith**; I can explain how and where I would split it."
- "I have not run Kubernetes in production from this project; here is how the Compose design maps to it."
- "I used **PostgreSQL** and **JSONB**; I know when I would reach for Redis or a document or columnar store."
- "The deployment is single-server, so it is not zero-downtime; I know the next steps."

### Where to look in the code (to show, not just tell)

| Topic                                     | File                                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Request pipeline and dependency injection | `apps/api/src/app.ts`                                                                                                     |
| Route → service → repository example      | `apps/api/src/modules/contact/`                                                                                           |
| Webhook idempotency                       | `apps/api/src/modules/billing/billing.service.ts` (`handleWebhook`), table `stripe_events` in `apps/api/src/db/schema.ts` |
| Shared validation                         | `packages/shared/src/schemas/`                                                                                            |
| Environment validation                    | `apps/api/src/config/env.ts`                                                                                              |
| Complex SQL                               | `apps/api/src/modules/analytics/analytics.repository.ts`                                                                  |
| Dockerfile                                | `deploy/Dockerfile`                                                                                                       |
| Compose stack                             | `deploy/docker-compose.prod.yml`                                                                                          |
| CI and CD                                 | `.github/workflows/ci.yml`, `deploy.yml`, `deploy-env.yml`                                                                |
| Backups                                   | `deploy/backup.sh`                                                                                                        |
| Full detail                               | `docs/ARCHITECTURE.md`, `docs/SERVER_AND_DEPLOYMENT.md`, `docs/PRODUCTION.md`                                             |
