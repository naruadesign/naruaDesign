# Staging on your Mac (`npm run prod:local`)

With one server, the server is **production** (behind a password until launch, see [`PRODUCTION.md`](PRODUCTION.md)). **Staging is your Mac**: `npm run prod:local` runs the same Docker images, Caddy, Postgres and ClamAV as production on `http://localhost:8080`. Use it for every change before it goes to the server.

> The `npm run dev` setup (ports 5173/4000) is for writing code. `prod:local` is for **checking** it: compiled and minified builds, the production safety checks, Caddy's headers and CSP, ClamAV, the location database, real Stripe webhooks.

## One-time set-up

1. **Docker Desktop** with at least **4 GB of memory** (Settings → Resources): ClamAV alone needs about 2 GB.
2. `cp deploy/local.env.example deploy/local.env` (git-ignored; never commit it).
3. Fill in `deploy/local.env`:

| Setting                                       | What to put                                                                                                                                       | Why                                                                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | A Cloudflare Turnstile widget whose allowed hostnames include `localhost`                                                                         | Production mode refuses Cloudflare's always-pass test keys. Without a real widget the contact form is rejected (everything else works). |
| `STRIPE_SECRET_KEY`                           | A restricted **test** key (`rk_test_…`): Subscriptions Write, Customers Read, Customer portal Write                                               | The same Stripe sandbox as the server's pre-launch phase is fine                                                                        |
| `STRIPE_LINK_*` (4)                           | **Local-only Payment Links**: in Stripe duplicate each Payment Link and set its after-payment redirect to `http://localhost:8080/billing/success` | A Payment Link has only one redirect address, so the server's links cannot be reused                                                    |
| `STRIPE_WEBHOOK_SECRET`                       | The `whsec_…` printed by `stripe listen` (see below)                                                                                              | Changes every time you log in again with the CLI                                                                                        |
| Mail                                          | Leave as is: mail goes to **Mailpit** (`http://localhost:8025`)                                                                                   | To test real delivery set the Resend values (`SMTP_HOST=smtp.resend.com`, port `2465`, …) instead                                       |

Everything else in the file already has working local values.

## Every time

```bash
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
npm run services:up        # Mailpit (and the dev Postgres); needed for the mail
npm run prod:local         # builds and starts the stack on http://localhost:8080
```

The first start takes a few minutes: ClamAV downloads its virus database and the API downloads the 127 MB visitor-location database. Check with `docker compose -p narua ps` (everything `healthy`; `migrate` exited 0).

**Stripe webhooks** (second terminal):

```bash
stripe listen \
  --events checkout.session.completed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,customer.subscription.trial_will_end,invoice.paid,invoice.payment_failed \
  --forward-to localhost:8080/api/billing/webhook
```

Put the printed `whsec_…` into `deploy/local.env` and run `npm run prod:local` again (a changed value needs the container recreated). Pay with the test card `4242 4242 4242 4242`; the listener shows `[200]` for each event.

**Your owner account.** The stack has its **own database** (inside Docker, not the one `npm run dev` uses):

```bash
# register on http://localhost:8080, open the activation mail in http://localhost:8025, then:
docker compose -p narua exec api node dist/scripts/promote.js you@example.com owner
```

**Looking at it**

```bash
docker compose -p narua logs -f api                                                # container output
docker compose -p narua exec api tail -f /data/logs/narua-$(date -u +%F).log       # the activity log
```

**Stop and reset**

```bash
npm run prod:local:down                 # stops it, keeps the data
docker compose -p narua down -v         # stops it AND deletes this local stack's database and uploads
```

## What to check before you deploy

Walk the relevant parts of [`MANUAL_TEST_FLOW.md`](MANUAL_TEST_FLOW.md) (section 12 is written for this stack). At minimum for every release:

- [ ] Public pages load, the dark/light toggle works, no console errors.
- [ ] Register → activate (Mailpit) → sign in → dashboard.
- [ ] Anything you changed, end to end.
- [ ] A test payment with the Stripe CLI listener running, if billing was touched.
- [ ] `npm run check`, `npm run test:db -w @narua/api`, `npm run test:e2e` all pass (see the `verify-all` skill).

## What this cannot show (and how it is covered)

| Not visible on your Mac                                                                | Covered by                                                                                                                    |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Real HTTPS certificate, DNS, Hetzner's network (for example the blocked SMTP port 465) | The **pre-launch phase** on the server: production behind a password, [`PRODUCTION.md`](PRODUCTION.md)                        |
| Apple-silicon (arm64) images versus the server's Intel/AMD (amd64)                     | The GitHub build makes amd64 images; the pre-launch phase runs them                                                           |
| Real delivery of email to inboxes (spam folders)                                       | Set the Resend values in `local.env`, or test on the server                                                                   |
| Real payments with a real card                                                         | One small live purchase at launch, cancelled afterwards                                                                       |
| Other people testing                                                                   | A temporary tunnel (for example Cloudflare Tunnel) to `localhost:8080`, only while you test; or the password-protected server |
