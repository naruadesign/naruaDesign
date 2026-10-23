---
name: production-launch
description: Deploy to production on the single Hetzner server, run the pre-launch (password-protected, Stripe test mode) phase, launch publicly, back up, restore and roll back. Use when the owner asks how or when to deploy to production, to go live, to take a backup, or to switch the gate or the Stripe keys.
---

**2026-10-23: deployment is MANUAL.** There are no GitHub deploy workflows, registry or deploy keys any more; the switches below (`DEPLOY_PRODUCTION`, `PRODUCTION_GATE`) no longer exist. The procedure is `docs/Production_Release.md`: `npm run release:build` (Mac) → `npm run release:upload` → on the server `./install.sh --gate|--no-gate` (gate = password, chosen explicitly) → `./rollback.sh`. Scripts: `deploy/release/{build,upload,install,rollback}.sh`. Keep that doc in step with the scripts.

# Production (one server)

Owner decisions (2026-10-20; do not re-ask): one Hetzner server = **production only**; until launch it runs **behind the password gate with Stripe in test mode** (the pre-launch phase doubles as staging on the real server); day-to-day testing on the Mac (`local-staging`). Full runbook: `docs/PRODUCTION.md`; server and pipeline reference: `docs/SERVER_AND_DEPLOYMENT.md`.

## Switches (GitHub → repository Variables)

`DEPLOY_PRODUCTION=true` (production job runs, after the owner approves the `production` environment), `PRODUCTION_GATE=true` (adds `deploy/docker-compose.staging.yml` + `staging-gate.caddy`: basic auth, only `/api/billing/webhook` open, `noindex`; remove at launch), `DEPLOY_STAGING=true` (only with a second server; otherwise unset: staging and production cannot share ports 80/443). Files: `.github/workflows/deploy.yml` (jobs, `if:` conditions), `deploy-env.yml` (one environment's rollout; adds the gate, and for production `deploy/docker-compose.production.yml` + `www-redirect.caddy`), `deploy/backup.sh`.

## Server layout

`/home/deploy/narua-production/` (prod.env mode 600, compose files, backup.sh), compose project `narua-production`, volumes `narua-production_{pgdata,uploads,logs,geoip,clamdb,caddy_data,caddy_config}`, containers `narua-production-<service>-1`. `prod.env` keeps `STAGING_USER` / `STAGING_PASSWORD_HASH` while the gate is on; no `CLIENT_LOG`. `SITE_ADDRESS=naruadesign.com`, `APP_URL=https://naruadesign.com`; `www` redirects to the bare domain.

## Rules

- **Never** wipe volumes, change `ENCRYPTION_KEY`, or remove the gate without the owner's explicit say-so; wiping (`docker volume rm …`) is only for the launch day while there are no real customers.
- Launch order: back up → wipe test data → live Stripe keys/links/webhook (Snapshot payload!) → `PRODUCTION_GATE=false` → deploy + approve → verify (no password, `www` redirect, contact mail, one small real purchase cancelled and refunded) → owner account again.
- Before every release: test on the Mac, run `verify-all`, **back up**, push, approve, verify; roll back by redeploying the previous image tag (migrations only move forward; the backup undoes them).
- Backups: `deploy/backup.sh narua-production ~/backups` (database dump + uploads archive, 14 days kept, `BACKUP_REMOTE=` for a Storage Box). Rehearse a restore on a scratch database (commands in `docs/PRODUCTION.md`).
- Never ask for or print secrets; the owner types them on the server (`prod.env`) and in GitHub. Never commit or push unless asked; a push to `main` starts the pipeline.
