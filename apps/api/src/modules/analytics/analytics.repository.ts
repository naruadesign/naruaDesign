import {
  ANALYTICS_EVENTS,
  type AnalyticsCampaignRow,
  type AnalyticsEventName,
  type AnalyticsEventRow,
  type AnalyticsPageRow,
  type AnalyticsPlaceRow,
  type AnalyticsReport,
  type AnalyticsRow,
  type AnalyticsSourceRow,
  type AnalyticsTotals,
} from '@narua/shared';
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { analyticsEvents, pageViews } from '../../db/schema';

export interface NewPageView {
  id: string;
  path: string;
  referrerHost: string | null;
  source: string;
  medium: string;
  campaign: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  device: string;
  browser: string | null;
  os: string | null;
  language: string | null;
  timeZone: string | null;
  colorScheme: string | null;
  visitorHash: string;
  sessionId: string;
  isEntry: boolean;
  isBot: boolean;
  createdAt: Date;
}

export interface NewAnalyticsEvent {
  name: AnalyticsEventName;
  label: string | null;
  visitorHash: string;
  sessionId: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  country: string | null;
  region: string | null;
  createdAt: Date;
}

/** What we know about a visitor from their earlier page views (for the first-touch of an event). */
export interface Attribution {
  sessionId: string;
  source: string;
  medium: string;
  campaign: string | null;
  country: string | null;
  region: string | null;
}

export interface ReportWindow {
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
  timeZone: string;
  now: Date;
}

/** Everything the dashboard shows, except the labels the service adds (range, dates, geoMissing). */
export type ReportData = Omit<
  AnalyticsReport,
  'range' | 'from' | 'to' | 'previousFrom' | 'previousTo' | 'timeZone' | 'geoMissing'
>;

export interface AnalyticsRepository {
  /** False when a view with this id already exists (a repeated message). */
  insertView(view: NewPageView): Promise<boolean>;
  /** The visit this visitor is in the middle of (a view since `since`), if any. */
  findOpenSession(visitorHash: string, since: Date): Promise<string | null>;
  /** Stores the time on page once, for views not older than `notBefore`. */
  setDuration(viewId: string, seconds: number, notBefore: Date): Promise<void>;
  insertEvent(event: NewAnalyticsEvent): Promise<void>;
  /** First-touch source of a visitor (same day) and their latest visit, or null if never seen. */
  attributionFor(visitorHash: string): Promise<Attribution | null>;
  report(window: ReportWindow): Promise<ReportData>;
  /**
   * Rolls everything before `before` up into daily summaries (no personal data), then deletes the
   * raw rows. Returns how many rows were removed.
   */
  rollupAndPurge(before: Date): Promise<{ views: number; events: number }>;
}

const zeroTotals: AnalyticsTotals = {
  views: 0,
  visitors: 0,
  sessions: 0,
  bounceRate: 0,
  avgVisitSeconds: 0,
  viewsPerVisit: 0,
};

export function createAnalyticsRepository(db: Db): AnalyticsRepository {
  const rowsOf = async <T extends Record<string, unknown>>(query: SQL) =>
    (await db.execute<T>(query)).rows;

  /** Human views inside a period. */
  const humans = (from: Date, to: Date) =>
    sql`is_bot = false and created_at >= ${from.toISOString()}::timestamptz and created_at < ${to.toISOString()}::timestamptz`;

  async function totals(from: Date, to: Date): Promise<AnalyticsTotals> {
    const [row] = await rowsOf<{
      views: number;
      sessions: number;
      bounces: number;
      avg_seconds: number;
      visitors: number;
    }>(sql`
      with s as (
        select session_id, count(*)::int as n, sum(duration_seconds)::int as d
        from page_views where ${humans(from, to)} group by session_id
      )
      select
        coalesce(sum(n), 0)::int as views,
        count(*)::int as sessions,
        (count(*) filter (where n = 1))::int as bounces,
        coalesce(avg(d) filter (where d is not null), 0)::float8 as avg_seconds,
        (select count(distinct visitor_hash)::int from page_views where ${humans(from, to)}) as visitors
      from s`);
    if (!row || row.sessions === 0) return { ...zeroTotals };
    return {
      views: row.views,
      visitors: row.visitors,
      sessions: row.sessions,
      bounceRate: row.bounces / row.sessions,
      avgVisitSeconds: Math.round(row.avg_seconds),
      viewsPerVisit: row.views / row.sessions,
    };
  }

  /** A breakdown by one of a few fixed columns (never user input). */
  async function breakdown(column: 'device' | 'browser' | 'os' | 'language', w: ReportWindow) {
    return rowsOf<{ label: string; views: number; visitors: number }>(sql`
      select coalesce(${sql.raw(column)}, 'Unknown') as label, count(*)::int as views,
             count(distinct visitor_hash)::int as visitors
      from page_views where ${humans(w.from, w.to)}
      group by 1 order by 2 desc, 1 limit 15`);
  }

  const place = (r: {
    country: string | null;
    region?: string | null;
    city?: string | null;
    views: number;
    visitors: number;
  }): AnalyticsPlaceRow => ({
    label: r.city ?? r.region ?? r.country ?? 'Unknown',
    country: r.country,
    region: r.region ?? null,
    city: r.city ?? null,
    views: r.views,
    visitors: r.visitors,
  });

  return {
    async insertView(view) {
      const inserted = await db
        .insert(pageViews)
        .values(view)
        .onConflictDoNothing({ target: pageViews.id })
        .returning({ id: pageViews.id });
      return inserted.length > 0;
    },

    async findOpenSession(visitorHash, since) {
      const [row] = await rowsOf<{ session_id: string }>(sql`
        select session_id from page_views
        where visitor_hash = ${visitorHash} and created_at >= ${since.toISOString()}::timestamptz
        order by created_at desc limit 1`);
      return row?.session_id ?? null;
    },

    async setDuration(viewId, seconds, notBefore) {
      await db.execute(sql`
        update page_views set duration_seconds = ${seconds}
        where id = ${viewId} and duration_seconds is null
          and created_at >= ${notBefore.toISOString()}::timestamptz`);
    },

    async insertEvent(event) {
      await db.insert(analyticsEvents).values(event);
    },

    async attributionFor(visitorHash) {
      const [latest] = await rowsOf<{ session_id: string }>(sql`
        select session_id from page_views
        where visitor_hash = ${visitorHash} and is_bot = false
        order by created_at desc limit 1`);
      if (!latest) return null;
      const [first] = await rowsOf<{
        source: string;
        medium: string;
        campaign: string | null;
        country: string | null;
        region: string | null;
      }>(sql`
        select source, medium, campaign, country, region from page_views
        where visitor_hash = ${visitorHash} and is_bot = false and is_entry
        order by created_at asc limit 1`);
      return {
        sessionId: latest.session_id,
        source: first?.source ?? 'Direct',
        medium: first?.medium ?? 'direct',
        campaign: first?.campaign ?? null,
        country: first?.country ?? null,
        region: first?.region ?? null,
      };
    },

    async report(w) {
      const period = humans(w.from, w.to);
      const tz = w.timeZone;
      const [
        current,
        previous,
        bots,
        live,
        series,
        pages,
        countries,
        regions,
        cities,
        sources,
        campaigns,
        devices,
        browsers,
        systems,
        languages,
        weekdayRows,
        hourRows,
        eventTotals,
        eventSources,
        eventCountries,
      ] = await Promise.all([
        totals(w.from, w.to),
        totals(w.previousFrom, w.previousTo),
        rowsOf<{ n: number }>(sql`
          select count(*)::int as n from page_views
          where is_bot = true and created_at >= ${w.from.toISOString()}::timestamptz
            and created_at < ${w.to.toISOString()}::timestamptz`),
        rowsOf<{ n: number }>(sql`
          select count(distinct visitor_hash)::int as n from page_views
          where is_bot = false and created_at >= ${new Date(w.now.getTime() - 30 * 60_000).toISOString()}::timestamptz`),
        rowsOf<{ day: string; views: number; visitors: number }>(sql`
          select to_char(created_at at time zone ${tz}, 'YYYY-MM-DD') as day, count(*)::int as views,
                 count(distinct visitor_hash)::int as visitors
          from page_views where ${period} group by 1 order by 1`),
        rowsOf<{
          label: string;
          views: number;
          visitors: number;
          entries: number;
          exits: number;
        }>(sql`
          with v as (
            select path, visitor_hash, is_entry,
                   row_number() over (partition by session_id order by created_at desc) as rn
            from page_views where ${period}
          )
          select path as label, count(*)::int as views, count(distinct visitor_hash)::int as visitors,
                 (count(*) filter (where is_entry))::int as entries,
                 (count(*) filter (where rn = 1))::int as exits
          from v group by path order by views desc, path limit 20`),
        rowsOf<{ country: string | null; views: number; visitors: number }>(sql`
          select country, count(*)::int as views, count(distinct visitor_hash)::int as visitors
          from page_views where ${period} group by country order by views desc, country limit 50`),
        rowsOf<{ country: string | null; region: string; views: number; visitors: number }>(sql`
          select country, region, count(*)::int as views, count(distinct visitor_hash)::int as visitors
          from page_views where ${period} and region is not null
          group by country, region order by views desc, region limit 50`),
        // Small groups could identify a person: only cities with at least 5 visitors are shown.
        rowsOf<{
          country: string | null;
          region: string | null;
          city: string;
          views: number;
          visitors: number;
        }>(sql`
          select country, region, city, count(*)::int as views, count(distinct visitor_hash)::int as visitors
          from page_views where ${period} and city is not null
          group by country, region, city having count(distinct visitor_hash) >= 5
          order by views desc, city limit 50`),
        rowsOf<{ label: string; medium: string; views: number; visitors: number }>(sql`
          select source as label, medium, count(*)::int as views, count(distinct visitor_hash)::int as visitors
          from page_views where ${period} and is_entry
          group by source, medium order by views desc, source limit 20`),
        rowsOf<{
          source: string;
          medium: string;
          campaign: string;
          views: number;
          visitors: number;
        }>(sql`
          select source, medium, campaign, count(*)::int as views, count(distinct visitor_hash)::int as visitors
          from page_views where ${period} and is_entry and campaign is not null
          group by source, medium, campaign order by views desc, campaign limit 20`),
        breakdown('device', w),
        breakdown('browser', w),
        breakdown('os', w),
        breakdown('language', w),
        rowsOf<{ k: number; n: number }>(sql`
          select extract(dow from created_at at time zone ${tz})::int as k, count(*)::int as n
          from page_views where ${period} group by 1`),
        rowsOf<{ k: number; n: number }>(sql`
          select extract(hour from created_at at time zone ${tz})::int as k, count(*)::int as n
          from page_views where ${period} group by 1`),
        rowsOf<{ name: string; n: number }>(sql`
          select name, count(*)::int as n from analytics_events
          where created_at >= ${w.from.toISOString()}::timestamptz and created_at < ${w.to.toISOString()}::timestamptz
          group by name`),
        rowsOf<{ name: string; label: string; n: number }>(sql`
          select name, coalesce(source, 'Unattributed') as label, count(*)::int as n from analytics_events
          where created_at >= ${w.from.toISOString()}::timestamptz and created_at < ${w.to.toISOString()}::timestamptz
          group by 1, 2 order by n desc, label`),
        rowsOf<{ name: string; label: string; n: number }>(sql`
          select name, coalesce(country, '??') as label, count(*)::int as n from analytics_events
          where created_at >= ${w.from.toISOString()}::timestamptz and created_at < ${w.to.toISOString()}::timestamptz
          group by 1, 2 order by n desc, label`),
      ]);

      const weekdays = Array.from(
        { length: 7 },
        (_, k) => weekdayRows.find((r) => r.k === k)?.n ?? 0,
      );
      const hours = Array.from({ length: 24 }, (_, k) => hourRows.find((r) => r.k === k)?.n ?? 0);

      const events: AnalyticsEventRow[] = ANALYTICS_EVENTS.map((name) => ({
        name,
        count: eventTotals.find((r) => r.name === name)?.n ?? 0,
        bySource: eventSources
          .filter((r) => r.name === name)
          .slice(0, 5)
          .map((r) => ({ label: r.label, count: r.n })),
        byCountry: eventCountries
          .filter((r) => r.name === name)
          .slice(0, 5)
          .map((r) => ({ label: r.label, count: r.n })),
      }));

      return {
        totals: current,
        previous,
        botViews: bots[0]?.n ?? 0,
        liveVisitors: live[0]?.n ?? 0,
        series,
        pages: pages as AnalyticsPageRow[],
        countries: countries.map(place),
        regions: regions.map(place),
        cities: cities.map(place),
        sources: sources as AnalyticsSourceRow[],
        campaigns: campaigns.map((r): AnalyticsCampaignRow => ({
          label: r.campaign,
          source: r.source,
          medium: r.medium,
          campaign: r.campaign,
          views: r.views,
          visitors: r.visitors,
        })),
        devices: devices as AnalyticsRow[],
        browsers: browsers as AnalyticsRow[],
        systems: systems as AnalyticsRow[],
        languages: languages as AnalyticsRow[],
        weekdays,
        hours,
        events,
      };
    },

    async rollupAndPurge(before) {
      const cutoff = before.toISOString();
      return db.transaction(async (tx) => {
        const day = sql`(created_at at time zone 'UTC')::date`;
        const human = sql`is_bot = false and created_at < ${cutoff}::timestamptz`;
        await tx.execute(sql`
          insert into analytics_daily (day, dimension, value, views, visitors)
          select d, dim, val, count(*)::int, count(distinct visitor_hash)::int from (
            select ${day} as d, visitor_hash, 'total' as dim, 'all' as val from page_views where ${human}
            union all select ${day}, visitor_hash, 'path', path from page_views where ${human}
            union all select ${day}, visitor_hash, 'country', coalesce(country, '??') from page_views where ${human}
            union all select ${day}, visitor_hash, 'region', country || '/' || region from page_views where ${human} and region is not null and country is not null
            union all select ${day}, visitor_hash, 'source', source from page_views where ${human}
            union all select ${day}, visitor_hash, 'campaign', campaign from page_views where ${human} and campaign is not null
            union all select ${day}, visitor_hash, 'device', device from page_views where ${human}
            union all select ${day}, visitor_hash, 'browser', coalesce(browser, 'Unknown') from page_views where ${human}
            union all select ${day}, visitor_hash, 'os', coalesce(os, 'Unknown') from page_views where ${human}
            union all select ${day}, visitor_hash, 'language', coalesce(language, 'Unknown') from page_views where ${human}
            union all select ${day}, visitor_hash, 'event', name from analytics_events where created_at < ${cutoff}::timestamptz
          ) x group by d, dim, val
          on conflict (day, dimension, value) do update
            set views = analytics_daily.views + excluded.views,
                visitors = greatest(analytics_daily.visitors, excluded.visitors)`);
        const views = await tx.execute(
          sql`delete from page_views where created_at < ${cutoff}::timestamptz`,
        );
        const events = await tx.execute(
          sql`delete from analytics_events where created_at < ${cutoff}::timestamptz`,
        );
        return { views: views.rowCount ?? 0, events: events.rowCount ?? 0 };
      });
    },
  };
}
