import { randomUUID } from 'node:crypto';
import {
  type AnalyticsEventName,
  type AnalyticsReport,
  analyticsQuerySchema,
  pageLeaveSchema,
  pageViewSchema,
} from '@narua/shared';
import type { Env } from '../../config/env';
import type { ActionLog } from '../../lib/actionLog';
import { validate } from '../../middleware/validate';
import type { Logger } from '../../logger';
import {
  daysBetween,
  dayIn,
  parseAttribution,
  parseClient,
  periodFor,
  primaryLanguage,
  visitorHash,
} from './analytics.lib';
import type { AnalyticsRepository } from './analytics.repository';
import type { GeoLocator } from './geoip';

/** What the service needs to know about the request, without handing it Express objects. */
export interface RequestContext {
  ip: string;
  userAgent: string;
  /** Staff visiting their own site are not counted. */
  isAdmin: boolean;
  /** "Do Not Track" / Global Privacy Control was sent. */
  optedOut: boolean;
}

/** A visit ends after this long without a page view. */
const SESSION_MINUTES = 30;
const DAY_MS = 86_400_000;

export interface AnalyticsServiceDeps {
  env: Env;
  logger: Logger;
  repository: AnalyticsRepository;
  geo: GeoLocator;
  log?: ActionLog;
  now?: () => Date;
}

export function createAnalyticsService({
  env,
  logger,
  repository,
  geo,
  now = () => new Date(),
}: AnalyticsServiceDeps) {
  const ownHost = new URL(env.APP_URL).hostname.toLowerCase().replace(/^www\./, '');
  const skip = (ctx: RequestContext) => ctx.isAdmin || ctx.optedOut;

  return {
    /** Counts one page view. Never throws for the visitor's sake: bad input is the route's 400. */
    async recordView(input: unknown, ctx: RequestContext): Promise<void> {
      const view = validate(pageViewSchema, input);
      if (skip(ctx)) return;

      const at = now();
      const hash = visitorHash(env.APP_SECRET, ctx.ip, ctx.userAgent, at);
      const client = parseClient(ctx.userAgent, view.viewportWidth);
      const openSession = await repository.findOpenSession(
        hash,
        new Date(at.getTime() - SESSION_MINUTES * 60_000),
      );
      const place = geo.lookup(ctx.ip);
      const attribution = parseAttribution({
        referrer: view.referrer,
        utmSource: view.utmSource,
        utmMedium: view.utmMedium,
        utmCampaign: view.utmCampaign,
        ownHosts: [ownHost],
      });

      await repository.insertView({
        id: view.viewId,
        path: view.path,
        ...attribution,
        country: place?.country ?? null,
        region: place?.region ?? null,
        city: place?.city ?? null,
        device: client.device,
        browser: client.browser,
        os: client.os,
        language: primaryLanguage(view.language),
        timeZone: view.timeZone ?? null,
        colorScheme: view.colorScheme ?? null,
        visitorHash: hash,
        sessionId: openSession ?? randomUUID(),
        isEntry: openSession === null,
        isBot: client.isBot,
        createdAt: at,
      });
    },

    /** Stores how long the page was visible, once. */
    async recordLeave(input: unknown, ctx: RequestContext): Promise<void> {
      const { viewId, seconds } = validate(pageLeaveSchema, input);
      if (skip(ctx)) return;
      await repository.setDuration(viewId, seconds, new Date(now().getTime() - DAY_MS));
    },

    /** Counts a marketing action and credits it to where the visitor first came from today. */
    async recordEvent(
      name: AnalyticsEventName,
      label: string | null,
      ctx: RequestContext,
    ): Promise<void> {
      if (skip(ctx)) return;
      if (parseClient(ctx.userAgent).isBot) return;
      const at = now();
      const hash = visitorHash(env.APP_SECRET, ctx.ip, ctx.userAgent, at);
      const from = await repository.attributionFor(hash);
      await repository.insertEvent({
        name,
        label,
        visitorHash: hash,
        sessionId: from?.sessionId ?? null,
        source: from?.source ?? null,
        medium: from?.medium ?? null,
        campaign: from?.campaign ?? null,
        country: from?.country ?? null,
        region: from?.region ?? null,
        createdAt: at,
      });
    },

    /** The admin dashboard. */
    async report(query: unknown): Promise<AnalyticsReport> {
      const { range, tz } = validate(analyticsQuerySchema, query);
      const at = now();
      const period = periodFor(range, tz, at);
      const data = await repository.report({ ...period, timeZone: tz, now: at });

      // Days without any view still get a point (zero) so the chart has no gaps.
      const counted = new Map(data.series.map((d) => [d.day, d]));
      const series = daysBetween(dayIn(tz, period.from), dayIn(tz, at)).map(
        (day) => counted.get(day) ?? { day, views: 0, visitors: 0 },
      );

      return {
        range,
        from: period.from.toISOString(),
        to: period.to.toISOString(),
        previousFrom: period.previousFrom.toISOString(),
        previousTo: period.previousTo.toISOString(),
        timeZone: tz,
        ...data,
        series,
        geoMissing: !geo.available,
      };
    },

    /** Rolls old rows into daily summaries and deletes them (called by the hourly clean-up). */
    async purgeOld(retentionMonths: number): Promise<{ views: number; events: number }> {
      const cutoffDate = now();
      cutoffDate.setUTCMonth(cutoffDate.getUTCMonth() - retentionMonths);
      const cutoff = new Date(
        Date.UTC(cutoffDate.getUTCFullYear(), cutoffDate.getUTCMonth(), cutoffDate.getUTCDate()),
      );
      const removed = await repository.rollupAndPurge(cutoff);
      if (removed.views || removed.events) logger.info({ removed }, 'Old analytics rolled up');
      return removed;
    },
  };
}

export type AnalyticsService = ReturnType<typeof createAnalyticsService>;
