# Narua Design

Website and client portal for [naruadesign.com](https://naruadesign.com): a React front end, a Node/Express API and a PostgreSQL database, in one npm-workspaces monorepo.

|                   |                                                                          |
| ----------------- | ------------------------------------------------------------------------ |
| `apps/web`        | React 19 + React Router (public pages pre-rendered to HTML), CSS Modules |
| `apps/api`        | Node 22 + Express 5 + TypeScript, Drizzle ORM, PostgreSQL                |
| `packages/shared` | zod schemas and helpers used by both                                     |
| `e2e/`            | Playwright browser tests                                                 |

> **Docs:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (how everything works) · [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) (status, decisions, next steps) · [CLAUDE.md](CLAUDE.md) (conventions)

## Contents

1. [Prerequisites](#1-prerequisites)
2. [First-time setup](#2-first-time-setup)
3. [Run in development](#3-run-in-development)
4. [Command reference](#4-command-reference)
5. [Debugging](#5-debugging)
6. [Testing and code quality](#6-testing-and-code-quality)
7. [Database](#7-database)
8. [Build](#8-build)
9. [Run the production build locally](#9-run-the-production-build-locally)
10. [Deploy](#10-deploy)
11. [Ports](#11-ports)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. Prerequisites

- **Node 22** (see `.nvmrc`). On the owner's Mac it lives at `/opt/homebrew/opt/node@22/bin`:
  ```bash
  export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
  node -v   # v22.x
  ```
- **Docker** (runs the local PostgreSQL and the Mailpit email catcher)
- **Google Chrome** (the browser tests use your installed Chrome)

## 2. First-time setup

```bash
npm install                            # installs all three workspaces
cp .env.example .env                   # local settings; .env is git-ignored. Defaults work as-is
npm run services:up                    # PostgreSQL + Mailpit in Docker
npm run db:migrate -w @narua/api       # create the database tables
```

Billing, SMS and the real bot check are optional locally: without Stripe/Twilio keys, billing is switched off and texts are logged instead of sent. Locally, **every email lands in Mailpit** at http://localhost:8025 (nothing is really sent).

**Make yourself the owner** (needed for the admin panel at `/admin`):

1. Run the app (below), register at http://localhost:5173/register, open the activation email in Mailpit and click the link.
2. Promote the account:
   ```bash
   npm run admin:promote -w @narua/api -- you@example.com owner
   ```
3. Sign in; you'll be asked to set up an authenticator app (2FA is mandatory for admins).

## 3. Run in development

```bash
npm run services:up      # once per boot (Postgres + Mailpit)
npm run dev              # web AND api together, both with hot reload
```

| Open                             | What                                 |
| -------------------------------- | ------------------------------------ |
| http://localhost:5173            | the website (Vite dev server)        |
| http://localhost:4000/api/health | the API directly                     |
| http://localhost:8025            | Mailpit (all emails the app "sends") |

The browser only talks to `/api` on the same origin: in development Vite proxies `/api` to `localhost:4000`, so there is no CORS to configure.

**Run only one side:**

```bash
npm run dev:web          # front end only (needs the API running for data)
npm run dev:api          # API only (restarts on file changes via `tsx watch`)
```

**Stop everything:**

```bash
# Ctrl+C in the terminal running `npm run dev`, then:
npm run services:down                                            # stop containers, keep data
docker compose -f docker-compose.dev.yml down -v                 # stop AND delete the dev database
```

**Testing Stripe webhooks locally** (optional; needs the [Stripe CLI](https://stripe.com/docs/stripe-cli) and test-mode keys in `.env`):

```bash
stripe listen --forward-to localhost:4000/api/billing/webhook   # prints the whsec_… to put in .env as STRIPE_WEBHOOK_SECRET
```

## 4. Command reference

All commands run from the repository root. `-w <name>` targets one workspace: `@narua/web`, `@narua/api`, `@narua/shared`.

### Develop

| Command                                 | What it does                          |
| --------------------------------------- | ------------------------------------- |
| `npm run dev`                           | web + api with hot reload             |
| `npm run dev:web` / `npm run dev:api`   | one side only                         |
| `npm run services:up` / `services:down` | start / stop local Postgres + Mailpit |

### Check quality

| Command                                   | What it does                                                       |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `npm run check`                           | **lint + typecheck + unit tests + build. Run before every commit** |
| `npm run lint`                            | ESLint                                                             |
| `npm run typecheck`                       | TypeScript for all workspaces (web also regenerates route types)   |
| `npm run format` / `npm run format:check` | Prettier write / check                                             |

### Test

| Command                         | What it does                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `npm test`                      | all unit tests (fast, no database)                                                                    |
| `npm run test:db -w @narua/api` | API tests against real PostgreSQL (database `narua_test`, created automatically; needs `services:up`) |
| `npm run test:e2e`              | browser tests (starts web + api itself; needs `services:up` and migrated DB)                          |

### Database (all in `@narua/api`)

| Command                                                         | What it does                                          |
| --------------------------------------------------------------- | ----------------------------------------------------- |
| `npm run db:generate -w @narua/api -- --name my_change`         | create a migration from changes in `src/db/schema.ts` |
| `npm run db:migrate -w @narua/api`                              | apply pending migrations to `DATABASE_URL`            |
| `npm run db:studio -w @narua/api`                               | open Drizzle Studio (browse/edit data in the browser) |
| `npm run admin:promote -w @narua/api -- <email> [admin\|owner]` | give an activated account admin/owner access          |

### Build and run

| Command                         | What it does                                |
| ------------------------------- | ------------------------------------------- |
| `npm run build`                 | build web **and** api                       |
| `npm run build -w @narua/web`   | web only → `apps/web/build/client/`         |
| `npm run build -w @narua/api`   | api only → `apps/api/dist/server.js`        |
| `npm run preview -w @narua/web` | serve the built web app locally (port 4173) |
| `npm start -w @narua/api`       | run the built API (`node dist/server.js`)   |

## 5. Debugging

### API (Node)

**Terminal with the inspector** (then attach Chrome DevTools or VS Code):

```bash
cd apps/api
npx tsx --inspect --env-file=../../.env src/server.ts          # attach to ws://127.0.0.1:9229
npx tsx --inspect-brk --env-file=../../.env src/server.ts      # pause on the first line
```

Open `chrome://inspect` → _Open dedicated DevTools for Node_ to set breakpoints.

**VS Code:** create `.vscode/launch.json`:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "API (tsx)",
      "type": "node",
      "request": "launch",
      "cwd": "${workspaceFolder}/apps/api",
      "runtimeExecutable": "npx",
      "runtimeArgs": ["tsx", "--env-file=../../.env"],
      "program": "src/server.ts",
      "console": "integratedTerminal",
      "skipFiles": ["<node_internals>/**"]
    },
    {
      "name": "Web in Chrome",
      "type": "chrome",
      "request": "launch",
      "url": "http://localhost:5173",
      "webRoot": "${workspaceFolder}/apps/web/app"
    }
  ]
}
```

(Run `npm run dev:web` first for the "Web in Chrome" configuration.)

**Logs:** the API logs JSON via pino. Make them readable and more detailed:

```bash
LOG_LEVEL=debug npm run dev:api
# pretty-print:
npm run dev:api 2>&1 | npx pino-pretty
```

Passwords, tokens and cookies are redacted automatically. Each request logs its method, URL, status and time.

**Poke the API by hand** (a cookie jar keeps your session between calls):

```bash
curl -s localhost:4000/api/health
curl -s -c jar.txt -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"your password"}' localhost:4000/api/auth/login
curl -s -b jar.txt localhost:4000/api/auth/me
```

### Web (browser)

- Use **React Developer Tools** and the browser's **Network** tab (filter `api`); every request goes to `/api/...`.
- API errors have a fixed shape (`{ error, fields?, code? }`); see `apps/web/app/lib/api.ts`.
- Dark mode is a `dark` class on `<html>`; its preference is `localStorage["theme"]`.
- Session cookie: `narua_session` (development) / `__Host-narua_session` (production); it's `httpOnly`, so look in _Application → Cookies_, not in JavaScript.

### Database

```bash
# open a SQL prompt in the dev database
docker compose -f docker-compose.dev.yml exec postgres psql -U narua
#   \dt                      list tables
#   select email, role from users;

npm run db:studio -w @narua/api          # or browse visually
```

### Emails

Open Mailpit (http://localhost:8025) to see every email and click its links (activation, password reset, task updates…).

### Tests

```bash
# one unit test file, or tests matching a name
npm test -w @narua/api -- src/modules/billing
npm test -w @narua/api -- -t "failed payment"

# debug a unit test with breakpoints (attach DevTools to the printed address)
cd apps/api && npx vitest run --project unit --inspect-brk --no-file-parallelism src/modules/auth

# browser tests
npx playwright test --headed                    # watch the browser
npx playwright test --ui                        # interactive runner with time travel
npx playwright test --debug e2e/account.spec.ts # step through with the inspector
npx playwright show-trace test-results/<folder>/trace.zip   # open a failure's trace
```

## 6. Testing and code quality

| Layer    | Where                          | How                                                                                            |
| -------- | ------------------------------ | ---------------------------------------------------------------------------------------------- |
| Unit     | `*.test.ts(x)` beside the code | API tests use in-memory fakes (`apps/api/test/fakes.ts`): no DB, SMTP, Stripe or Twilio needed |
| Database | `*.db.test.ts`                 | real Postgres, tables are emptied before each test                                             |
| Browser  | `e2e/*.spec.ts`                | accounts, pricing, admin + client journey                                                      |

The same checks run in CI on every push and pull request (`.github/workflows/ci.yml`): format, lint, typecheck, unit tests, build, production dependency audit, database tests and a secret scan.

## 7. Database

Schema: `apps/api/src/db/schema.ts` · Migrations: `apps/api/drizzle/` (generated; don't edit applied ones).

```bash
# 1. edit src/db/schema.ts
# 2. generate a migration, then READ the SQL it wrote
npm run db:generate -w @narua/api -- --name add_something
# 3. apply it
npm run db:migrate -w @narua/api
# 4. update the repository and the in-memory fake in apps/api/test/fakes.ts, then:
npm run check && npm run test:db -w @narua/api
```

To migrate a different database, set `DATABASE_URL` for that command:

```bash
DATABASE_URL=postgres://user:pass@host:5432/narua npm run db:migrate -w @narua/api
```

## 8. Build

```bash
npm run build
```

| Output                               | What it is                                                                                                                                                                                                                          |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/build/client/`             | **The website to deploy.** Static files: pre-rendered HTML for `/`, `/about`, `/pricing`, `/contact`, `/terms`, `/privacy`, hashed JS/CSS in `assets/`, and `__spa-fallback.html` (served for logged-in pages such as `/dashboard`) |
| `apps/web/build/server/`             | build-time by-product (used for pre-rendering); **not deployed**                                                                                                                                                                    |
| `apps/api/dist/server.js` (+ `.map`) | **The API to deploy.** One bundled ESM file; npm packages stay external, so the server needs `node_modules` (production dependencies)                                                                                               |

Notes:

- Public pages must be listed in `prerender` in `apps/web/react-router.config.ts` to get real HTML.
- Only `VITE_*` variables (e.g. `VITE_TURNSTILE_SITE_KEY`) are baked into the web build, **at build time**. Everything else is read by the API at start-up.
- Compression (Brotli/gzip) is not yet part of the build; it is planned for the deployment phase (see below).

## 9. Run the production build locally

This runs what would be deployed, using the real build outputs instead of the dev servers:

```bash
npm run services:up
npm run build

# terminal 1: the API, reading ../../.env
cd apps/api && node --env-file=../../.env dist/server.js

# terminal 2: the website, with /api proxied to the API
npm run preview -w @narua/web        # http://localhost:4173
```

Check it:

```bash
curl -s localhost:4173/api/health            # {"status":"ok"}
curl -sI localhost:4173/about                # 200, pre-rendered HTML
```

> `npm start -w @narua/api` runs `node dist/server.js` **without** loading `.env`; it expects real environment variables (as on a server). Use the `--env-file` form above on your laptop.

## 10. Deploy

> **Status:** automated deployment (Docker images, staging, production, GitHub approval) is the **next planned phase** and does **not exist yet**; see [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md). Until then, this is the manual procedure the automation will formalize.

**Target:** one Hetzner server, one domain. Caddy (HTTPS) serves the static website and proxies `/api/*` to the Node API; PostgreSQL runs next to it. Staging (`staging.naruadesign.com`, Stripe test mode) and production (`naruadesign.com`, Stripe live mode) will be two separate setups with their own database and `.env`.

### Manual steps

1. **Server `.env`:** copy `.env.example` and set real values. With `NODE_ENV=production` the API **refuses to start** if any of these are still development values or missing: `APP_SECRET`, `ENCRYPTION_KEY`, `TURNSTILE_SECRET`, SMTP credentials, and all Stripe keys/links. Generate secrets with:
   ```bash
   openssl rand -hex 32        # APP_SECRET
   openssl rand -base64 32     # ENCRYPTION_KEY: never change once users have 2FA
   ```
2. **Build** (on CI or the server): `npm ci && npm run build` with `VITE_TURNSTILE_SITE_KEY` set for the web build.
3. **Migrate the database:** `npm run db:migrate -w @narua/api` with the production `DATABASE_URL`.
4. **Start the API:** `NODE_ENV=production node apps/api/dist/server.js` (under a process manager such as systemd or Docker so it restarts on failure). It listens on `API_PORT` (default 4000) and shuts down gracefully on `SIGTERM`.
5. **Serve the website** from `apps/web/build/client/` with a static server that:
   - serves the pre-rendered `…/index.html` files,
   - falls back to `__spa-fallback.html` for other paths (`/dashboard`, `/admin/…`),
   - proxies `/api/*` to `localhost:4000` **and forwards the real client IP** (the API trusts exactly one proxy hop).

   Example Caddyfile (illustrative; the deployment phase will ship the tested version):

   ```caddyfile
   naruadesign.com {
       encode zstd gzip
       handle /api/* {
           reverse_proxy localhost:4000
       }
       handle {
           root * /srv/narua/web
           try_files {path} {path}/index.html /__spa-fallback.html
           file_server
       }
   }
   ```

6. **Persistent data to back up:** the PostgreSQL database **and** the uploads folder (`UPLOAD_DIR`, task images).
7. **Stripe/Twilio/Resend/Turnstile setup:** see the owner checklist in [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md#4-next-steps); the Stripe webhook URL is `https://<domain>/api/billing/webhook`.
8. **Create the owner:** register on the live site, activate, then on the server `npm run admin:promote -w @narua/api -- you@domain.com owner`.

### Planned (next phase)

Docker images for web/api, `docker-compose` for staging and production (identical images in every environment, `npm run prod:local` to run the exact production build on your machine), pre-compressed Brotli/gzip assets with a build check, automatic staging deploys from `main`, production deploys after approval on GitHub, nightly backups, uptime and error monitoring.

## 11. Ports

| Port        | Service                                        |
| ----------- | ---------------------------------------------- |
| 5173        | web dev server (Vite)                          |
| 4000        | API                                            |
| 4173        | built web preview                              |
| 5432        | PostgreSQL (bound to 127.0.0.1)                |
| 1025 / 8025 | Mailpit SMTP / web UI                          |
| 9229        | Node inspector (when started with `--inspect`) |

## 12. Troubleshooting

| Problem                                                     | Fix                                                                                                |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `node: command not found` / wrong version                   | `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`                                                |
| `tsc`/`eslint`: command not found after `npm install`       | dev dependencies were skipped; run `npm install --include=dev` (check `npm config get omit`)       |
| `ECONNREFUSED 127.0.0.1:5432`                               | database isn't running: `npm run services:up`                                                      |
| API exits with "Invalid environment configuration"          | the message lists the bad variable; compare with `.env.example`                                    |
| `relation "users" does not exist`                           | `npm run db:migrate -w @narua/api`                                                                 |
| Emails never arrive                                         | locally they're in Mailpit (http://localhost:8025), not your real inbox                            |
| Port already in use                                         | `lsof -i :4000` (or 5173) then stop that process                                                   |
| Browser test fails once right after installing a dependency | Vite re-optimized mid-run; run it again                                                            |
| Login says "Too many attempts"                              | rate limit (5 failed logins per email / 15 min); wait, or restart the API (limits are in memory)   |
| Billing shows "Paid plans are coming soon"                  | Stripe keys aren't set in `.env` (billing is intentionally off without them)                       |
| Uploaded images lost after a fresh clone                    | they're stored in `UPLOAD_DIR` (default `apps/api/data/uploads`, git-ignored), not in the database |
| Docker disk usage / start fresh                             | `docker compose -f docker-compose.dev.yml down -v` (deletes the dev database)                      |
