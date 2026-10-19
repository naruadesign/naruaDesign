---
name: new-api-endpoint
description: Add or change an API endpoint in apps/api the project's way (shared zod schema → repository → service → route → tests). Use for any new backend feature or route.
---

# Add an API endpoint

Architecture reference: `docs/ARCHITECTURE.md` §6 (API), §7 (shared), §10 (security).

1. **Validation schema** in `packages/shared/src/schemas/<area>.ts`; export it from `packages/shared/src/index.ts`. The web app will reuse it for instant form errors.
2. **Repository** (`apps/api/src/modules/<module>/<module>.repository.ts`): SQL only, via Drizzle. In a select list, write correlated subqueries with explicit table names (the query builder leaves columns unqualified there).
3. **Service** (`<module>.service.ts`): business rules. Parse input with `validate(schema, input)`. Throw `HttpError(status, message, fields?, code?)` for expected failures. Send emails with `notify.user/owner` or the module's `send()`. Admin actions → `admin.audit({...})`.
4. **Route** (`<module>.routes.ts`): HTTP only. Add guards: `requireAuth`, `requireSubscription(billing)` (paid/trial), `requireAdmin`, `requireOwner`. Add `createRateLimit(...)` for anything guessable or abusable. Validate path params (e.g. `z.uuid()`) and return 404 for bad IDs.
5. **New module?** Construct it in `apps/api/src/app.ts` (add any new dependency to `AppDeps`, wire the real one in `server.ts`) and mount the router before `notFound`.
6. **Tests:**
   - Logic with simple data → unit test with `createTestDeps()` from `apps/api/test/fakes.ts` (update the fakes if a repository interface changed).
   - SQL-heavy → `*.db.test.ts` with `createDbTestDeps()` from `apps/api/test/db.ts` (needs `npm run services:up`).
7. Ask the `security-reviewer` agent to review the change if it touches auth, billing, admin, uploads or user input.
8. Run the `verify-all` skill.
