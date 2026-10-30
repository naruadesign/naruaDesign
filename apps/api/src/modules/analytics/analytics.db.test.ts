import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbTestDeps } from '../../../test/db';
import { tokenFromMail } from '../../../test/fakes';
import { createApp } from '../../app';
import { currentTotp } from '../../lib/totp';
import type { NewAnalyticsEvent, NewPageView } from './analytics.repository';

const t = createDbTestDeps();
const repo = t.deps.repositories.analytics;

afterAll(() => t.pool.end());
beforeEach(() => t.reset());

const NOW = new Date('2026-10-20T15:00:00Z');
const at = (iso: string) => new Date(iso);
const hash = (n: number | string) => String(n).padStart(32, '0');

function view(over: Partial<NewPageView> = {}): NewPageView {
  return {
    id: randomUUID(),
    path: '/',
    referrerHost: null,
    source: 'Direct',
    medium: 'direct',
    campaign: null,
    country: 'US',
    region: 'Texas',
    city: 'Austin',
    device: 'desktop',
    browser: 'Chrome',
    os: 'macOS',
    language: 'en',
    timeZone: 'America/Chicago',
    colorScheme: 'light',
    visitorHash: hash(1),
    sessionId: randomUUID(),
    isEntry: true,
    isBot: false,
    createdAt: at('2026-10-18T10:00:00Z'),
    ...over,
  };
}

function event(over: Partial<NewAnalyticsEvent> = {}): NewAnalyticsEvent {
  return {
    name: 'contact_submitted',
    label: null,
    visitorHash: hash(1),
    sessionId: null,
    source: 'Google',
    medium: 'search',
    campaign: null,
    country: 'US',
    region: 'Texas',
    createdAt: at('2026-10-18T12:00:00Z'),
    ...over,
  };
}

/** Seven days up to NOW, UTC, and the equally long period before it. */
const week = {
  from: at('2026-10-14T00:00:00Z'),
  to: NOW,
  previousFrom: at('2026-10-07T09:00:00Z'),
  previousTo: at('2026-10-14T00:00:00Z'),
  timeZone: 'UTC',
  now: NOW,
};

/** A small, fully known site history (see the expectations below). */
async function seed() {
  const s1 = randomUUID();
  // Visit 1: Google, two pages, 90 seconds in total.
  await repo.insertView(
    view({
      visitorHash: hash(1),
      sessionId: s1,
      path: '/',
      source: 'Google',
      medium: 'search',
      referrerHost: 'google.com',
      createdAt: at('2026-10-18T10:00:00Z'),
    }),
  );
  const second = view({
    visitorHash: hash(1),
    sessionId: s1,
    path: '/pricing',
    isEntry: false,
    createdAt: at('2026-10-18T10:05:00Z'),
  });
  await repo.insertView(second);
  await repo.setDuration(second.id, 90, at('2026-10-01T00:00:00Z'));
  // Visit 2: LinkedIn on a phone, one page (a bounce).
  await repo.insertView(
    view({
      visitorHash: hash(2),
      path: '/',
      source: 'LinkedIn',
      medium: 'social',
      device: 'mobile',
      createdAt: at('2026-10-18T11:00:00Z'),
    }),
  );
  // Five more visitors from Austin, one page each (direct).
  for (let n = 3; n <= 7; n++) {
    await repo.insertView(
      view({ visitorHash: hash(n), path: '/about', createdAt: at(`2026-10-19T0${n}:00:00Z`) }),
    );
  }
  // One visitor from Paris with a campaign tag.
  await repo.insertView(
    view({
      visitorHash: hash(8),
      path: '/',
      country: 'FR',
      region: 'Île-de-France',
      city: 'Paris',
      source: 'newsletter',
      medium: 'email',
      campaign: 'spring',
      language: 'fr',
      createdAt: at('2026-10-17T09:00:00Z'),
    }),
  );
  // A crawler, and two views in the period before.
  await repo.insertView(
    view({
      visitorHash: hash(9),
      isBot: true,
      device: 'bot',
      createdAt: at('2026-10-18T03:00:00Z'),
    }),
  );
  await repo.insertView(view({ visitorHash: hash(10), createdAt: at('2026-10-10T10:00:00Z') }));
  await repo.insertView(view({ visitorHash: hash(11), createdAt: at('2026-10-11T10:00:00Z') }));
  // Events: two contact requests (one from Google, one unknown), one button click.
  await repo.insertEvent(event());
  await repo.insertEvent(event({ source: null, country: null, region: null, medium: null }));
  await repo.insertEvent(
    event({ name: 'cta_click', label: 'book_call', source: 'LinkedIn', country: 'US' }),
  );
}

describe('analytics report (real SQL)', () => {
  it('counts views, visitors, visits, bounces and time per visit — people only', async () => {
    await seed();
    const r = await repo.report(week);
    expect(r.totals).toEqual({
      views: 9,
      visitors: 8,
      sessions: 8,
      bounceRate: 7 / 8, // every visit but the first looked at one page
      avgVisitSeconds: 90, // only the first visit has a measured time
      viewsPerVisit: 9 / 8,
    });
    expect(r.previous).toMatchObject({ views: 2, visitors: 2, sessions: 2, bounceRate: 1 });
    expect(r.botViews).toBe(1);
  });

  it('shows pages with how many visits start and end on them', async () => {
    await seed();
    const { pages } = await repo.report(week);
    expect(pages.find((p) => p.label === '/')).toMatchObject({ views: 3, entries: 3, exits: 2 });
    expect(pages.find((p) => p.label === '/pricing')).toMatchObject({
      views: 1,
      entries: 0,
      exits: 1,
    });
    expect(pages.find((p) => p.label === '/about')).toMatchObject({
      views: 5,
      entries: 5,
      exits: 5,
    });
    expect(pages[0]?.label).toBe('/about'); // busiest first
  });

  it('shows where visits start: channels and campaigns count visits, not page views', async () => {
    await seed();
    const { sources, campaigns } = await repo.report(week);
    expect(sources.map((s) => [s.label, s.views])).toEqual([
      ['Direct', 5],
      ['Google', 1],
      ['LinkedIn', 1],
      ['newsletter', 1],
    ]);
    expect(sources.find((s) => s.label === 'Google')?.medium).toBe('search');
    expect(campaigns).toEqual([
      expect.objectContaining({
        campaign: 'spring',
        source: 'newsletter',
        medium: 'email',
        views: 1,
      }),
    ]);
  });

  it('shows countries, states, and only cities with at least 5 visitors', async () => {
    await seed();
    const { countries, regions, cities } = await repo.report(week);
    expect(countries.map((c) => [c.country, c.views, c.visitors])).toEqual([
      ['US', 8, 7],
      ['FR', 1, 1],
    ]);
    expect(regions.map((r) => [r.region, r.country, r.views])).toEqual([
      ['Texas', 'US', 8],
      ['Île-de-France', 'FR', 1],
    ]);
    expect(cities.map((c) => [c.city, c.visitors])).toEqual([['Austin', 7]]); // Paris has 1 visitor: hidden
  });

  it('breaks views down by device, browser, system and language', async () => {
    await seed();
    const r = await repo.report(week);
    expect(r.devices.map((d) => [d.label, d.views])).toEqual([
      ['desktop', 8],
      ['mobile', 1],
    ]);
    expect(r.browsers).toEqual([expect.objectContaining({ label: 'Chrome', views: 9 })]);
    expect(r.systems[0]).toMatchObject({ label: 'macOS' });
    expect(r.languages.map((l) => [l.label, l.views])).toEqual([
      ['en', 8],
      ['fr', 1],
    ]);
  });

  it('counts the busiest weekdays and hours in the requested time zone', async () => {
    await repo.insertView(view({ createdAt: at('2026-10-20T03:30:00Z') })); // Tuesday 03:30 UTC
    const utc = await repo.report({ ...week, timeZone: 'UTC' });
    expect(utc.weekdays[2]).toBe(1); // Tuesday
    expect(utc.hours[3]).toBe(1);
    expect(utc.series).toEqual([{ day: '2026-10-20', views: 1, visitors: 1 }]);

    // In Los Angeles that is still Monday evening (UTC-7).
    const la = await repo.report({ ...week, timeZone: 'America/Los_Angeles' });
    expect(la.weekdays[1]).toBe(1); // Monday
    expect(la.hours[20]).toBe(1);
    expect(la.series).toEqual([{ day: '2026-10-19', views: 1, visitors: 1 }]);
  });

  it('counts marketing events with their first-touch source and country', async () => {
    await seed();
    const { events } = await repo.report(week);
    const contact = events.find((e) => e.name === 'contact_submitted');
    expect(contact?.count).toBe(2);
    expect(contact?.bySource).toEqual(
      expect.arrayContaining([
        { label: 'Google', count: 1 },
        { label: 'Unattributed', count: 1 },
      ]),
    );
    expect(contact?.byCountry).toEqual(
      expect.arrayContaining([
        { label: 'US', count: 1 },
        { label: '??', count: 1 },
      ]),
    );
    expect(events.find((e) => e.name === 'cta_click')?.count).toBe(1);
    expect(events.find((e) => e.name === 'trial_started')?.count).toBe(0);
  });

  it('counts who is on the site right now', async () => {
    await repo.insertView(
      view({ visitorHash: hash(1), createdAt: new Date(NOW.getTime() - 10 * 60_000) }),
    );
    await repo.insertView(
      view({ visitorHash: hash(2), createdAt: new Date(NOW.getTime() - 45 * 60_000) }),
    );
    expect((await repo.report(week)).liveVisitors).toBe(1);
  });

  it('reports zeros for an empty site', async () => {
    const r = await repo.report(week);
    expect(r.totals).toEqual({
      views: 0,
      visitors: 0,
      sessions: 0,
      bounceRate: 0,
      avgVisitSeconds: 0,
      viewsPerVisit: 0,
    });
    expect(r.pages).toEqual([]);
    expect(r.weekdays).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(r.hours).toHaveLength(24);
  });
});

describe('analytics storage (real SQL)', () => {
  it('stores each view id once and the time on page once', async () => {
    const v = view();
    expect(await repo.insertView(v)).toBe(true);
    expect(await repo.insertView(v)).toBe(false);
    await repo.setDuration(v.id, 20, at('2026-10-01T00:00:00Z'));
    await repo.setDuration(v.id, 99, at('2026-10-01T00:00:00Z'));
    await repo.setDuration(randomUUID(), 5, at('2026-10-01T00:00:00Z')); // unknown view: ignored
    const rows = await t.db.execute<{ duration_seconds: number }>(
      sql`select duration_seconds from page_views`,
    );
    expect(rows.rows).toEqual([{ duration_seconds: 20 }]);
  });

  it('does not change the time of a view older than the allowed age', async () => {
    const v = view({ createdAt: at('2026-10-01T00:00:00Z') });
    await repo.insertView(v);
    await repo.setDuration(v.id, 20, at('2026-10-10T00:00:00Z'));
    const rows = await t.db.execute<{ duration_seconds: number | null }>(
      sql`select duration_seconds from page_views`,
    );
    expect(rows.rows).toEqual([{ duration_seconds: null }]);
  });

  it('finds the visit a visitor is in, and credits events to their first source', async () => {
    const first = view({
      visitorHash: hash(1),
      source: 'Google',
      medium: 'search',
      createdAt: at('2026-10-20T09:00:00Z'),
    });
    const later = view({
      visitorHash: hash(1),
      sessionId: randomUUID(),
      source: 'Direct',
      createdAt: at('2026-10-20T14:00:00Z'),
    });
    await repo.insertView(first);
    await repo.insertView(later);
    expect(await repo.findOpenSession(hash(1), at('2026-10-20T13:30:00Z'))).toBe(later.sessionId);
    expect(await repo.findOpenSession(hash(1), at('2026-10-20T14:30:00Z'))).toBeNull();
    expect(await repo.findOpenSession(hash(2), at('2026-10-01T00:00:00Z'))).toBeNull();

    expect(await repo.attributionFor(hash(1))).toMatchObject({
      sessionId: later.sessionId, // the latest visit …
      source: 'Google', // … credited to where they first came from
      country: 'US',
    });
    expect(await repo.attributionFor(hash(2))).toBeNull();
  });
});

describe('keeping old data tidy (real SQL)', () => {
  it('rolls old views and events into daily summaries, then deletes them', async () => {
    const old = at('2025-01-10T10:00:00Z');
    await repo.insertView(view({ visitorHash: hash(1), path: '/', createdAt: old }));
    await repo.insertView(
      view({ visitorHash: hash(1), path: '/pricing', isEntry: false, createdAt: old }),
    );
    await repo.insertView(
      view({
        visitorHash: hash(2),
        path: '/',
        country: 'FR',
        region: 'Île-de-France',
        createdAt: old,
      }),
    );
    await repo.insertView(view({ visitorHash: hash(3), isBot: true, createdAt: old })); // bots are not summarised
    await repo.insertEvent(event({ createdAt: old }));
    await repo.insertView(view({ visitorHash: hash(4), createdAt: at('2026-10-18T10:00:00Z') })); // recent: kept

    const removed = await repo.rollupAndPurge(at('2025-02-01T00:00:00Z'));
    expect(removed).toEqual({ views: 4, events: 1 });

    const left = await t.db.execute<{ n: number }>(sql`select count(*)::int as n from page_views`);
    expect(left.rows[0]?.n).toBe(1);

    const daily = await t.db.execute<{
      day: string;
      dimension: string;
      value: string;
      views: number;
      visitors: number;
    }>(
      sql`select day::text as day, dimension, value, views, visitors from analytics_daily order by dimension, value`,
    );
    const pick = (dimension: string, value: string) =>
      daily.rows.find((r) => r.dimension === dimension && r.value === value);
    expect(pick('total', 'all')).toMatchObject({ day: '2025-01-10', views: 3, visitors: 2 });
    expect(pick('path', '/')).toMatchObject({ views: 2, visitors: 2 });
    expect(pick('path', '/pricing')).toMatchObject({ views: 1, visitors: 1 });
    expect(pick('country', 'US')).toMatchObject({ views: 2, visitors: 1 });
    expect(pick('country', 'FR')).toMatchObject({ views: 1 });
    expect(pick('region', 'FR/Île-de-France')).toMatchObject({ views: 1 });
    expect(pick('event', 'contact_submitted')).toMatchObject({ views: 1 });
    // Nothing personal is kept: no visitor hash and no IP columns in the summary table.
    expect(Object.keys(daily.rows[0] ?? {})).toEqual([
      'day',
      'dimension',
      'value',
      'views',
      'visitors',
    ]);
  });

  it('does nothing when there is nothing old', async () => {
    await repo.insertView(view({ createdAt: at('2026-10-18T10:00:00Z') }));
    expect(await repo.rollupAndPurge(at('2025-02-01T00:00:00Z'))).toEqual({ views: 0, events: 0 });
  });
});

describe('analytics over HTTP with the real database', () => {
  it('a visit shows up on the admin dashboard', async () => {
    const app = createApp(t.deps);
    await request(app)
      .post('/api/analytics/view')
      .set(
        'User-Agent',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      )
      .set('X-Forwarded-For', '203.0.113.7')
      .send({ viewId: randomUUID(), path: '/pricing', referrer: 'https://www.google.com/' })
      .expect(204);

    const agent = request.agent(app);
    await agent
      .post('/api/auth/register')
      .send({
        email: 'owner@example.com',
        phoneCountry: 'US',
        phone: '415 555 2999',
        password: 'A-very-long-passphrase1',
        acceptTerms: true,
      })
      .expect(201);
    await agent
      .post('/api/auth/verify-email')
      .send({ token: tokenFromMail(t.sentMail, 'Activate') });
    const user = (await t.deps.repositories.users.findByEmail('owner@example.com'))!;
    await t.deps.repositories.admin.setRole(user.id, 'owner');
    await agent
      .post('/api/auth/login')
      .send({ email: 'owner@example.com', password: 'A-very-long-passphrase1' })
      .expect(200);
    const setup = await agent.post('/api/account/2fa/setup').expect(200);
    await agent
      .post('/api/account/2fa/enable')
      .send({ code: currentTotp(setup.body.secret) })
      .expect(200);

    const res = await agent.get('/api/admin/analytics?range=7d&tz=UTC').expect(200);
    expect(res.body.totals).toMatchObject({ views: 1, visitors: 1, sessions: 1 });
    expect(res.body.pages).toEqual([expect.objectContaining({ label: '/pricing', entries: 1 })]);
    expect(res.body.sources).toEqual([
      expect.objectContaining({ label: 'Google', medium: 'search' }),
    ]);
  });
});
