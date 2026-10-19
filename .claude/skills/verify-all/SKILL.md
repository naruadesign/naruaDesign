---
name: verify-all
description: Run every check for Narua Design (format, lint, types, unit, database and browser tests, build, audit) and clean up afterwards. Use before reporting any work as done.
---

# Verify everything

```bash
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
cd /Users/hawckins/Documents/production/naruaDesign
npx prettier --write .                 # format
npm run check                          # lint + typecheck + unit tests + build
npm run services:up                    # Postgres + Mailpit
npm run db:migrate -w @narua/api       # dev database up to date
npm run test:db -w @narua/api          # real-Postgres tests
npm run test:e2e                       # browser journeys (starts API + web itself)
npm audit --omit=dev                   # production dependencies
```

Afterwards:

- Remove test accounts from the dev DB: `docker compose -f docker-compose.dev.yml exec -T postgres psql -U narua -qc "delete from users where email like '%@example.com';"`
- Stop what you started: `pkill -f "react-router dev"; pkill -f "tsx watch"; npm run services:down`
- Report the real numbers (passed/failed). If an e2e test fails once right after adding a dependency, Vite may have re-optimized; re-run once before investigating.
- For visual changes, take Playwright screenshots (light + dark, desktop + mobile viewport) into the scratchpad and look at them.
