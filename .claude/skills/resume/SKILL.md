---
name: resume
description: Pick up work on Narua Design where the last session left off. Use at the start of a session, or when the user says "continue", "where were we", "resume", or "what's next".
---

# Resume work on Narua Design

1. Read, in this order:
   - `docs/PROJECT_STATUS.md`: sections 1 (where we are), 3 (open questions), 4 (next steps) first; section 2 holds the owner's decisions (do NOT re-ask them); section 6 is the dated session log.
   - `CLAUDE.md`: commands, conventions, one section per feature, and the "Gotchas" list.
   - `docs/ARCHITECTURE.md`: only the sections relevant to the next task.
2. Check the working tree: `git status --short` (the owner has asked NOT to commit until told).
3. Toolchain: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"` then `node -v` (expect 22.x). Services: `npm run services:up` (Postgres + Mailpit); app: `npm run dev` (web :5173, API :4000, mail http://localhost:8025). ClamAV is optional locally (`npm run services:scan`).
4. Tell the owner, briefly and in plain words: what is done (one line per area), the open questions waiting for them, and the next step you propose, then ask whether to proceed.
5. When a session ends or a feature completes, run the `document-feature` skill (docs + skills + decisions + log line).

## Which skill for which job

| Job                                                       | Skill                                                 |
| --------------------------------------------------------- | ----------------------------------------------------- |
| New API endpoint / web page / DB change                   | `new-api-endpoint`, `new-web-page`, `db-change`       |
| Before saying work is finished                            | `verify-all`, then `document-feature`                 |
| Walk the owner through manual testing, one step at a time | `local-manual-test` (uses `docs/MANUAL_TEST_FLOW.md`) |
| Stripe set-up or "payment did not arrive"                 | `stripe-sandbox-setup`                                |
| Free trial, deactivation, reactivation                    | `free-trial-and-deactivation`                         |
| Client task form, attachments, virus scan, 2 MB limit     | `task-fields-and-attachments`                         |
| Client dashboard workspace, tabs, chat, one open task     | `client-workspace-and-chat`                           |
| Admin task page, update attachments, status, unread badge | `admin-task-workspace`                                |
| Contact / call-request form                               | `contact-form`                                        |
| Debug log (what happened, who did what)                   | `activity-log`                                        |
| Site visits, locations, conversions (admin Analytics)     | `site-analytics`                                      |
| Test on the Mac like production (`prod:local`)            | `local-staging`                                       |
| Deploy to production, launch, backups, rollback           | `production-launch`                                   |

## Rules that always apply

- Never commit or push unless the owner explicitly asks.
- Never paste or request secrets (Stripe keys, Twilio tokens, passwords) in chat; they go in `.env` on the machine, and you must not read them.
- The owner's standing rule: every feature is documented and gets/extends a skill (`document-feature`).
- When the owner says "ask any question before you do", ask first and edit nothing until they answer.
- Run `verify-all` before saying work is finished. Browser tests: mind the sign-up limit (see CLAUDE.md "Gotchas").
