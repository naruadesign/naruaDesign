import { z } from 'zod';
import { isTimeZone } from './contact';

/**
 * Site analytics: what the browser may send (validated again by the API) and what the admin
 * dashboard receives. Only the public marketing pages are counted; no cookies, no IP stored.
 */

/** The only pages that are counted. Everything else (login, dashboard, admin…) is never tracked. */
export const ANALYTICS_PATHS = [
  '/',
  '/about',
  '/pricing',
  '/contact',
  '/terms',
  '/privacy',
] as const;

/** Things a visitor does that matter for marketing. */
export const ANALYTICS_EVENTS = [
  'cta_click',
  'contact_submitted',
  'signup_completed',
  'trial_started',
] as const;
export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

export const ANALYTICS_EVENT_LABELS: Record<AnalyticsEventName, string> = {
  cta_click: 'Button clicks (Get started, Book a call…)',
  contact_submitted: 'Contact form sent',
  signup_completed: 'Accounts created',
  trial_started: 'Free trials started',
};

/** Events the browser itself may report (the others are recorded by the server). */
export const BROWSER_ANALYTICS_EVENTS = ['cta_click'] as const;

/** "/pricing/" and "/Pricing" become "/pricing"; unknown paths are refused by the schema. */
export function normalizeAnalyticsPath(path: string): string {
  const clean = (path.split(/[?#]/)[0] ?? '').toLowerCase();
  const trimmed = clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
  return trimmed || '/';
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    // eslint-disable-next-line no-control-regex
    .transform((value) => value.replace(/[\u0000-\u001f\u007f]/g, ''));

/** What the browser sends for each page view. */
export const pageViewSchema = z.object({
  /** Made by the browser so a later "leave" message can name the same view. */
  viewId: z.uuid(),
  path: z
    .string()
    .max(200)
    .transform(normalizeAnalyticsPath)
    .refine((p) => (ANALYTICS_PATHS as readonly string[]).includes(p), 'Not a tracked page'),
  /** document.referrer, sent only for the first page of a visit. */
  referrer: text(500).optional(),
  utmSource: text(100).optional(),
  utmMedium: text(100).optional(),
  utmCampaign: text(100).optional(),
  language: text(35).optional(),
  timeZone: z.string().max(64).refine(isTimeZone).optional().catch(undefined),
  /** Window width in pixels (only used to group into phone / tablet / desktop-sized buckets). */
  viewportWidth: z.number().int().min(0).max(20_000).optional(),
  colorScheme: z.enum(['light', 'dark']).optional(),
});
export type PageViewInput = z.input<typeof pageViewSchema>;

/** Sent when the visitor leaves the page: how many seconds it was visible. */
export const pageLeaveSchema = z.object({
  viewId: z.uuid(),
  seconds: z.number().min(0).max(86_400).transform(Math.round),
});

export const analyticsEventSchema = z.object({
  name: z.enum(BROWSER_ANALYTICS_EVENTS),
  /** Which button, e.g. "book_call". */
  label: z
    .string()
    .trim()
    .regex(/^[a-z0-9_-]{1,40}$/, 'Invalid label'),
});

/** Query of the admin dashboard. `tz` is the admin's browser time zone (days are cut there). */
export const ANALYTICS_RANGES = ['today', '7d', '30d', '90d', '12m'] as const;
export const analyticsQuerySchema = z.object({
  range: z.enum(ANALYTICS_RANGES).default('30d'),
  tz: z.string().max(64).refine(isTimeZone).default('UTC'),
});
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export const ANALYTICS_RANGE_LABELS: Record<AnalyticsRange, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  '12m': 'Last 12 months',
};

// ---- What the admin dashboard receives ----

export interface AnalyticsTotals {
  views: number;
  /** Unique visitors per day, added up over the range (a visitor on two days counts twice). */
  visitors: number;
  sessions: number;
  /** Share of visits that looked at one page only (0 to 1). */
  bounceRate: number;
  /** Average time per visit in seconds (from visits where the time was measured). */
  avgVisitSeconds: number;
  viewsPerVisit: number;
}

export interface AnalyticsDay {
  /** YYYY-MM-DD in the admin's time zone. */
  day: string;
  views: number;
  visitors: number;
}

export interface AnalyticsRow {
  label: string;
  views: number;
  visitors: number;
}

export interface AnalyticsPageRow extends AnalyticsRow {
  /** Visits that started on this page / ended on this page. */
  entries: number;
  exits: number;
}

export interface AnalyticsPlaceRow extends AnalyticsRow {
  /** ISO country code ("US"), the state or province, and the city. Null where unknown. */
  country: string | null;
  region: string | null;
  city: string | null;
}

export interface AnalyticsSourceRow extends AnalyticsRow {
  /** google / social / referral / direct / email … (or the utm_medium). */
  medium: string;
}

export interface AnalyticsCampaignRow extends AnalyticsRow {
  source: string;
  medium: string;
  campaign: string;
}

export interface AnalyticsEventRow {
  name: AnalyticsEventName;
  count: number;
  /** Top sources and countries behind these events (first-touch). */
  bySource: { label: string; count: number }[];
  byCountry: { label: string; count: number }[];
}

export interface AnalyticsReport {
  range: AnalyticsRange;
  /** The analysed period and the equally long one before it (ISO instants). */
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  timeZone: string;
  totals: AnalyticsTotals;
  previous: AnalyticsTotals;
  /** Humans only. Crawlers that run JavaScript are counted separately. */
  botViews: number;
  /** Visitors seen in the last 30 minutes. */
  liveVisitors: number;
  series: AnalyticsDay[];
  pages: AnalyticsPageRow[];
  countries: AnalyticsPlaceRow[];
  regions: AnalyticsPlaceRow[];
  /** Only cities with at least 5 visitors (small groups could identify a person). */
  cities: AnalyticsPlaceRow[];
  sources: AnalyticsSourceRow[];
  campaigns: AnalyticsCampaignRow[];
  devices: AnalyticsRow[];
  browsers: AnalyticsRow[];
  systems: AnalyticsRow[];
  languages: AnalyticsRow[];
  /** Views by weekday (0 = Sunday) and by hour (0-23), in the admin's time zone. */
  weekdays: number[];
  hours: number[];
  events: AnalyticsEventRow[];
  /** True when the visitor-location database is not installed (countries show "Unknown"). */
  geoMissing: boolean;
}
