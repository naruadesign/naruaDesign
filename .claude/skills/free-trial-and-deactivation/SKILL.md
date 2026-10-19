---
name: free-trial-and-deactivation
description: Change or debug the in-app 7-day free trial, the 3-month deactivation of unused accounts, or admin reactivation. Use for any requirement touching the trial dialog, trial banner, /plans page, trial emails or the disabled/deactivated flow.
---

# Free trial & deactivation

Rules (owner decisions, 2026-10-16; do not re-ask): in-app trial, no Stripe, no card, one per account, 7 days, full Pro access. "No" ends it immediately. Unanswered trial ends automatically. Used trial + never subscribed → alert with exact date, deactivated (never deleted) 3 months after the trial ended; admins can activate (fresh 3 months). Emails: started, ended, 7-day warning, deactivated.

Where things live:

- Constants: `TRIAL_DAYS`, `DEACTIVATION_MONTHS` in `packages/shared/src/billing.ts`; summary fields `freeTrial`, `trialUsed`, `deactivateAt`, `trialEligible`.
- API: `apps/api/src/modules/trial/` (`trial.service.ts` start/cancel/restartCountdown/runMaintenance, `trial.repository.ts`, `trial.routes.ts`, `trial.emails.ts`); `billing.service.summary()` decides access; tables `free_trials`, `users.disabled_reason` (`db/schema.ts`).
- Job: `app.locals.runTrialMaintenance`, scheduled hourly in `server.ts`.
- Web: `components/billing/TrialDialog`, `TrialBanner`, `SubscriptionPanel` (collapsible card at the top of the dashboard), `PlanCard` (`ChoosePlan`), `routes/dashboard.tsx`, `routes/plans.tsx`, `components/account/SubscriptionCard`, admin `users.tsx`/`user.tsx`.

Workflow for a change:

1. Change the rule in the service (or the constant); keep `summary()` the single source of truth for access.
2. Schema change? Use the `db-change` skill (fakes in `apps/api/test/fakes.ts` need the same change).
3. Update tests: `trial.test.ts` (API, fakes), the "free trial" block in `admin.db.test.ts` (real SQL), `e2e/trial.spec.ts`.
4. Update the docs listed in the `document-feature` skill (CLAUDE.md "Free trial & deactivation", ARCHITECTURE §9.6b, MANUAL_TEST_FLOW §7b, PROJECT_STATUS decisions).
5. Run `verify-all`; run `security-reviewer` if sign-in, sessions or admin routes changed.

Simulate expiry locally: `update free_trials set deactivate_at = now() - interval '1 day' ...` then restart `npm run dev` (the job runs at start).
