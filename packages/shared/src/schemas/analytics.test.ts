import { describe, expect, it } from 'vitest';
import {
  analyticsEventSchema,
  analyticsQuerySchema,
  normalizeAnalyticsPath,
  pageLeaveSchema,
  pageViewSchema,
} from './analytics';

const viewId = '3f2a9c1b-0d4e-4b6a-8c1d-2e5f7a9b1c3d';

describe('normalizeAnalyticsPath', () => {
  it('lowercases, drops the query, fragment and trailing slash', () => {
    expect(normalizeAnalyticsPath('/Pricing/')).toBe('/pricing');
    expect(normalizeAnalyticsPath('/about?utm_source=x#team')).toBe('/about');
    expect(normalizeAnalyticsPath('/')).toBe('/');
    expect(normalizeAnalyticsPath('')).toBe('/');
  });
});

describe('pageViewSchema', () => {
  it('accepts a public page and cleans the text fields', () => {
    const view = pageViewSchema.parse({
      viewId,
      path: '/pricing/',
      referrer: ' https://www.google.com/search?q=narua ',
      utmCampaign: 'spring\u0000sale',
      timeZone: 'Asia/Kolkata',
      viewportWidth: 390,
      colorScheme: 'dark',
    });
    expect(view.path).toBe('/pricing');
    expect(view.referrer).toBe('https://www.google.com/search?q=narua');
    expect(view.utmCampaign).toBe('springsale');
  });

  it('refuses pages that are not public marketing pages', () => {
    for (const path of ['/dashboard', '/admin', '/login', '/projects/1', '/pricing/extra'])
      expect(pageViewSchema.safeParse({ viewId, path }).success).toBe(false);
  });

  it('ignores an unreadable time zone instead of failing the whole view', () => {
    expect(
      pageViewSchema.parse({ viewId, path: '/', timeZone: 'Mars/Base' }).timeZone,
    ).toBeUndefined();
  });

  it('refuses a missing or malformed view id', () => {
    expect(pageViewSchema.safeParse({ path: '/' }).success).toBe(false);
    expect(pageViewSchema.safeParse({ viewId: 'abc', path: '/' }).success).toBe(false);
  });
});

describe('other analytics schemas', () => {
  it('rounds and limits the time on page', () => {
    expect(pageLeaveSchema.parse({ viewId, seconds: 12.6 }).seconds).toBe(13);
    expect(pageLeaveSchema.safeParse({ viewId, seconds: -1 }).success).toBe(false);
    expect(pageLeaveSchema.safeParse({ viewId, seconds: 999_999 }).success).toBe(false);
  });

  it('lets the browser report only button clicks with a safe label', () => {
    expect(analyticsEventSchema.safeParse({ name: 'cta_click', label: 'book_call' }).success).toBe(
      true,
    );
    expect(analyticsEventSchema.safeParse({ name: 'signup_completed', label: 'x' }).success).toBe(
      false,
    );
    expect(analyticsEventSchema.safeParse({ name: 'cta_click', label: '<script>' }).success).toBe(
      false,
    );
  });

  it('defaults the dashboard to 30 days in UTC and rejects unknown time zones', () => {
    expect(analyticsQuerySchema.parse({})).toEqual({ range: '30d', tz: 'UTC' });
    expect(analyticsQuerySchema.safeParse({ tz: 'Nowhere/Land' }).success).toBe(false);
    expect(analyticsQuerySchema.safeParse({ range: '1y' }).success).toBe(false);
  });
});
