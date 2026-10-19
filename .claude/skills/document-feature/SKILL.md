---
name: document-feature
description: Definition of done for every Narua feature or requirement - update the docs, record owner decisions, and add or extend project skills. Use before saying any work is finished (owner's standing rule).
---

# Document every feature (always)

Owner's standing rule (2026-10-16): every requirement and use case is documented AND gets skills/workflows, every time.

Checklist:

1. `CLAUDE.md`: add or update the feature section (rules in one or two lines, file names) and the "Agents and skills" list.
2. `docs/ARCHITECTURE.md`: endpoints table (§6.4), database (§8), flows (§9), routing (§5.3), configuration (§11), glossary if new terms.
3. `docs/PROJECT_STATUS.md`: owner decisions (so they are never re-asked), resolved/open questions, next steps, a dated session log line.
4. `docs/MANUAL_TEST_FLOW.md`: the use cases as checkable steps with expected results.
5. Skills (`.claude/skills/<name>/SKILL.md`, frontmatter `name` + `description`): add one for any repeatable workflow or debugging procedure the feature introduced, or extend `new-api-endpoint`, `new-web-page`, `db-change`, `verify-all`.
6. Tests for each use case (unit with fakes, `*.db.test.ts` for SQL, `e2e/*.spec.ts` for browser journeys).
7. Run `verify-all`. Never commit or push unless the owner asks.
