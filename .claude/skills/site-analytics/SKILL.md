---
name: site-analytics
description: Change or debug the admin Analytics page and the page-view tracking of the public pages (what is counted, privacy rules, visitor hash, location database, retention, conversions, charts). Use for any requirement about website visits, countries/states, sources, campaigns, devices or marketing conversions.
---

# Site analytics

Owner decisions (2026-10-20; do not re-ask): built **inside the admin** at `/admin/analytics`; **public pages only** (`ANALYTICS_PATHS` in `packages/shared/src/schemas/analytics.ts`); location = country + state/province (+ city, hidden below 5 visitors) from the **offline DB-IP City Lite** file; **cookieless, no IP address stored**; no consent banner planned; raw rows kept **14 months**, then daily totals forever; marketing details included (sources, `utm_*` campaigns, entry/exit, bounce, time per visit, devices, languages, busiest hours, conversions).

## How it works

- **Browser** (`apps/web/app/lib/analytics.ts`, `components/layout/PageviewTracker`, mounted in `SiteLayout`): per public page `POST /api/analytics/view` (referrer + `utm_*` only on the first page of a visit; language, time zone, window width, light/dark), `POST /leave` with seconds visible, `POST /event` for clicks on links to `#contact`, `/contact`, `/register`, `/subscribe` (`ctaLabel`). Skips private pages, Do Not Track, Global Privacy Control and the opt-out (`AnalyticsOptOut` on the Privacy page, `localStorage`).
- **API** (`apps/api/src/modules/analytics/`): `analytics.lib.ts` (referrer → channel, user agent → browser/OS/device and bots, `visitorHash`, period maths in the admin's time zone), `geoip.ts` (maxmind reader + monthly download), `analytics.repository.ts` (**all SQL**, incl. the report and `rollupAndPurge`), `analytics.service.ts` (rules: staff and DNT skipped, session = same visitor within 30 min, first-touch attribution for events), `analytics.routes.ts` (public beacons, admin report, `conversionTracker` for `POST /api/contact`, `/api/auth/register`, `/api/trial/start` when they succeed).
- **Visitor** = `HMAC(APP_SECRET, UTC day | IP | user agent)` (32 hex): one person per day, never across days. So "visitors" for a range = visitor-days. The IP is only used in memory for the hash and the location lookup.
- **Admin page** `routes/admin/analytics.tsx` + `components/admin/analytics/` (`TrendChart`, `BarList`, `ColumnChart`, `format.ts`, `analytics.module.css`). Plain SVG/HTML; marks and colours follow the dataviz rules (blue/orange palette slots, 2px lines, legend, hover + keyboard readout, table view, dark mode).
- **Data**: `page_views`, `analytics_events`, `analytics_daily` (migration `0012`). `ANALYTICS_RETENTION_MONTHS` (14). The hourly clean-up (`modules/maintenance/cleanup.ts` → `analytics.purgeOld`) rolls older rows into `analytics_daily` and deletes them. The archive is stored but not displayed yet.
- **Location file**: `GEOIP_DB_PATH` (Docker: `/data/geoip` volume). `server.ts` loads it and, where `GEOIP_AUTO_UPDATE` (default on in production), downloads/refreshes it (`refreshGeoDatabase`, monthly URL `download.db-ip.com/free/dbip-city-lite-YYYY-MM.mmdb.gz`, falls back to last month, keeps the old file on failure). Locally: `npm run geoip:update -w @narua/api`. About 130 MB of API memory. Without the file every location is "Unknown" and the report says `geoMissing`. The licence (CC BY 4.0) requires the DB-IP credit, printed on the admin page.
- **Locally** every visit comes from 127.0.0.1 (no location). `npm run analytics:seed -w @narua/api -- --clear 60` fills the dev database with sample visits (refuses non-local databases).

## Rules to keep

- Never store an IP address, a raw user agent, a cookie id or anything that follows a person across days. Add new fields only if they are coarse (e.g. a bucket).
- Count only the paths in `ANALYTICS_PATHS`; the API refuses others (the schema, not the page).
- Staff, DNT/GPC and opt-out visitors are not counted; crawlers are flagged `is_bot` and excluded from every human number.
- A city is shown only with ≥ 5 visitors (HAVING in the SQL); keep small-group protection for any new location breakdown.
- Every number the dashboard shows must be reachable without hovering (printed values, table view, aria labels).
- Changing the privacy-relevant behaviour means updating `apps/web/app/content/legal/privacy.md` and telling the owner a lawyer should re-read it.

## Tests

`packages/shared/src/schemas/analytics.test.ts`; `apps/api/src/modules/analytics/analytics.test.ts` (rules with fakes; the fake repository has a stub `report`), `analytics.db.test.ts` (**real SQL**: every aggregate, roll-up/purge, one HTTP flow); `apps/web/app/lib/analytics.test.ts` (tracker), `components/admin/analytics/*.test.ts(x)`; `e2e/analytics.spec.ts` (visitor → owner sees it; opt-out; browser tests use a normal user agent because Playwright's default "HeadlessChrome" is a bot). Then run `document-feature` and `verify-all`.
