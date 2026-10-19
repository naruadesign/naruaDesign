---
name: db-change
description: Change the PostgreSQL schema safely (Drizzle schema → generated migration → repositories → fakes → tests). Use whenever a table or column is added, changed or removed.
---

# Change the database

1. Edit `apps/api/src/db/schema.ts` (comment new columns: what and why).
2. Start services if needed: `npm run services:up`.
3. Generate the migration: `npm run db:generate -w @narua/api -- --name <short_name>` (or `npx drizzle-kit generate --name <name>` inside `apps/api`). **Read the SQL** in `apps/api/drizzle/`. Never edit a migration that has already been applied anywhere; make a new one.
4. Apply locally: `npm run db:migrate -w @narua/api`. (DB tests apply migrations to `narua_test` automatically.)
5. Update repositories and their TypeScript interfaces; then update the in-memory fakes in `apps/api/test/fakes.ts` (the type checker lists what's missing).
6. Destructive changes (drop/rename column, change type): plan a two-step migration and ask the owner first; production data must not be lost.
7. Update `docs/ARCHITECTURE.md` §8 (tables) and run the `verify-all` skill.
