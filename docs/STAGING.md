# Staging: step-by-step

> **Update 2026-10-23: deployment is manual.** The GitHub deploy workflows, the container registry (ghcr.io) and the deploy keys were removed. Releases are built on the Mac and copied to the server by hand; the one current procedure is [`Production_Release.md`](Production_Release.md). Anything below about GitHub Actions, `DEPLOY_*` variables, `PRODUCTION_GATE` or `ghcr.io` images is historical.

> **Update 2026-10-20:** the project has **one server**, which now runs production behind a password until launch, and staging is `npm run prod:local` on the Mac. The current procedure is in [`PRODUCTION.md`](PRODUCTION.md) and [`LOCAL_STAGING.md`](LOCAL_STAGING.md). This guide still describes how the server was prepared (Parts A to C) and how to set up a **second** server for a real staging environment (`DEPLOY_STAGING=true`).

Goal: `https://staging.naruadesign.com` runs the same Docker images as production, with Stripe test mode, real email (Resend) and a password in front of it.

**Server (decided 2026-10-16):** Hetzner, Ubuntu 24.04, x86_64, IP `5.78.220.73`, **rebuilt clean** (nothing else runs on it) and to be **resized to 4 GB RAM or more** first (ClamAV needs 1.5-2 GB; snapshot before, do not tick "upgrade disk"). Narua's own Caddy owns ports 80/443 on this server. Staging is protected by a password (basic auth, `deploy/staging-gate.caddy`); only `/api/billing/webhook` is open for Stripe, and every page sends `noindex`.

**Still open:** `deploy.yml` also deploys production right after staging (it waits for the `production` environment's reviewers). Do **not** create the `production` GitHub environment yet. When production later shares this server, ports 80/443 need a shared front Caddy (or production gets its own server).

---

## Part A: Accounts and DNS (once)

1. **Server.** Hetzner, Ubuntu LTS, **4 GB RAM or more** (ClamAV needs 1.5-2 GB), ARM (CAX) or Intel both work (images are multi-arch). Add your SSH key at creation.
2. **Prepare it** (as root, once; the rebuilt server only has `root` and your SSH key):
   ```bash
   adduser --disabled-password --gecos '' deploy && usermod -aG sudo deploy
   rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
   apt update && apt install -y docker.io docker-compose-v2 ufw unattended-upgrades
   usermod -aG docker deploy
   ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw --force enable
   sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config && systemctl restart ssh
   ```
3. **DNS** (Squarespace): an `A` record `staging` → the server's IPv4 (and `AAAA` for IPv6 if you use it). Wait until `dig staging.naruadesign.com` shows it. Caddy gets the HTTPS certificate automatically, but only once DNS points at the server and ports 80/443 are open.
4. **Resend:** add and verify `naruadesign.com` (DNS records in Squarespace), create an API key. SMTP settings: host `smtp.resend.com`, port **`2465`** (Hetzner blocks 25 and 465; test with `timeout 6 bash -c '</dev/tcp/smtp.resend.com/2465' && echo open`), `SMTP_SECURE=true`, user `resend`, password = the API key. The domain must show **Verified** in Resend (DKIM/SPF/MX records on `resend._domainkey` and `send`, added in Squarespace) or Resend answers `550 domain is not verified`.
5. **Cloudflare Turnstile:** create a widget for `staging.naruadesign.com`; keep the **site key** (public) and **secret**.
6. **Stripe (test mode / sandbox):** follow skill `stripe-sandbox-setup`: 4 recurring Prices with lookup keys (`pro_monthly`, `pro_yearly`, `enterprise_monthly`, `enterprise_yearly`), 4 Payment Links redirecting to `https://staging.naruadesign.com/billing/success`, a restricted key (Subscriptions Write, Customers Read, Customer portal Write). The webhook comes in step 9.
7. **Twilio** (optional): without keys, texts are only written to the log.

## Part B: Server files

8. As `deploy` on the server:
   ```bash
   mkdir -p ~/narua-staging && cd ~/narua-staging
   openssl rand -hex 32     # use for APP_SECRET
   openssl rand -base64 32  # use for ENCRYPTION_KEY (never change it afterwards)
   openssl rand -hex 24     # use for POSTGRES_PASSWORD
   nano prod.env && chmod 600 prod.env
   ```
   `prod.env` (secrets stay here, never in GitHub or chat):
   ```
   NODE_ENV=production
   SITE_ADDRESS=staging.naruadesign.com
   APP_URL=https://staging.naruadesign.com
   POSTGRES_PASSWORD=...
   APP_SECRET=...
   ENCRYPTION_KEY=...
   SMTP_HOST=smtp.resend.com
   SMTP_PORT=2465                      # NOT 465: Hetzner blocks outgoing ports 25 and 465 (2465 is Resend's alternative, same secure connection)
   SMTP_SECURE=true
   SMTP_USER=resend
   SMTP_PASS=...                       # Resend API key
   MAIL_FROM=Narua Design <info@naruadesign.com>
   CONTACT_INBOX=info@naruadesign.com
   OWNER_EMAIL=...
   OWNER_PHONE=+1...
   TURNSTILE_SECRET=...
   VITE_TURNSTILE_SITE_KEY=...         # public site key (also needed by the compose file)
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_...     # from step 9
   STRIPE_LINK_PRO_MONTHLY=https://buy.stripe.com/test_...
   STRIPE_LINK_PRO_YEARLY=...
   STRIPE_LINK_ENTERPRISE_MONTHLY=...
   STRIPE_LINK_ENTERPRISE_YEARLY=...
   CLIENT_LOG=on                       # staging only: browser events in the log
   STAGING_USER=narua                  # the staging password gate
   STAGING_PASSWORD_HASH='...'         # from: docker run --rm caddy:2-alpine caddy hash-password  (keep the single quotes: the hash contains $)
   ```
   Check `.env.example` for any variable not listed here; the API refuses to start in production with development defaults and says which value is wrong.
9. **Stripe webhook:** Developers → Webhooks → add endpoint `https://staging.naruadesign.com/api/billing/webhook` with the 7 events listed in `CLAUDE.md` ("Webhook events to enable"), copy its signing secret into `STRIPE_WEBHOOK_SECRET`. (It works without the staging password by design.)

## Part C: Dry run on the server (no GitHub yet)

10. Prove the stack before automating it. From your Mac:
    ```bash
    scp -r deploy docker-compose.dev.yml deploy@SERVER:~/narua-staging/   # only the deploy/ folder is needed
    ```
    On the server, build from a clone (`git clone git@github.com:naruadesign/naruaDesign.git`, deploy key or HTTPS) and run:
    ```bash
    cd naruaDesign
    docker compose --env-file ~/narua-staging/prod.env -f deploy/docker-compose.prod.yml -f deploy/docker-compose.staging.yml up -d --build
    docker compose -p narua ps          # postgres, clamav, api healthy; migrate exited 0; web up
    curl -I https://staging.naruadesign.com/        # 401 without the password
    curl -I -u narua:YOURPASSWORD https://staging.naruadesign.com/api/health
    ```
    ClamAV needs a few minutes after first start; until then non-image uploads are refused (by design). This is the same stack that passed `npm run prod:local` locally (pages 200, health 200, Brotli, CSP).

## Part D: Automatic deploys from GitHub

11. **Staging password:** built in. The deploy adds `docker-compose.staging.yml` + `staging-gate.caddy` for the staging environment only (production never gets them). To try it by hand in step 10, add `-f deploy/docker-compose.staging.yml` to the `docker compose` command. Without a password you get 401; `/api/billing/webhook` answers without one (Stripe).
12. **Push the code.** Nothing is committed yet: say "commit" and I will commit in logical groups (`feat:`, `docs:`, `chore:`) and push to `main` of `git@github.com:naruadesign/naruaDesign.git` (already the `origin` remote). Pushing to `main` starts CI, then the deploy.
13. **GitHub → Settings → Environments → `staging`:**
    - Secrets: `DEPLOY_HOST` (server IP), `DEPLOY_USER` (`deploy`), `DEPLOY_SSH_KEY` (a private key made only for deploys: `ssh-keygen -t ed25519 -f deploy_key`, public half into `~deploy/.ssh/authorized_keys`), `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan SERVER_IP`).
    - Variables: `DEPLOY_DIR` (`/home/deploy/narua-staging`), `VITE_TURNSTILE_SITE_KEY` (staging site key).
    - GitHub → Packages: make sure the workflow's token may write `ghcr.io/naruadesign/*` (Settings → Actions → Workflow permissions: read and write).
14. **Deploy:** push to `main` (or run the "Deploy" workflow by hand). The pipeline runs `npm run check` equivalents, builds the multi-arch API image, builds the staging web image (public Turnstile key baked in), copies the compose file, pulls and restarts with `docker compose up -d --no-build`. Migrations run automatically in the one-off `migrate` container before the API starts.

## Part E: First sign-in and smoke test

15. Create the first owner: register on staging, activate by email, then on the server:
    ```bash
    docker compose -p narua-staging exec api node dist/scripts/promote.js you@example.com owner
    ```
    Sign in, set up the authenticator app (2FA is mandatory for admins) and save the recovery codes.
16. Walk `docs/MANUAL_TEST_FLOW.md` against staging, in this order: public pages and legal placeholders; contact form (real Turnstile + email arrives); register / activate / reset password (real Resend email); free trial; Stripe test purchase with card `4242 4242 4242 4242` (webhook delivers, dashboard unlocks, cancel works); client task with attachments (ClamAV: try the EICAR test file, it must be refused); admin update flow (draft, post, History); chat emails.
17. Watch it: `docker compose -p narua-staging logs -f api` and the activity log in the `logs` volume (`docker compose -p narua-staging exec api ls /data/logs`).

## Part F: Before calling staging "ready"

- Backups: nightly `pg_dump` plus the `uploads` volume to a Storage Box (not built yet).
- Uptime monitoring on `/api/health` (not set up yet).
- Fill the legal placeholders (`apps/web/app/content/legal/*.md`) and confirm the yearly prices (see open questions).
- Run the `security-reviewer` agent and fix findings (recommended before staging).

## Rollback

Every deploy is tagged `sha-<commit>`. On the server: `export API_IMAGE=ghcr.io/naruadesign/naruadesign-api:sha-OLD WEB_IMAGE=ghcr.io/naruadesign/naruadesign-web:staging-sha-OLD ENV_FILE=$PWD/prod.env && docker compose -p narua-staging --env-file prod.env -f docker-compose.prod.yml up -d --no-build`. Migrations only move forward, so restore a database backup if a migration must be undone.

## Troubleshooting (learned during the first staging deploy)

- **`scp … No such file or directory` in "Roll out":** `~deploy/narua-staging/` or its `prod.env` is missing. Create it as the `deploy` user, not as `root` (a root login puts it in `/root`).
- **Contact form email "Connection timeout":** outgoing port 465 is blocked by Hetzner; use `SMTP_PORT=2465`.
- **`550 The naruadesign.com domain is not verified`:** verify the domain in Resend (DNS records above).
- **Restarting a service by hand:** the stack needs the deploy's image names, so export them first (`API_IMAGE`/`WEB_IMAGE` from `docker inspect narua-staging-api-1 --format '{{.Config.Image}}'`, and `ENV_FILE`), otherwise Compose tries to pull a non-existent `narua-api`. `prod.env` changes only take effect when the container is recreated (`up -d --no-build --force-recreate api`).
- **Where things live:** config in `~/narua-staging/`, data in Docker volumes `narua-staging_{pgdata,uploads,logs,clamdb,caddy_data}`, the activity log in the `logs` volume (`docker compose -p narua-staging exec api tail -f /data/logs/narua-$(date -u +%F).log`).
