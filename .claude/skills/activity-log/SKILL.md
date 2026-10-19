---
name: activity-log
description: Use, change or debug the plain-text activity log (daily narua-YYYY-MM-DD.log files with every request, service action and browser event). Use when the owner wants to trace what happened, add logging for a new feature, change retention/format, or check that nothing sensitive is logged.
---

# Activity log

Owner decisions (2026-10-16; do not re-ask): all users, all environments; browser and render logging only on local and staging; UTC days; emails and IPs in full; one file per day and only today + yesterday kept.

How to read it: `npm run logs` (tails `logs/narua-<UTC date>.log`); in Docker the volume `logs` is mounted at `/data/logs`. Line format: `ISO-time LEVEL [source] action  key=value …` where source is `http`, a service file (`tasks.service.ts`) or `browser`. Find one person: `grep ada@example.com narua-*.log`.

Where things live:

- `apps/api/src/lib/actionLog.ts`: `createFileSink` (daily rotation, cleanup of everything but today + yesterday, 50 MB cap, mode 0600, never throws), `createActionLog` (modes off/actions/debug), `formatLine` + `summarize` (redaction), `requestLog` (one line per request), `traced(file, service, log)` (wraps a service).
- `apps/api/src/app.ts`: `requestLog(actionLog)`, and routers receive `t('<file>.ts', service)` traced copies.
- `apps/api/src/modules/clientlog/clientlog.routes.ts`: `GET /api/log/config`, `POST /api/log` (≤ 50 events, rate-limited, no-op unless `clientLogEnabled(env)`).
- `apps/web/app/lib/clientLog.ts` (queue, batches, click/submit/error listeners; never sends field values), `components/layout/ClientLogger` (page changes), `lib/useRenderLog.ts` (debug renders), hooks in `lib/api.ts` and `root.tsx`.
- Settings: `ACTION_LOG`, `LOG_DIR`, `CLIENT_LOG` (`config/env.ts`, `.env.example`); `server.ts` builds the file sink.

Backend coverage: besides requests and route actions, `app.ts` wraps the mailer (`loggedMailer`), SMS provider (`loggedSms`) and virus scanner (`loggedScanner`) and traces the Stripe gateway; billing, trial maintenance and clean-up write their own lines through the optional `log`/`actionLog` dependency; `server.ts` logs start/stop, uncaught crashes and, in debug, SQL (`sqlLogger`). When you add another outside integration, wrap it the same way in `createApp`.

Rules when adding features: a new service called from a router must be passed through `t('<name>.service.ts', …)` in `app.ts` (that is all it takes to be logged). New secret-like field names are redacted by key (`SECRET_KEY` regex); new free-text fields should be added to `TEXT_KEY` so only their length is logged. Never log request bodies wholesale. High-frequency calls (polling) go in `QUIET_REQUESTS` / `QUIET_METHODS` so they only appear in debug.

Tests: `lib/actionLog.test.ts` (format, redaction, rotation with fixed dates, cap, tracing), `modules/clientlog/clientlog.test.ts` (requests, actions, browser events), `apps/web/app/lib/clientLog.test.ts`. Then run `document-feature` and `verify-all`; run `security-reviewer` if what is logged changes.
