---
name: new-web-page
description: Add a page or UI feature to apps/web following the project conventions (routes.ts, guards, CSS Modules, tokens, content files). Use for any new screen or significant UI change.
---

# Add a web page

Architecture reference: `docs/ARCHITECTURE.md` §5.

1. Create `apps/web/app/routes/<name>.tsx` (or `routes/admin/<name>.tsx`): default-export the component and `export const meta = () => pageMeta('Title')` (from `~/content/site`).
2. Register it in `apps/web/app/routes.ts` inside the right layout:
   - public → directly under `SiteLayout` **and** add the path to `prerender` in `apps/web/react-router.config.ts`;
   - signed-out only → `GuestOnly`; signed-in → `RequireAuth`; admin → `RequireAdmin` → `AdminLayout`.
3. Data: `useApiData<T>('/path')` to load, `useApiForm({ schema, onSubmit })` for forms, `api.*` from `~/lib/api`. Never store tokens in localStorage; the session is an httpOnly cookie.
4. UI: reuse `components/ui/*` (Button/ButtonLink, Card, FormField, Alert, Loading, …). New component → its own folder `Name/Name.tsx` + `Name/Name.module.css`. Use tokens from `app/styles/tokens.css` (no hard-coded colors; add a token with a dark-mode value if needed). Mobile first.
5. Copy/text that the owner may edit goes in `apps/web/app/content/*`.
6. Accessibility: labels for inputs, `aria-*` on toggles, visible focus.
7. If it's a user journey, extend a Playwright test in `e2e/`.
8. The `component-builder` agent can scaffold components; run the `verify-all` skill at the end.

## Account links live in the header user menu

Do not add email, Account settings or Log out to a page. They belong to `components/layout/UserMenu` (avatar dropdown, plus `UserMenuList` on mobile). To add an account-related link, extend `userMenuLinks()` there and its test.
