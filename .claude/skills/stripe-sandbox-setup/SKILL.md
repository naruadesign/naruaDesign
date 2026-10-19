---
name: stripe-sandbox-setup
description: Set up or debug Stripe (sandbox or live) for Narua - account, Prices with lookup keys, Payment Links, restricted key, webhook listener. Use when payments do not create a subscription, the webhook shows nothing, or a new environment needs Stripe.
---

# Stripe setup and debugging

Setup (test mode / sandbox first):

1. **One account for everything.** The sandbox the CLI is logged into (`stripe events list` prints `Running in <name> (acct_…)`), the Payment Links, the Prices and `STRIPE_SECRET_KEY` must all be the same account. If events are empty after a payment, the account is different.
2. **4 recurring Prices with lookup keys:** `pro_monthly`, `pro_yearly`, `enterprise_monthly`, `enterprise_yearly`. A Price without a key makes the app report an unknown price and save nothing.
3. **4 Payment Links**, recurring prices, **no trial** (the free trial is in-app). After payment redirect: `<APP_URL>/billing/success` (it forwards to the dashboard). Put the FULL links in `.env` (`STRIPE_LINK_PRO_MONTHLY`, `…_YEARLY`, `STRIPE_LINK_ENTERPRISE_MONTHLY`, `…_YEARLY`); the API refuses to start with a truncated link. Never use a one-time or $0 price.
4. **Restricted key permissions:** Subscriptions Write, Customers Read, Customer portal Write.
5. **Listener:** `stripe listen --events checkout.session.completed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,customer.subscription.trial_will_end,invoice.paid,invoice.payment_failed --forward-to localhost:4000/api/billing/webhook`; copy its `whsec_…` to `STRIPE_WEBHOOK_SECRET` and restart `npm run dev`. The secret changes if the listener is logged into another account.

Debug checklist (read-only Stripe CLI, never print keys):

- `stripe events list --limit 8` - are there events at all? (no → wrong account or payment not completed)
- Compare with the app: `select count(*) from stripe_events;` and the user's row in `subscriptions` (`docker compose -f docker-compose.dev.yml exec postgres psql -U narua -d narua`).
- `stripe events retrieve <evt>` - `mode` must be `subscription`, not `payment`; `subscription` and `customer` must be set.
- `stripe get /v1/payment_links/<plink>/line_items -d "expand[]=data.price"` - price `type` recurring, amount right, `lookup_key` set.
- Listener terminal: `[200]` ok, `[400]` wrong webhook secret, `[500]` read the API log.
- Duplicate subscriptions: the app cancels older live ones for the same person when a new one starts (needs Customers Read).

Do not paste secrets in chat; the assistant must not read `.env` secrets.
