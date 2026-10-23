---
name: local-staging
description: Test a change the way production runs it, on the owner's Mac (npm run prod:local: the production Docker images, Caddy, Postgres, ClamAV on http://localhost:8080), including Stripe webhooks through the Stripe CLI. Use before any deployment, or when the owner asks to "test on staging".
---

# Staging on the Mac

Owner decision (2026-10-20; do not re-ask): there is **one server**, which runs production (behind a password until launch). **Staging = `npm run prod:local` on the Mac.** Full guide: `docs/LOCAL_STAGING.md`.

- **Start:** `npm run services:up` (Mailpit) then `npm run prod:local`; open `http://localhost:8080`, mail in `http://localhost:8025`. Stop: `npm run prod:local:down`; wipe its data: `docker compose -p narua down -v`. Project name is `narua`, containers `narua-<service>-1`.
- **Settings:** `deploy/local.env` (git-ignored, copy of `deploy/local.env.example`): a real Turnstile widget allowing `localhost` (production mode refuses the test keys), Stripe **test** key + four **local-only** Payment Links (redirect `http://localhost:8080/billing/success`), `STRIPE_WEBHOOK_SECRET` from `stripe listen --forward-to localhost:8080/api/billing/webhook` (changes with every CLI login; recreate the container after changing it). Mail goes to Mailpit.
- **Its database is separate** from `npm run dev`: make the owner with `docker compose -p narua exec api node dist/scripts/promote.js <email> owner`.
- **Needs:** Docker Desktop with ≥ 4 GB memory (ClamAV ~2 GB); the first start downloads ClamAV's virus database and the 127 MB location database.
- **Cannot show** (so the pre-launch phase on the server covers it): real HTTPS/DNS, Hetzner network limits (SMTP 465 is blocked), amd64 images, real inbox delivery, real cards.
- Never read or print `deploy/local.env` secrets. Run `verify-all` as well; this skill is the manual end-to-end step before `production-launch`.
