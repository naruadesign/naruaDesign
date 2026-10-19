---
name: local-manual-test
description: Walk the owner through the manual end-to-end test of Narua on their Mac, one step at a time, fixing problems locally before staging or production. Use when the owner says test, verify, "next step", or asks what to do next before deployment.
---

# Local manual test, one step at a time

1. Read `docs/MANUAL_TEST_FLOW.md` and `docs/PROJECT_STATUS.md` (do not re-ask decisions).
2. Make sure the automated checks pass first (`verify-all`). Services up: `npm run services:up`; app: `npm run dev` (web http://localhost:5173, API :4000, mail http://localhost:8025).
3. Give the owner ONE section at a time as numbered points with the exact expected result; wait for "step N OK" or a description of what differed. Do not give the next step before that.
4. When something fails: reproduce, find the cause, fix it in code with tests, tell the owner what changed and how to re-check. Update the manual flow if the expected behaviour changed.
5. Never read `.env` secrets or ask for them in chat. Stripe checks use the read-only CLI commands in the `stripe-sandbox-setup` skill.
6. Only when every section is ticked, move on to Phase 7 (staging/production). Record the result in the table at the end of `MANUAL_TEST_FLOW.md` and in the `PROJECT_STATUS.md` session log.
