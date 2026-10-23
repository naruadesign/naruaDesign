# Production runbook (one server)

> **Update 2026-10-23: deployment is manual.** The GitHub deploy workflows, the container registry (ghcr.io) and the deploy keys were removed. Releases are built on the Mac and copied to the server by hand; the one current procedure is [`Production_Release.md`](Production_Release.md). Anything below about GitHub Actions, `DEPLOY_*` variables, `PRODUCTION_GATE` or `ghcr.io` images is historical.

> Decision (2026-10-20): there is **one Hetzner server**. It runs **production only**. Until launch it is locked behind a password (the same gate staging used), with Stripe in **test mode**: that is the "staging on the real server" phase. Day-to-day testing happens on your Mac ([`LOCAL_STAGING.md`](LOCAL_STAGING.md)). How the server is built and how the pipeline works: [`SERVER_AND_DEPLOYMENT.md`](SERVER_AND_DEPLOYMENT.md); how it was first prepared: [`STAGING.md`](STAGING.md) Parts A to C.

## The switches (GitHub → repository → Settings → Secrets and variables → Actions → Variables)

| Variable                     | Meaning                                                                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DEPLOY_PRODUCTION` = `true` | Production is deployed by the pipeline (it waits for your approval on the `production` environment)                                                         |
| `PRODUCTION_GATE` = `true`   | Production is behind the password (basic auth; only the Stripe webhook is open). **Set to `false` or delete it to launch.**                                 |
| `DEPLOY_STAGING` = `true`    | Also deploy a **staging** stack. Leave unset on a single server: staging and production both need ports 80 and 443. Use it only if you add a second server. |

## Phase 1: turn the server from staging into pre-launch production

Do this once. Staging (`staging.naruadesign.com`) goes away; its stack is stopped.

1. **GitHub variables:** `DEPLOY_PRODUCTION=true`, `PRODUCTION_GATE=true`; do **not** set `DEPLOY_STAGING`.
2. **GitHub environment `production`** (Settings → Environments → New): add yourself under **Required reviewers**. Secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` (the same values as the `staging` environment: same server, same deploy key). Variables: `DEPLOY_DIR=/home/deploy/narua-production`, `VITE_TURNSTILE_SITE_KEY` (the public key of a Turnstile widget whose hostnames are `naruadesign.com` and `www.naruadesign.com`).
3. **DNS** (Squarespace): `A` for `naruadesign.com` and `A` for `www` to `5.78.220.73` (and `AAAA` to the server's IPv6 address if you use it). Leave the Google mail and Resend records alone. Check: `dig +short A naruadesign.com` and `www.naruadesign.com`.
4. **Stripe (still the sandbox):** in each Payment Link set the redirect to `https://naruadesign.com/billing/success`, and move the webhook to `https://naruadesign.com/api/billing/webhook` (payload style **Snapshot**; a new destination gives a new `whsec_…`).
5. **The settings file on the server**, as the `deploy` user (never as root):

   ```bash
   ssh deploy@5.78.220.73
   mkdir -p ~/narua-production && cp ~/narua-staging/prod.env ~/narua-production/prod.env && chmod 600 ~/narua-production/prod.env
   cd ~/narua-production
   sed -i "s|^SITE_ADDRESS=.*|SITE_ADDRESS=naruadesign.com|; s|^APP_URL=.*|APP_URL=https://naruadesign.com|; /^CLIENT_LOG=/d" prod.env
   # a fresh stack with fresh data: new internal secrets
   sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|; s|^APP_SECRET=.*|APP_SECRET=$(openssl rand -hex 32)|; s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -base64 32)|" prod.env
   nano prod.env     # set VITE_TURNSTILE_SITE_KEY, TURNSTILE_SECRET (the naruadesign.com widget) and STRIPE_WEBHOOK_SECRET (step 4)
   grep -c CHANGE_ME prod.env    # must print 0
   ```

   `STAGING_USER` and `STAGING_PASSWORD_HASH` stay: they are the pre-launch password (the same login as staging had).

6. **Free the ports:** `docker compose -p narua-staging down` (stops the staging containers; the data volumes stay until you delete them with `docker volume rm narua-staging_pgdata narua-staging_uploads`).
7. **Deploy:** push to `main`, or Actions → **Deploy** → Run workflow. The checks and the image build run; the **production** job then waits: open the run, **Review deployments**, tick `production`, **Approve**. The first start takes a few minutes (virus database, location database, HTTPS certificate).
8. **Check it** (replace the password):

   ```bash
   curl -I https://naruadesign.com/                                  # 401: the gate works
   curl -I -u narua:PASSWORD https://naruadesign.com/api/health      # 200
   curl -sI https://www.naruadesign.com/ | grep -i '^location'       # → https://naruadesign.com/
   ssh deploy@5.78.220.73 'docker compose -p narua-production ps -a --format "table {{.Service}}\t{{.State}}\t{{.Health}}"'
   ```

9. **Owner account:** register on `https://naruadesign.com`, activate by email, then `docker compose -p narua-production exec api node dist/scripts/promote.js you@example.com owner` (from `~/narua-production`), set up the authenticator app, save the recovery codes.
10. **Test everything** with Stripe **test** cards ([`MANUAL_TEST_FLOW.md`](MANUAL_TEST_FLOW.md)), including the contact form email, a test purchase and cancel, a client task with an attachment, and Analytics.

## Phase 2: before launch (all must be ticked)

- [ ] Legal text filled in (`apps/web/app/content/legal/terms.md`, `privacy.md`: company name, address, governing law, retention periods) and read by a lawyer, including the website-statistics section.
- [ ] Yearly prices decided (the app shows 12 × monthly − 10%: $20,520 and $52,920) and the same amounts in the Stripe live Prices.
- [ ] **Backups running** (see "Backups" below) and a **restore tested** on a scratch database.
- [ ] Uptime monitoring on `https://naruadesign.com/api/health` (a service that can send you an email or text).
- [ ] The `security-reviewer` agent has reviewed the app and its findings are fixed.
- [ ] **Stripe live** is ready: the 4 recurring Prices with lookup keys (`pro_monthly`, `pro_yearly`, `enterprise_monthly`, `enterprise_yearly`), the 4 live Payment Links (redirect `https://naruadesign.com/billing/success`), a restricted live key, and a live webhook (**Snapshot**, the 7 events).
- [ ] Twilio is set up (or you accept that failed-payment texts are only logged).

## Phase 3: launch day

1. **Back up** the pre-launch state (you can keep it): `~/narua-production/backup.sh narua-production ~/backups`.
2. **Wipe the test data.** There are no real customers yet, so start clean (**irreversible**):

   ```bash
   cd ~/narua-production
   docker compose -p narua-production down
   docker volume rm narua-production_pgdata narua-production_uploads
   ```

3. **Live Stripe values** in `~/narua-production/prod.env`: `STRIPE_SECRET_KEY` (`rk_live_…`), `STRIPE_WEBHOOK_SECRET` (the live endpoint's `whsec_…`), the four `STRIPE_LINK_*` (live links). Keep a copy of the test values somewhere safe if you will want to test again later.
4. **Remove the password:** GitHub → Variables → set `PRODUCTION_GATE` to `false` (or delete it). Run **Deploy** again and approve it. The containers are recreated without the gate.
5. **Check:**
   - `curl -I https://naruadesign.com/` answers `200` without a password; `www` redirects.
   - Register the owner account again (the data was wiped), promote it, set up 2FA.
   - Send the contact form; check the email arrives.
   - Make **one small real purchase** with a real card, confirm the plan appears on the dashboard, cancel it in Account settings, and refund it in Stripe.
   - Open Analytics: your first visits appear.
6. **Tell people.**

## Backups

`deploy/backup.sh` (copied to the server by every deploy) dumps the database and archives the uploaded files into `~/backups`, keeps the last 14 days, and can copy them off the server.

```bash
~/narua-production/backup.sh narua-production ~/backups           # by hand
crontab -e                                                         # every night at 03:15 (server time)
15 3 * * * /home/deploy/narua-production/backup.sh narua-production /home/deploy/backups >> /home/deploy/backups/backup.log 2>&1
```

**Off the server** (a backup on the same disk does not survive a dead disk): rent a Hetzner Storage Box, give the `deploy` user an SSH key for it, and add `BACKUP_REMOTE=uXXXXXX@uXXXXXX.your-storagebox.de:narua/` in front of the cron command (`BACKUP_REMOTE=… /home/deploy/narua-production/backup.sh …`).

**Restoring a backup** (rehearse this once on a scratch database before you need it):

```bash
# scratch database, to check a dump without touching production
docker exec narua-production-postgres-1 psql -U narua -d postgres -c "create database restore_test"
gunzip -c ~/backups/db-YYYYMMDDTHHMMSSZ.sql.gz | docker exec -i narua-production-postgres-1 psql -U narua -d restore_test -q -v ON_ERROR_STOP=1
docker exec narua-production-postgres-1 psql -U narua -d restore_test -c "select count(*) from users"
docker exec narua-production-postgres-1 psql -U narua -d postgres -c "drop database restore_test"

# real restore: stop the API, replay into the real database, start it again
docker stop narua-production-api-1
gunzip -c ~/backups/db-….sql.gz | docker exec -i narua-production-postgres-1 psql -U narua -d narua -q -v ON_ERROR_STOP=1
docker run --rm -v narua-production_uploads:/data -v ~/backups:/backup alpine sh -c 'cd /data && tar xzf /backup/uploads-….tar.gz'
docker start narua-production-api-1
```

## Every release after launch

1. Test it on your Mac ([`LOCAL_STAGING.md`](LOCAL_STAGING.md)) and run `verify-all`.
2. **Back up** (`backup.sh`), especially before a release with a database migration.
3. Push to `main`; the checks run; **approve** the production deployment on GitHub.
4. Check `ps`, the health URL, and the thing you changed. Watch the activity log for a few minutes.
5. **Roll back** if needed: redeploy the previous image tag ([`SERVER_AND_DEPLOYMENT.md`](SERVER_AND_DEPLOYMENT.md) §5.4). Migrations only move forward: if one must be undone, restore the backup from step 2.

## Later: a second server for staging

When you can afford it: create the server as in [`STAGING.md`](STAGING.md), set `DEPLOY_STAGING=true`, and the pipeline deploys staging first and production after your approval, as originally designed.
