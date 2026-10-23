# Production release: step by step (manual)

Written for: the owner, who runs every command by hand. Nothing is deployed by GitHub any more: there are no deploy workflows, no container registry and no deploy keys. You build on your Mac, copy one folder to the server, and run one script there.

```
 YOUR MAC                                              HETZNER SERVER (5.78.220.73, x86_64)
 ───────────────────────────────                       ──────────────────────────────────────
 1. npm run release:build   ─► release/<version>/
 2. npm run release:upload  ─── ssh / rsync ───────►   ~/narua-production/releases/<version>/
                                                       3. ./install.sh  (load images, start, health check)
                                                       4. check, then done  (./rollback.sh if not)
```

**What a release is:** a folder `release/<version>/` (git-ignored) with the API image, the web image, the compose files, the helper scripts and checksums. The release name looks like `naruaDesign-20261023-1015-1.4.0-login-fix` (UTC date, UTC time, semantic version, optional name). The images are built on your Mac for the server's CPU (`linux/amd64`), so the server never compiles anything.

| File                                              | Where it runs | What it does                                                  |
| ------------------------------------------------- | ------------- | ------------------------------------------------------------- |
| `deploy/release/build.sh` (`release:build`)       | Mac           | checks, builds both images, writes `release/<version>/`       |
| `deploy/release/upload.sh` (`release:upload`)     | Mac           | copies the newest release folder to the server                |
| `deploy/release/install.sh`                       | server        | verifies, loads images, starts the stack, waits for health    |
| `deploy/release/rollback.sh`                      | server        | reinstalls the previous release                               |
| `deploy/backup.sh`                                | server        | database dump + uploaded files (travels inside every release) |
| `deploy/release.env` (you create it, git-ignored) | Mac           | the public Turnstile key and the server CPU for the build     |

Server layout after the first release:

```
~/narua-production/
  prod.env              the settings and secrets (you create it, part 2; never in git)
  current, previous     the running and the previous version (written by install.sh)
  gate                  true/false: was the last install behind the password
  releases/<version>/   the three newest releases (older ones are deleted by install.sh)
~/backups/              database and upload backups (part 6)
```

---

## Part 1: Once, on your Mac

1. Install Docker Desktop and start it. Node 22: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`.
2. SSH access to the server works without a password prompt for the `deploy` user: `ssh deploy@5.78.220.73 'echo ok'` prints `ok`. (If your SSH key is not set up, add it: `ssh-copy-id deploy@5.78.220.73`.)
3. Create the build settings file:

   ```bash
   cd ~/Documents/production/naruaDesign
   cp deploy/release.env.example deploy/release.env
   nano deploy/release.env      # VITE_TURNSTILE_SITE_KEY = public key of the naruadesign.com widget
   ```

   `PLATFORM=linux/amd64` is right for the current Hetzner server. Use `linux/arm64` only for a Hetzner CAX (ARM) server. Building amd64 on an Apple-silicon Mac is emulated, so the **first** build takes about 10 to 20 minutes; later ones are faster.

## Part 2: Once, on the server (skip if the server already runs Narua)

New server from scratch (Ubuntu, as `root`):

```bash
adduser --disabled-password --gecos '' deploy && usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
apt update && apt install -y docker.io docker-compose-v2 rsync ufw unattended-upgrades
usermod -aG docker deploy
ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw --force enable
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config && systemctl restart ssh
```

At least 4 GB RAM (ClamAV needs 1.5 to 2 GB). DNS: `A` records for `naruadesign.com` and `www` pointing at the server; check with `dig +short A naruadesign.com`. Other accounts (Resend email, Turnstile, Stripe, Twilio): [`STAGING.md`](STAGING.md) Part A and skill `stripe-sandbox-setup`.

Then, as `deploy` (never as root), create the settings file. **It holds the secrets: type them on the server, never in chat or git.**

```bash
ssh deploy@5.78.220.73
mkdir -p ~/narua-production/releases ~/backups && cd ~/narua-production
openssl rand -hex 24      # POSTGRES_PASSWORD
openssl rand -hex 32      # APP_SECRET
openssl rand -base64 32   # ENCRYPTION_KEY  (never change it afterwards: it encrypts the admins' 2FA secrets)
docker run --rm caddy:2-alpine caddy hash-password   # STAGING_PASSWORD_HASH (the pre-launch password)
nano prod.env && chmod 600 prod.env
```

`prod.env`:

```
NODE_ENV=production
SITE_ADDRESS=naruadesign.com
APP_URL=https://naruadesign.com
POSTGRES_PASSWORD=...
APP_SECRET=...
ENCRYPTION_KEY=...
SMTP_HOST=smtp.resend.com
SMTP_PORT=2465              # not 465: Hetzner blocks 25 and 465
SMTP_SECURE=true
SMTP_USER=resend
SMTP_PASS=...               # Resend API key
MAIL_FROM=Narua Design <info@naruadesign.com>
CONTACT_INBOX=info@naruadesign.com
OWNER_EMAIL=...
OWNER_PHONE=+1...
TURNSTILE_SECRET=...
VITE_TURNSTILE_SITE_KEY=... # the same public key as in deploy/release.env (compose requires it to be set)
STRIPE_SECRET_KEY=...       # sk_test_/rk_test_ before launch, rk_live_ after
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_LINK_PRO_MONTHLY=...
STRIPE_LINK_PRO_YEARLY=...
STRIPE_LINK_ENTERPRISE_MONTHLY=...
STRIPE_LINK_ENTERPRISE_YEARLY=...
STAGING_USER=narua          # the pre-launch password gate (used only with --gate)
STAGING_PASSWORD_HASH='...' # keep the single quotes: the hash contains $
```

Optional: `TWILIO_*` and the rest of the variables listed in `apps/api/src/config/env.ts`. The API refuses to start in production with development defaults and names the wrong value in its log. Stripe webhook: `https://naruadesign.com/api/billing/webhook`, payload style **Snapshot**, the 7 events from `CLAUDE.md`.

If you are coming from the old GitHub-deployed stack, nothing changes on the server: same `~/narua-production/prod.env`, same project name (`narua-production`), same data volumes. The old `docker-compose.prod.yml` etc. in `~/narua-production/` are no longer used and can be deleted after your first manual release.

## Part 3: Build a release (Mac)

Commit your work first (a release should come from committed code), then:

```bash
cd ~/Documents/production/naruaDesign
npm run release:build                          # semver from package.json (1.0.0)
npm run release:build -- 1.4.0                 # semantic version
npm run release:build -- 1.4.0 "login fix"     # + name  →  naruaDesign-20261023-1015-1.4.0-login-fix
```

The folder is `naruaDesign-<UTC date>-<UTC time>-<semver>[-<name>]`. The version must be `MAJOR.MINOR.PATCH` (a leading `v` and a suffix such as `-rc.1` are accepted); without an argument the `version` in the root `package.json` is used. The name becomes a lowercase slug. The git commit (with `-dirty` if you had uncommitted changes) is written to the `COMMIT` file inside. Pick the number by the usual rule: PATCH for fixes, MINOR for new features, MAJOR for breaking changes. The folder name is also the Docker image tag and what `~/narua-production/current` shows.

It runs `npm run check` (lint, types, tests, build), builds both images for the server, and prints `Release ready: release/<version>`. If a check fails nothing is built; fix it and run again. `SKIP_CHECK=1 npm run release:build` skips the checks (only if you just ran them). Look inside to confirm:

```bash
ls -lh release/*/        # api.tar.gz, web.tar.gz, compose files, install.sh, rollback.sh, backup.sh, SHA256SUMS, VERSION
```

## Part 4: Upload (Mac)

```bash
npm run release:upload                          # the newest folder in release/
npm run release:upload -- <version>             # or a specific one
```

It copies the folder to `deploy@5.78.220.73:~/narua-production/releases/<version>/` (rsync, resumable). Another server: `NARUA_SERVER=deploy@HOST npm run release:upload`.

**Doing it with plain commands instead** (same result):

```bash
ssh deploy@5.78.220.73 'mkdir -p ~/narua-production/releases'
scp -r release/<version> deploy@5.78.220.73:narua-production/releases/
```

## Part 5: Install (server)

1. **Back up first, except on the very first release.** Before the first install there is no database yet, so `backup.sh` stops with "No container … nothing to back up": that is expected, **skip this step and go to step 2.** From the second release on, always back up before installing, especially when the release has a database migration:

   ```bash
   ssh deploy@5.78.220.73
   ~/narua-production/releases/<version>/backup.sh narua-production ~/backups
   ```

2. **Install.** Pre-launch (password in front of the site, Stripe test mode):

   ```bash
   cd ~/narua-production/releases/<version>
   ./install.sh --gate
   ```

   After launch (public): `./install.sh --no-gate`. You must pick one on purpose; there is no default, so the password can never be dropped by accident.

   What it does: verifies the checksums → loads the two images into Docker → starts Postgres, ClamAV, runs the **database migrations**, starts the API and the web server → waits up to 3 minutes for the API to report healthy → records the version in `~/narua-production/current` → deletes releases older than the newest three. The first start takes a few extra minutes (virus database, location database, HTTPS certificate).

3. **Check:**

   ```bash
   docker compose -p narua-production ps -a --format 'table {{.Service}}\t{{.State}}\t{{.Health}}'
   # postgres, clamav, api healthy; migrate "exited"; web running
   curl -I https://naruadesign.com/                              # 401 with the gate, 200 without
   curl -I -u narua:PASSWORD https://naruadesign.com/api/health  # 200 (drop -u after launch)
   curl -sI https://www.naruadesign.com/ | grep -i '^location'   # https://naruadesign.com/
   docker compose -p narua-production logs --tail 50 api
   ```

   Then open the site and test the thing you changed. The activity log is in the `logs` volume (`docker compose -p narua-production exec api ls /data/logs`).

4. **Owner account (first release only):** register on the site, activate by email, then
   `docker compose -p narua-production exec api node dist/scripts/promote.js you@example.com owner`, set up the authenticator app and save the recovery codes.

## Part 6: Backups and restore (server)

```bash
~/narua-production/releases/<version>/backup.sh narua-production ~/backups     # by hand
```

Nightly at 03:15 (`crontab -e`; put a stable copy of the script outside `releases/`, because old release folders are deleted):

```bash
cp ~/narua-production/releases/<version>/backup.sh ~/narua-production/backup.sh
15 3 * * * /home/deploy/narua-production/backup.sh narua-production /home/deploy/backups >> /home/deploy/backups/backup.log 2>&1
```

It keeps 14 days. A backup on the same disk does not survive a dead disk: copy to a Hetzner Storage Box with `BACKUP_REMOTE=uXXXX@uXXXX.your-storagebox.de:narua/` in front of the command.

**Restore** (rehearse once on a scratch database before you need it):

```bash
# check a dump without touching production
docker exec narua-production-postgres-1 psql -U narua -d postgres -c "create database restore_test"
gunzip -c ~/backups/db-YYYYMMDDTHHMMSSZ.sql.gz | docker exec -i narua-production-postgres-1 psql -U narua -d restore_test -q -v ON_ERROR_STOP=1
docker exec narua-production-postgres-1 psql -U narua -d restore_test -c "select count(*) from users"
docker exec narua-production-postgres-1 psql -U narua -d postgres -c "drop database restore_test"

# real restore: stop the API, replay into the real database and uploads, start it again
docker stop narua-production-api-1
gunzip -c ~/backups/db-….sql.gz | docker exec -i narua-production-postgres-1 psql -U narua -d narua -q -v ON_ERROR_STOP=1
docker run --rm -v narua-production_uploads:/data -v ~/backups:/backup alpine sh -c 'cd /data && tar xzf /backup/uploads-….tar.gz'
docker start narua-production-api-1
```

## Part 7: Roll back (server)

```bash
cd ~/narua-production/releases/<any version still there>
./rollback.sh                 # the version that ran before the current one (see ~/narua-production/previous)
./rollback.sh <version>       # or a specific one: ls ~/narua-production/releases
```

It reinstalls that release with the same gate setting as last time. **Migrations only move forward.** If the bad release changed the database in a way the old code cannot read, restore the backup you took in Part 5 step 1 (Part 6, "real restore") after the rollback.

If `install.sh` itself fails (the API never becomes healthy) the previous containers have already been replaced; run `rollback.sh` and read the logs: `docker compose -p narua-production logs --tail 100 migrate api`.

## Part 8: Launch day

Do everything above with `--gate` first and test with Stripe **test** cards ([`MANUAL_TEST_FLOW.md`](MANUAL_TEST_FLOW.md)). Before launch tick: legal text filled and read by a lawyer; backups running and a restore tested; uptime monitoring on `https://naruadesign.com/api/health`; `security-reviewer` findings fixed; Stripe live Prices (lookup keys `pro_monthly`, `pro_yearly`, `enterprise_monthly`, `enterprise_yearly`), live Payment Links (redirect `https://naruadesign.com/billing/success`), restricted live key and live webhook ready.

1. Back up: `backup.sh narua-production ~/backups`.
2. Wipe the test data (**irreversible**; there are no real customers yet):

   ```bash
   cd ~/narua-production/releases/$(cat ~/narua-production/current)
   docker compose -p narua-production down
   docker volume rm narua-production_pgdata narua-production_uploads
   ```

3. Put the live Stripe values in `~/narua-production/prod.env`: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, the four `STRIPE_LINK_*`. Keep a copy of the test values if you want to test again.
4. Reinstall the same release **without the gate**: `cd ~/narua-production/releases/$(cat ~/narua-production/current) && ./install.sh --no-gate` (or build and upload a newer release first).
5. Check: `curl -I https://naruadesign.com/` is `200` without a password; `www` redirects; register the owner again and promote it; send the contact form; make one small real purchase, see the plan on the dashboard, cancel it in Account settings and refund it in Stripe; open Analytics.

## Part 9: Every release after launch (short version)

```bash
# Mac
npm run release:build -- 1.4.1 "short name" && npm run release:upload
# server
ssh deploy@5.78.220.73
~/narua-production/backup.sh narua-production ~/backups
cd ~/narua-production/releases/<version> && ./install.sh --no-gate
docker compose -p narua-production ps -a
```

## Troubleshooting

| Symptom                                                                      | Cause and fix                                                                                                          |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `build.sh`: `Set VITE_TURNSTILE_SITE_KEY`                                    | create `deploy/release.env` (part 1 step 3)                                                                            |
| `exec format error` when a container starts                                  | wrong `PLATFORM` for the server: `uname -m` on the server says `x86_64` (amd64) or `aarch64` (arm64); rebuild          |
| `install.sh`: `Missing …/prod.env` or `CHANGE_ME`                            | create or finish `~/narua-production/prod.env` (part 2)                                                                |
| `install.sh`: checksum `FAILED`                                              | the upload was cut short; run `npm run release:upload` again (rsync resumes)                                           |
| `set POSTGRES_PASSWORD` / `set SITE_ADDRESS` / `set VITE_TURNSTILE_SITE_KEY` | the variable is missing in `prod.env`                                                                                  |
| API never healthy                                                            | `docker compose -p narua-production logs --tail 100 migrate api`: production refuses weak or missing settings          |
| Browser says certificate error right after the first start                   | Caddy is still getting the certificate (DNS must point at the server, ports 80/443 open); wait a minute                |
| Non-image uploads refused ("temporarily unavailable")                        | ClamAV is still loading its virus database after a start; wait a few minutes                                           |
| Server disk full                                                             | `docker system df`; `docker image prune -a` removes unused images (the three newest releases are kept by `install.sh`) |
