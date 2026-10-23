# Server and deployment: how it is set up, end to end

> **Update 2026-10-23: deployment is manual.** The GitHub deploy workflows, the container registry (ghcr.io) and the deploy keys were removed. Releases are built on the Mac and copied to the server by hand; the one current procedure is [`Production_Release.md`](Production_Release.md). Anything below about GitHub Actions, `DEPLOY_*` variables, `PRODUCTION_GATE` or `ghcr.io` images is historical.

> **Environments (2026-10-20):** one server, running **production** (behind a password until launch). Runbook: [`PRODUCTION.md`](PRODUCTION.md); staging on the Mac: [`LOCAL_STAGING.md`](LOCAL_STAGING.md). The details below were written while the server ran staging (`staging.naruadesign.com`, project `narua-staging`, `~/narua-staging`); production is identical with `naruadesign.com`, project `narua-production`, `~/narua-production`. Extra files for production: `deploy/docker-compose.production.yml` (`www` redirect) and, while `PRODUCTION_GATE=true`, the password gate; `deploy/backup.sh` backs up the database and uploads.
>
> Written for the owner and any developer who takes over the servers. Describes **staging** (`https://staging.naruadesign.com`), which is live. Production uses the same images and the same steps with its own server, settings and domain (not set up yet).
> The click-by-click set-up of a new server is in [`STAGING.md`](STAGING.md). Architecture of the app itself: [`ARCHITECTURE.md`](ARCHITECTURE.md). No secrets are written in this file; they live in `prod.env` on the server and in GitHub.

---

## 1. The picture

```
 Developer ── git push main ──►  GitHub
                                   │  Actions: "Deploy" workflow
                                   │   1. CI: format, lint, types, unit tests, build, audit,
                                   │          database tests, secret scan
                                   │   2. Build + push API image  ───────────►  ghcr.io (GitHub Container Registry)
                                   │   3. Build + push web image (per environment) ─►  ghcr.io
                                   │   4. SSH to the server: copy compose files, docker compose pull + up
                                   ▼
 Visitor ─ HTTPS ─►  Hetzner server 5.78.220.73 (Ubuntu 22.04, Docker)
   staging.naruadesign.com        │
                                  ▼
                       ┌─ web  (Caddy)  :80 / :443  ── the only container open to the internet
                       │     • password gate (staging only)       • HTTPS certificate (Let's Encrypt)
                       │     • serves the compiled website from /srv
                       │     • forwards /api/*  ──►  api:4000
                       ├─ api  (Node 22, Express)   :4000 (internal)
                       │     • uses postgres:5432, clamav:3310, and sends mail / calls Stripe outward
                       ├─ postgres (PostgreSQL 17)  internal
                       ├─ clamav  (virus scanner)   internal
                       └─ migrate (runs once at each deploy, applies database migrations, then exits)
```

Only the `web` container publishes ports (80, 443 TCP and 443 UDP). Everything else is reachable only inside Docker's private network.

---

## 2. The server

| Item                | Value                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Provider / location | Hetzner Cloud (Hillsboro)                                                                                            |
| Name                | `naruadesign-ubuntu-2gb-hil-2` (resized afterwards)                                                                  |
| CPU / RAM / disk    | x86_64 (AMD EPYC), 3 vCPU, 3.7 GB RAM, 38 GB disk                                                                    |
| Why 4 GB class      | ClamAV needs 1.5 to 2 GB on its own                                                                                  |
| OS                  | Ubuntu 22.04 LTS                                                                                                     |
| IPv4 / IPv6         | `5.78.220.73` / `2a01:4ff:1f0:d03a::1`                                                                               |
| Docker              | Docker Engine from Docker's own apt repository (Compose v2 plugin)                                                   |
| Firewall (ufw)      | allows SSH (22), 80/tcp, 443/tcp, 443/udp (IPv4 and IPv6); everything else denied                                    |
| Users               | `root` (SSH key login, used for maintenance) and `deploy` (member of the `docker` group; used by GitHub to roll out) |
| SSH                 | key login only; the rebuilt server has a new host key (GitHub holds it as `DEPLOY_KNOWN_HOSTS`)                      |
| Outgoing mail       | Hetzner blocks outgoing ports 25 and 465. The app sends mail through Resend on **port 2465**                         |

**DNS** (managed in Squarespace Domains; the domain's nameservers are `ns-cloud-a1…a4.googledomains.com`):

| Record                | Points to                                                                |
| --------------------- | ------------------------------------------------------------------------ |
| `A staging`           | `5.78.220.73`                                                            |
| `AAAA staging`        | `2a01:4ff:1f0:d03a::1` (optional)                                        |
| Resend (mail sending) | `TXT resend._domainkey`, `MX send`, `TXT send` (and optionally `_dmarc`) |
| Existing              | root `MX` for Google mail; do not change                                 |

Records are only live when they exist **in that zone**. Check with `dig +short A staging.naruadesign.com @ns-cloud-a1.googledomains.com`.

---

## 3. What is on the server's disk

### 3.1 The config folder `/home/deploy/narua-staging/`

| File                         | What                                           | Who writes it                                 |
| ---------------------------- | ---------------------------------------------- | --------------------------------------------- |
| `prod.env`                   | every setting and secret (mode 600)            | you, by hand, once (and when a value changes) |
| `docker-compose.prod.yml`    | the stack: postgres, clamav, migrate, api, web | copied by every deploy (overwritten)          |
| `docker-compose.staging.yml` | staging add-on: password gate                  | copied by every staging deploy                |
| `staging-gate.caddy`         | the Caddy password-gate snippet                | copied by every staging deploy                |

There is **no source code and no `node_modules` on the server**. It only holds Docker images, pulled from the registry.

### 3.2 Data: Docker volumes (`/var/lib/docker/volumes/`, root access)

| Volume                       | Mounted at                          | Holds                                                                              | Back up? |
| ---------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------- | -------- |
| `narua-staging_pgdata`       | postgres `/var/lib/postgresql/data` | the database (users, tasks, subscriptions, messages)                               | **yes**  |
| `narua-staging_uploads`      | api `/data/uploads`                 | client attachments and task images                                                 | **yes**  |
| `narua-staging_logs`         | api `/data/logs`                    | the daily activity log (today + yesterday)                                         | no       |
| `narua-staging_geoip`        | api `/data/geoip`                   | visitor-location database (DB-IP City Lite, ~100 MB; the API refreshes it monthly) | no       |
| `narua-staging_clamdb`       | clamav `/var/lib/clamav`            | virus database (re-downloads if lost)                                              | no       |
| `narua-staging_caddy_data`   | web `/data`                         | HTTPS certificates and keys                                                        | optional |
| `narua-staging_caddy_config` | web `/config`                       | Caddy's auto-saved config                                                          | no       |

Containers are disposable; these volumes are not. `docker compose down -v` or `docker volume rm` **deletes data**. Backups are not set up yet (see §9).

### 3.3 Container names

Compose project `narua-staging`, so containers are `narua-staging-postgres-1`, `…-clamav-1`, `…-migrate-1`, `…-api-1`, `…-web-1`.

---

## 4. Where the compiled build files are, and who serves what

The code is compiled in **GitHub's build step** (a Dockerfile with several stages, `deploy/Dockerfile`), never on the server. The results live **inside the two Docker images**:

| Image (in `ghcr.io/naruadesign/`) | Tag                    | Compiled output inside the image                                                                                                                                                                                                                            | Started with                                        |
| --------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `naruadesign-web`                 | `staging-sha-<commit>` | website files in **`/srv`** (pre-rendered pages, `assets/`, `__spa-fallback.html`, each with `.br` and `.gz` copies); Caddy config in `/etc/caddy/Caddyfile`; the Content-Security-Policy in `/etc/caddy/csp.caddy`; the staging gate in `/etc/caddy/gate/` | Caddy                                               |
| `naruadesign-api`                 | `sha-<commit>`         | minified bundles in **`/app/apps/api/dist/`**: `server.js` (the API), `scripts/migrate.js` (database migrations), `scripts/promote.js` (make an owner/admin); SQL migrations in `/app/apps/api/drizzle/`                                                    | `node dist/server.js` (migrate uses the same image) |

In the repository, the same files appear after `npm run build`: `apps/web/build/client/` (website), `apps/web/build/csp.caddy`, `apps/api/dist/`. They are git-ignored.

**Look inside the running containers (on the server, as `deploy`):**

```bash
cd ~/narua-staging
docker compose -p narua-staging exec web ls -la /srv /srv/assets | head -30
docker compose -p narua-staging exec web cat /etc/caddy/Caddyfile
docker compose -p narua-staging exec api ls -la dist dist/scripts
```

### 4.1 Which URL is served by what

| Request                                                                      | Served by                                                                                                  | Notes                                                             |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `GET /`, `/about`, `/pricing`, `/contact`, `/terms`, `/privacy`              | **web (Caddy)** from `/srv`                                                                                | pre-rendered HTML, `Cache-Control: no-cache`                      |
| `GET /assets/*`                                                              | web (Caddy) from `/srv/assets`                                                                             | hashed file names, cached for a year, Brotli/gzip pre-compressed  |
| any other page (`/login`, `/dashboard`, `/admin/...`, `/billing/success`, …) | web (Caddy) returns the app shell `/__spa-fallback.html`; the React app then draws the page in the browser | **the pages are static files; there is no server-side rendering** |
| `/api/*`                                                                     | web (Caddy) forwards to **api:4000**                                                                       | request body limit 25 MB at Caddy                                 |

Everything under `/api` (Express, `apps/api/src/app.ts`):

| Path                   | Module    | Purpose                                                                                   |
| ---------------------- | --------- | ----------------------------------------------------------------------------------------- |
| `/api/health`          | health    | liveness check (used by Docker's health check)                                            |
| `/api/log`             | clientlog | browser events into the activity log (staging only, `CLIENT_LOG=on`)                      |
| `/api/analytics`       | analytics | page-view, leave and button-click beacons from the public pages (no cookie, no IP stored) |
| `/api/contact`         | contact   | the "Get in touch" call-request form (Turnstile, email to the team)                       |
| `/api/auth`            | auth      | register, activate, login, logout, reset, 2FA                                             |
| `/api/account`         | account   | profile, password, email change, devices, export, delete                                  |
| `/api/projects`        | tasks     | the client's task, attachments, chat, close (needs a plan or trial)                       |
| `/api/files`           | tasks     | secure downloads of images and attachments                                                |
| `/api/admin`           | admin     | users, subscriptions, tasks, updates, messages, audit, team                               |
| `/api/admin/analytics` | analytics | the admin Analytics dashboard data                                                        |
| `/api/billing`         | billing   | summary, checkout link, cancel, portal, **webhook**                                       |
| `/api/trial`           | trial     | start and cancel the in-app free trial                                                    |

Staging password gate: every request needs the basic-auth login, **except `POST /api/billing/webhook`** (Stripe cannot type a password). That is `deploy/staging-gate.caddy`, imported by `deploy/Caddyfile`; production gets no gate file.

---

## 5. The deployment, end to end

### 5.1 One-time set-up (already done for staging)

1. Server prepared (Docker, firewall, `deploy` user) and the DNS `A`/`AAAA` record added.
2. `/home/deploy/narua-staging/prod.env` created on the server, owned by `deploy`, mode 600 (see §6).
3. GitHub: **Settings → Environments → `staging`** with
   - secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (a deploy-only private key whose public half is in `~deploy/.ssh/authorized_keys`), `DEPLOY_KNOWN_HOSTS` (the server's host key line);
   - variables `DEPLOY_DIR` (`/home/deploy/narua-staging`) and `VITE_TURNSTILE_SITE_KEY` (the public Turnstile key, baked into the web build).
   - Settings → Actions → Workflow permissions: **Read and write** (to push images).
4. Production is switched off: the `production` environment does not exist and the repository variable `DEPLOY_PRODUCTION` is unset.

### 5.2 Every deploy (automatic on `git push` to `main`)

Workflow files: `.github/workflows/deploy.yml` (the pipeline), `ci.yml` (the checks), `deploy-env.yml` (one environment's rollout).

| #   | Job                                                                                                                    | What happens                                                                                                                                                                    | Fails when                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | **check** (CI, 3 parallel jobs)                                                                                        | `npm ci`, format, lint, typecheck, unit tests, build, `npm audit`; database tests against a throw-away Postgres; gitleaks secret scan                                           | any check or a secret is found                                  |
| 2   | **Build images**                                                                                                       | builds the **API image** for amd64 and arm64 and pushes `…-api:sha-<commit12>`                                                                                                  | build error                                                     |
| 3   | **Deploy staging** → builds the **web image** with the staging Turnstile key and pushes `…-web:staging-sha-<commit12>` |                                                                                                                                                                                 | build error                                                     |
| 4   | **Roll out** (same job)                                                                                                | SSH to the server; copies `docker-compose.prod.yml` (+ staging files); logs in to ghcr; runs `docker compose pull`; then `up -d --no-build --remove-orphans`; prunes old images | missing `~/narua-staging/` or `prod.env`, SSH or registry error |
| 5   | **Deploy production**                                                                                                  | skipped unless `DEPLOY_PRODUCTION=true`; waits for the `production` environment's required reviewers                                                                            | n/a                                                             |

Order of events inside the server at step 4: pull new images → `postgres` and `clamav` stay up → **`migrate` runs and must succeed** → `api` starts (only after `migrate` completed) → `web` restarts with the new website. The database is never touched by the images themselves; only migrations change it, and only forward.

A deploy takes about 10 to 15 minutes (most is the two-architecture image build). The first start also needs a few extra minutes while ClamAV downloads its virus database (until then, non-image uploads are refused on purpose) and while Caddy gets the HTTPS certificate.

### 5.3 What "the version" is

The image tag is `sha-<first 12 characters of the git commit>`. See what runs: `docker compose -p narua-staging ps --format 'table {{.Service}}\t{{.Image}}'`.

### 5.4 Roll back

Re-deploy an older tag (images stay in the registry). On the server:

```bash
cd ~/narua-staging
export API_IMAGE=ghcr.io/naruadesign/naruadesign-api:sha-OLD12
export WEB_IMAGE=ghcr.io/naruadesign/naruadesign-web:staging-sha-OLD12
export ENV_FILE=$HOME/narua-staging/prod.env
docker compose -p narua-staging --env-file prod.env -f docker-compose.prod.yml -f docker-compose.staging.yml up -d --no-build
```

Migrations do not roll back. If a migration must be undone, restore a database backup.

### 5.5 Changing a setting

Edit `~/narua-staging/prod.env`, then **recreate** the container (a plain restart does not re-read the file):

```bash
cd ~/narua-staging
export API_IMAGE=$(docker inspect narua-staging-api-1 --format '{{.Config.Image}}')
export WEB_IMAGE=$(docker inspect narua-staging-web-1 --format '{{.Config.Image}}')
export ENV_FILE=$HOME/narua-staging/prod.env
docker compose -p narua-staging --env-file prod.env -f docker-compose.prod.yml -f docker-compose.staging.yml up -d --no-build --force-recreate api
```

Without the three `export`s Compose falls back to a non-existent image `narua-api` ("pull access denied"). The Turnstile **site** key is baked into the web image: changing it needs a new deploy (and the GitHub variable updated too).

---

## 6. Settings (`prod.env`)

Names only. Values are secret or environment-specific; `.env.example` explains each one.

| Group                | Variables                                                                                                                                                                                                                             | Where the value comes from                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Site                 | `NODE_ENV=production`, `SITE_ADDRESS`, `APP_URL`                                                                                                                                                                                      | fixed per environment                                                                                        |
| Internal secrets     | `POSTGRES_PASSWORD`, `APP_SECRET`, `ENCRYPTION_KEY`                                                                                                                                                                                   | generated on the server (`openssl rand`); `ENCRYPTION_KEY` must **never change** once admins have set up 2FA |
| Mail (Resend)        | `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=2465`, `SMTP_SECURE=true`, `SMTP_USER=resend`, `SMTP_PASS`, `MAIL_FROM`, `CONTACT_INBOX`, `OWNER_EMAIL`                                                                                       | Resend → API key; the domain must show **Verified**                                                          |
| Bot check            | `VITE_TURNSTILE_SITE_KEY` (public), `TURNSTILE_SECRET`                                                                                                                                                                                | Cloudflare Turnstile widget for the staging host                                                             |
| Stripe               | `STRIPE_SECRET_KEY` (restricted `rk_test_…`), `STRIPE_WEBHOOK_SECRET` (`whsec_…`), four `STRIPE_LINK_*` Payment Links                                                                                                                 | Stripe sandbox (see skill `stripe-sandbox-setup`)                                                            |
| Staging only         | `CLIENT_LOG=on`, `STAGING_USER`, `STAGING_PASSWORD_HASH` (single-quoted)                                                                                                                                                              | hash from `caddy hash-password`                                                                              |
| Optional             | `OWNER_PHONE`, Twilio keys, `ACTION_LOG`                                                                                                                                                                                              |                                                                                                              |
| Analytics (optional) | `GEOIP_DB_PATH` (set by the image), `GEOIP_AUTO_UPDATE` (default on in production), `ANALYTICS_RETENTION_MONTHS` (14); needs outbound HTTPS to download.db-ip.com; about 130 MB more RAM in the API while the location file is loaded |

In production mode the API **refuses to start** with development defaults, missing Stripe values, a missing ClamAV host or SMTP credentials, or Cloudflare's test Turnstile secret. Until real Stripe values exist, valid-looking placeholders (as in `deploy/local.env.example`) let it start.

---

## 7. Outside services

| Service                      | Used for                                                        | Notes                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub + ghcr.io             | code, CI, image registry                                        | images are private to the organisation                                                                                                                                                                                                                                                                           |
| Let's Encrypt                | HTTPS certificate                                               | automatic through Caddy; needs DNS pointing here and ports 80/443 open; renews itself                                                                                                                                                                                                                            |
| Resend                       | all outgoing email (activation, resets, contact, notifications) | SMTP on **2465**; domain records on `resend._domainkey` and `send`                                                                                                                                                                                                                                               |
| Cloudflare Turnstile         | bot check on the contact form                                   | site key in the web build, secret in `prod.env`                                                                                                                                                                                                                                                                  |
| Stripe (sandbox for staging) | subscriptions                                                   | webhook endpoint `https://staging.naruadesign.com/api/billing/webhook`, **payload style Snapshot** (a "thin" destination is rejected with "Invalid signature"); 7 events: `checkout.session.completed`, `customer.subscription.created/updated/deleted/trial_will_end`, `invoice.paid`, `invoice.payment_failed` |
| Twilio                       | SMS on failed payments                                          | optional; without keys texts are only logged                                                                                                                                                                                                                                                                     |

---

## 8. Looking after it (read-only checks)

```bash
ssh deploy@5.78.220.73 && cd ~/narua-staging
docker compose -p narua-staging ps -a --format 'table {{.Service}}\t{{.State}}\t{{.Health}}\t{{.Status}}'
docker compose -p narua-staging logs --tail 50 api        # also: web, postgres, clamav
docker compose -p narua-staging exec api tail -f /data/logs/narua-$(date -u +%F).log   # activity log (UTC days)
docker compose -p narua-staging exec api grep -E "ERROR|WARN" /data/logs/narua-$(date -u +%F).log | tail
free -h; df -h /; docker stats --no-stream
```

Healthy: `postgres`, `clamav`, `api` running + healthy; `web` running; `migrate` exited (0).

Make the first owner (after registering and activating that account):

```bash
docker compose -p narua-staging exec api node dist/scripts/promote.js you@example.com owner
```

The **activity log** is plain text, one file per UTC day (only today and yesterday are kept), with every request, action, email, virus scan and Stripe webhook. Passwords, tokens and codes are never written; emails and IP addresses are (owner decision).

---

## 9. Not done yet

- **Backups:** nightly `pg_dump` plus the `narua-staging_uploads` volume to a Hetzner Storage Box, with a tested restore. Until then, a deleted volume is lost data.
- **Uptime and error monitoring** on `/api/health`.
- **Production:** its own server (or a shared front Caddy, because staging and production would both want ports 80/443 on one server), the `production` GitHub environment with required reviewers, `DEPLOY_PRODUCTION=true`.
- **Server hardening extras:** unattended security updates check, password login disabled for SSH (done only if you confirmed it), SSH access limited by key.
- **Security review** of the code by the `security-reviewer` agent.
- **`www` redirect for production:** `www.naruadesign.com` must redirect to the bare domain (an extra Caddy block + DNS record), otherwise analytics and search ranking split.
- **Contact form speed:** if the mail server cannot be reached, the form waits for the mail timeout before answering (the message itself is saved first).
- **Dependabot:** about 15 open update pull requests; some fail CI.

---

## 10. Problems met while setting this up (so nobody repeats them)

| Symptom                                                 | Cause                                                            | Fix                                                      |
| ------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------- |
| CI "Lint, typecheck, test, build" ran 14+ minutes       | a unit test created a folder under `/proc`, which hangs on Linux | the test now uses a path inside a regular file           |
| Secret scan failed                                      | fake test values looked like secrets                             | `.gitleaks.toml` allow-list                              |
| Roll out: `scp … No such file or directory`             | `~/narua-staging/` missing or created under `/root`              | create it as the `deploy` user                           |
| `pull access denied for narua-api`                      | a manual `docker compose` without the image variables            | export `API_IMAGE`, `WEB_IMAGE`, `ENV_FILE` first (§5.5) |
| Contact email: `Connection timeout`                     | Hetzner blocks outgoing port 465                                 | `SMTP_PORT=2465`                                         |
| Contact email: `550 domain is not verified`             | Resend domain not verified                                       | add Resend's DNS records, press Verify                   |
| Stripe webhook: `thin event notification` / 400         | the destination was created with payload style Thin              | create it as Snapshot, copy the new `whsec_…`            |
| Billing success page waits, then "Go to your dashboard" | the webhook never succeeded (access comes only from the webhook) | fix the webhook; the page itself grants nothing          |
