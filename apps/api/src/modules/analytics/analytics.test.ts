import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createTestDeps } from '../../../test/fakes';
import { createApp } from '../../app';
import { createActionLog } from '../../lib/actionLog';
import { currentTotp } from '../../lib/totp';
import {
  daysBetween,
  dayIn,
  parseAttribution,
  parseClient,
  periodFor,
  primaryLanguage,
  startOfDayIn,
  visitorHash,
} from './analytics.lib';
import { refreshGeoDatabase, geoDownloadUrls, type GeoLocator } from './geoip';
import { mkdtempSync, existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

describe('parseAttribution', () => {
  const own = ['naruadesign.com'];

  it('names well-known search engines and social sites, whatever their sub-domain', () => {
    expect(
      parseAttribution({ referrer: 'https://www.google.de/search?q=x', ownHosts: own }),
    ).toEqual({
      referrerHost: 'google.de',
      source: 'Google',
      medium: 'search',
      campaign: null,
    });
    expect(
      parseAttribution({ referrer: 'https://l.facebook.com/l.php?u=1', ownHosts: own }),
    ).toMatchObject({ source: 'Facebook', medium: 'social' });
    expect(parseAttribution({ referrer: 'https://t.co/abc', ownHosts: own })).toMatchObject({
      source: 'X (Twitter)',
    });
  });

  it('shows any other site as a referral and no referrer as direct', () => {
    expect(
      parseAttribution({ referrer: 'https://blog.example.org/post', ownHosts: own }),
    ).toMatchObject({
      referrerHost: 'blog.example.org',
      source: 'blog.example.org',
      medium: 'referral',
    });
    expect(parseAttribution({ ownHosts: own })).toMatchObject({
      referrerHost: null,
      source: 'Direct',
      medium: 'direct',
    });
  });

  it('treats our own site (and its sub-domains) and unreadable referrers as direct', () => {
    for (const referrer of [
      'https://naruadesign.com/pricing',
      'https://staging.naruadesign.com/',
      'not a url',
      'ftp://x.org',
    ])
      expect(parseAttribution({ referrer, ownHosts: own })).toMatchObject({ source: 'Direct' });
  });

  it('lets campaign tags win over the referrer and lower-cases them', () => {
    expect(
      parseAttribution({
        referrer: 'https://www.google.com/',
        utmSource: 'LinkedIn',
        utmMedium: 'Paid-Social',
        utmCampaign: 'Spring_Sale',
        ownHosts: own,
      }),
    ).toEqual({
      referrerHost: 'google.com',
      source: 'linkedin',
      medium: 'paid-social',
      campaign: 'spring_sale',
    });
    expect(parseAttribution({ utmSource: 'newsletter', ownHosts: own })).toMatchObject({
      source: 'newsletter',
      medium: 'campaign',
    });
  });
});

describe('parseClient', () => {
  it('reads browser, system and device from the user agent', () => {
    expect(parseClient(CHROME)).toEqual({
      device: 'desktop',
      browser: 'Chrome',
      os: 'macOS',
      isBot: false,
    });
    expect(parseClient(IPHONE)).toMatchObject({ device: 'mobile', os: 'iOS', isBot: false });
  });

  it('flags crawlers and empty user agents as bots', () => {
    expect(parseClient(GOOGLEBOT)).toMatchObject({ device: 'bot', isBot: true });
    expect(parseClient('')).toMatchObject({ device: 'bot', isBot: true });
  });

  it('guesses the device from the window width when the user agent says nothing', () => {
    expect(parseClient('Mozilla/5.0 (X11; CrOS)', 390).device).not.toBe('bot');
    expect(primaryLanguage('en-US')).toBe('en');
    expect(primaryLanguage('pt_BR')).toBe('pt');
    expect(primaryLanguage('<script>')).toBeNull();
  });
});

describe('visitorHash', () => {
  const at = new Date('2026-10-20T10:00:00Z');

  it('is the same for the same visitor on one day and different the next day', () => {
    const a = visitorHash('secret', '1.2.3.4', CHROME, at);
    expect(a).toMatch(/^[a-f0-9]{32}$/);
    expect(visitorHash('secret', '1.2.3.4', CHROME, new Date('2026-10-20T23:59:59Z'))).toBe(a);
    expect(visitorHash('secret', '1.2.3.4', CHROME, new Date('2026-10-21T00:00:00Z'))).not.toBe(a);
  });

  it('differs by IP, browser and secret, and never contains the IP', () => {
    const a = visitorHash('secret', '1.2.3.4', CHROME, at);
    expect(visitorHash('secret', '1.2.3.5', CHROME, at)).not.toBe(a);
    expect(visitorHash('secret', '1.2.3.4', IPHONE, at)).not.toBe(a);
    expect(visitorHash('other', '1.2.3.4', CHROME, at)).not.toBe(a);
    expect(a).not.toContain('1.2.3.4');
  });
});

describe('periods', () => {
  it('cuts days at midnight in the admin time zone', () => {
    const now = new Date('2026-10-20T03:30:00Z'); // 8:30 pm on the 19th in Los Angeles (UTC-7)
    expect(dayIn('America/Los_Angeles', now)).toBe('2026-10-19');
    expect(startOfDayIn('America/Los_Angeles', now).toISOString()).toBe('2026-10-19T07:00:00.000Z');
    expect(dayIn('UTC', now)).toBe('2026-10-20');
    expect(startOfDayIn('UTC', now).toISOString()).toBe('2026-10-20T00:00:00.000Z');
    expect(dayIn('Asia/Kolkata', now)).toBe('2026-10-20'); // 9:00 am (UTC+5:30)
    expect(startOfDayIn('Asia/Kolkata', now).toISOString()).toBe('2026-10-19T18:30:00.000Z');
  });

  it('"last 7 days" is today and the six days before, compared with an equally long period', () => {
    const now = new Date('2026-10-20T15:00:00Z');
    const p = periodFor('7d', 'UTC', now);
    expect(p.from.toISOString()).toBe('2026-10-14T00:00:00.000Z');
    expect(p.to).toEqual(now);
    expect(p.previousTo).toEqual(p.from);
    expect(p.previousTo.getTime() - p.previousFrom.getTime()).toBe(
      now.getTime() - p.from.getTime(),
    );
    expect(periodFor('today', 'UTC', now).from.toISOString()).toBe('2026-10-20T00:00:00.000Z');
  });

  it('lists every calendar day, month ends included', () => {
    expect(daysBetween('2026-10-30', '2026-11-02')).toEqual([
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ]);
    expect(daysBetween('2026-10-20', '2026-10-20')).toEqual(['2026-10-20']);
  });
});

// ---------------------------------------------------------------------------------------------

const place: GeoLocator = {
  available: true,
  load: async () => true,
  lookup: (ip) =>
    ip.includes('203.0.113') ? { country: 'US', region: 'Texas', city: 'Austin' } : null,
};

function setup(options?: Parameters<typeof createTestDeps>[0]) {
  const t = createTestDeps({ geo: place, ...options });
  return { ...t, app: createApp(t.deps) };
}

const view = (path = '/', extra: Record<string, unknown> = {}) => ({
  viewId: randomUUID(),
  path,
  ...extra,
});

/** A beacon from a given visitor (IP + browser). */
const beacon = (
  app: ReturnType<typeof createApp>,
  body: object,
  who: { ip?: string; ua?: string; headers?: Record<string, string> } = {},
  url = '/api/analytics/view',
) => {
  const req = request(app)
    .post(url)
    .set('X-Forwarded-For', who.ip ?? '203.0.113.7')
    .set('User-Agent', who.ua ?? CHROME);
  for (const [k, v] of Object.entries(who.headers ?? {})) req.set(k, v);
  return req.send(body);
};

describe('POST /api/analytics/view', () => {
  it('counts a page view with where, what and from where, and stores no IP address', async () => {
    const { app, pageViewRows } = setup();
    await beacon(
      app,
      view('/pricing/', {
        referrer: 'https://www.linkedin.com/feed/',
        utmCampaign: 'Launch',
        language: 'en-US',
        timeZone: 'America/Chicago',
        viewportWidth: 1440,
        colorScheme: 'dark',
      }),
    ).expect(204);

    expect(pageViewRows).toHaveLength(1);
    expect(pageViewRows[0]).toMatchObject({
      path: '/pricing',
      source: 'LinkedIn',
      medium: 'social',
      campaign: 'launch',
      country: 'US',
      region: 'Texas',
      city: 'Austin',
      device: 'desktop',
      browser: 'Chrome',
      os: 'macOS',
      language: 'en',
      timeZone: 'America/Chicago',
      colorScheme: 'dark',
      isEntry: true,
      isBot: false,
    });
    const stored = JSON.stringify(pageViewRows[0]);
    expect(stored).not.toContain('203.0.113');
    expect(stored).not.toContain('Mozilla');
    expect(pageViewRows[0]?.visitorHash).toMatch(/^[a-f0-9]{32}$/);
  });

  it('keeps one visit across pages, starts a new one for another visitor', async () => {
    const { app, pageViewRows } = setup();
    await beacon(app, view('/')).expect(204);
    await beacon(app, view('/pricing')).expect(204);
    await beacon(app, view('/'), { ip: '203.0.113.99' }).expect(204);

    const [first, second, other] = pageViewRows;
    expect(second?.sessionId).toBe(first?.sessionId);
    expect([first?.isEntry, second?.isEntry]).toEqual([true, false]);
    expect(other?.sessionId).not.toBe(first?.sessionId);
    expect(other?.isEntry).toBe(true);
  });

  it('starts a new visit after 30 minutes without a page view', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-10-20T10:00:00Z'));
      const { app, pageViewRows } = setup();
      await beacon(app, view('/')).expect(204);
      vi.setSystemTime(new Date('2026-10-20T10:20:00Z'));
      await beacon(app, view('/about')).expect(204);
      vi.setSystemTime(new Date('2026-10-20T10:51:00Z')); // 31 minutes after the last view
      await beacon(app, view('/pricing')).expect(204);
      expect(pageViewRows[1]?.sessionId).toBe(pageViewRows[0]?.sessionId);
      expect(pageViewRows[2]?.sessionId).not.toBe(pageViewRows[0]?.sessionId);
      expect(pageViewRows[2]?.isEntry).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts a repeated beacon with the same view id once', async () => {
    const { app, pageViewRows } = setup();
    const body = view('/about');
    await beacon(app, body).expect(204);
    await beacon(app, body).expect(204);
    expect(pageViewRows).toHaveLength(1);
  });

  it('keeps crawlers apart from people', async () => {
    const { app, pageViewRows } = setup();
    await beacon(app, view('/'), { ua: GOOGLEBOT }).expect(204);
    expect(pageViewRows[0]).toMatchObject({ isBot: true, device: 'bot' });
  });

  it('shows an unknown location as unknown when nobody can be located', async () => {
    const { app, pageViewRows } = setup();
    await beacon(app, view('/'), { ip: '198.51.100.1' }).expect(204);
    expect(pageViewRows[0]).toMatchObject({ country: null, region: null, city: null });
  });

  it('does not count "Do Not Track" or Global Privacy Control visitors', async () => {
    const { app, pageViewRows } = setup();
    await beacon(app, view('/'), { headers: { DNT: '1' } }).expect(204);
    await beacon(app, view('/'), { headers: { 'Sec-GPC': '1' } }).expect(204);
    expect(pageViewRows).toHaveLength(0);
  });

  it('refuses pages that are not public marketing pages and malformed messages', async () => {
    const { app, pageViewRows } = setup();
    await beacon(app, view('/dashboard')).expect(400);
    await beacon(app, view('/admin/users')).expect(400);
    await beacon(app, { path: '/' }).expect(400);
    expect(pageViewRows).toHaveLength(0);
  });

  it('does not count staff looking at their own site, but does count signed-in clients', async () => {
    const staff = await signedInAs('admin', { geo: place });
    await staff.agent
      .post('/api/analytics/view')
      .set('User-Agent', CHROME)
      .send(view('/'))
      .expect(204);
    expect(staff.pageViewRows).toHaveLength(0);

    const client = await signedInAs('client', { geo: place });
    await client.agent
      .post('/api/analytics/view')
      .set('User-Agent', CHROME)
      .send(view('/'))
      .expect(204);
    expect(client.pageViewRows).toHaveLength(1);
  });
});

describe('the activity log', () => {
  it('does not write visitors (or their IP address) to the normal log, only in debug mode', async () => {
    const run = async (mode: 'actions' | 'debug') => {
      const lines: string[] = [];
      const actionLog = createActionLog({ sink: { write: (line) => lines.push(line) }, mode });
      const { app } = setup({ actionLog });
      await beacon(app, view('/pricing')).expect(204);
      await beacon(
        app,
        { name: 'cta_click', label: 'book_call' },
        {},
        '/api/analytics/event',
      ).expect(204);
      return lines.join('\n');
    };
    const normal = await run('actions');
    expect(normal).not.toContain('analytics');
    expect(normal).not.toContain('203.0.113.7');
    expect(await run('debug')).toContain('POST /api/analytics/view');
  });
});

describe('POST /api/analytics/leave', () => {
  it('stores the time on the page once', async () => {
    const { app, pageViewRows } = setup();
    const body = view('/pricing');
    await beacon(app, body).expect(204);
    await beacon(app, { viewId: body.viewId, seconds: 41.6 }, {}, '/api/analytics/leave').expect(
      204,
    );
    await beacon(app, { viewId: body.viewId, seconds: 999 }, {}, '/api/analytics/leave').expect(
      204,
    );
    expect(pageViewRows[0]?.durationSeconds).toBe(42);
  });

  it('ignores a view id that does not exist and rejects nonsense', async () => {
    const { app, pageViewRows } = setup();
    await beacon(app, { viewId: randomUUID(), seconds: 5 }, {}, '/api/analytics/leave').expect(204);
    await beacon(app, { viewId: 'x', seconds: 5 }, {}, '/api/analytics/leave').expect(400);
    expect(pageViewRows).toHaveLength(0);
  });
});

describe('marketing events', () => {
  it('credits a button click to where the visitor first came from', async () => {
    const { app, analyticsEventRows } = setup();
    await beacon(
      app,
      view('/', { referrer: 'https://www.google.com/', utmCampaign: 'brand' }),
    ).expect(204);
    await beacon(app, view('/pricing')).expect(204);
    await beacon(app, { name: 'cta_click', label: 'book_call' }, {}, '/api/analytics/event').expect(
      204,
    );

    expect(analyticsEventRows).toHaveLength(1);
    expect(analyticsEventRows[0]).toMatchObject({
      name: 'cta_click',
      label: 'book_call',
      source: 'Google',
      medium: 'search',
      campaign: 'brand',
      country: 'US',
      region: 'Texas',
    });
    expect(analyticsEventRows[0]?.sessionId).toBeTruthy();
  });

  it('still counts it when the visitor was never seen before', async () => {
    const { app, analyticsEventRows } = setup();
    await beacon(
      app,
      { name: 'cta_click', label: 'talk_to_us' },
      {},
      '/api/analytics/event',
    ).expect(204);
    expect(analyticsEventRows[0]).toMatchObject({ source: null, country: null, sessionId: null });
  });

  it('lets the browser report only button clicks', async () => {
    const { app, analyticsEventRows } = setup();
    await beacon(app, { name: 'signup_completed', label: 'x' }, {}, '/api/analytics/event').expect(
      400,
    );
    await beacon(app, { name: 'cta_click', label: '<b>' }, {}, '/api/analytics/event').expect(400);
    expect(analyticsEventRows).toHaveLength(0);
  });

  it('counts contact requests and sign-ups when they succeed, and not when they fail', async () => {
    const { app, analyticsEventRows } = setup();
    const visitor = { ip: '203.0.113.7', ua: CHROME };
    await beacon(app, view('/', { referrer: 'https://www.linkedin.com/' }), visitor).expect(204);

    const contact = {
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phoneCountry: 'US',
      phone: '949-232-9897',
      country: 'IN',
      timeZone: 'Asia/Kolkata',
      preferredAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      message: 'I would like a new logo for my company.',
      turnstileToken: 'test-token',
    };
    await request(app)
      .post('/api/contact')
      .set('X-Forwarded-For', visitor.ip)
      .set('User-Agent', visitor.ua)
      .send({ ...contact, message: 'short' })
      .expect(400);
    await request(app)
      .post('/api/contact')
      .set('X-Forwarded-For', visitor.ip)
      .set('User-Agent', visitor.ua)
      .send(contact)
      .expect(201);
    await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', visitor.ip)
      .set('User-Agent', visitor.ua)
      .send({
        email: 'grace@example.com',
        phoneCountry: 'US',
        phone: '415 555 2671',
        password: 'A-very-long-passphrase1',
        acceptTerms: true,
      })
      .expect(201);

    await vi.waitFor(() => expect(analyticsEventRows).toHaveLength(2));
    expect(analyticsEventRows.map((e) => e.name)).toEqual([
      'contact_submitted',
      'signup_completed',
    ]);
    expect(analyticsEventRows[0]).toMatchObject({ source: 'LinkedIn', country: 'US' });
  });
});

/** Registers, activates and signs in; admins also set up two-factor sign-in, as in real life. */
async function signedInAs(
  role: 'client' | 'admin' | 'owner',
  options?: Parameters<typeof createTestDeps>[0],
) {
  const t = createTestDeps(options);
  const app = createApp(t.deps);
  const agent = request.agent(app);
  const credentials = { email: 'ada@example.com', password: 'A-very-long-passphrase1' };
  await agent.post('/api/auth/register').send({
    ...credentials,
    phoneCountry: 'US',
    phone: '415 555 2671',
    acceptTerms: true,
  });
  t.users[0]!.emailVerifiedAt = new Date();
  t.users[0]!.role = role;
  await agent.post('/api/auth/login').send(credentials).expect(200);
  if (role !== 'client') {
    const setup2fa = await agent.post('/api/account/2fa/setup').expect(200);
    await agent
      .post('/api/account/2fa/enable')
      .send({ code: currentTotp(setup2fa.body.secret as string) })
      .expect(200);
  }
  return { ...t, app, agent };
}

describe('GET /api/admin/analytics', () => {
  it('is for admins only', async () => {
    const { app } = setup();
    await request(app).get('/api/admin/analytics').expect(401);
    const { agent } = await signedInAs('client');
    await agent.get('/api/admin/analytics').expect(403);
  });

  it('returns the dashboard with a point for every day, even days without views', async () => {
    const { app, agent, deps } = await signedInAs('admin', { geo: place });
    await beacon(app, view('/')).expect(204);
    const res = await agent.get('/api/admin/analytics?range=7d&tz=UTC').expect(200);
    expect(res.body).toMatchObject({ range: '7d', timeZone: 'UTC', geoMissing: false });
    expect(res.body.totals).toMatchObject({ views: 1, visitors: 1, sessions: 1 });
    expect(res.body.series).toHaveLength(7);
    expect(deps.geo.available).toBe(true);
  });

  it('says when the visitor-location database is not installed', async () => {
    const { agent } = await signedInAs('owner'); // the default fake cannot locate anyone
    expect((await agent.get('/api/admin/analytics')).body.geoMissing).toBe(true);
  });

  it('rejects an unknown range or time zone', async () => {
    const { agent } = await signedInAs('admin');
    await agent.get('/api/admin/analytics?range=forever').expect(400);
    await agent.get('/api/admin/analytics?tz=Nowhere/Land').expect(400);
  });
});

describe('keeping the data tidy', () => {
  it('rolls up and removes rows older than the retention period', async () => {
    const { app, deps, pageViewRows } = setup();
    await beacon(app, view('/')).expect(204);
    pageViewRows[0]!.createdAt = new Date(Date.now() - 20 * 31 * 86_400_000); // about 20 months ago
    await beacon(app, view('/about'), { ip: '203.0.113.50' }).expect(204);

    const purge = (app.locals as { purgeOldAnalytics: (m: number) => Promise<{ views: number }> })
      .purgeOldAnalytics;
    expect(await purge(14)).toMatchObject({ views: 1 });
    expect(pageViewRows.map((v) => v.path)).toEqual(['/about']);
    expect(deps.repositories.analytics).toBeDefined();
  });
});

describe('visitor-location database download', () => {
  const dir = () => mkdtempSync(path.join(tmpdir(), 'narua-geo-'));
  const reply = (status: number, body = '') =>
    new Response(status === 200 ? gzipSync(body) : null, { status });

  it('tries this month first, then last month; January falls back to December', () => {
    const [thisMonth, lastMonth] = geoDownloadUrls(new Date('2026-10-20T00:00:00Z'));
    expect(thisMonth).toBe('https://download.db-ip.com/free/dbip-city-lite-2026-10.mmdb.gz');
    expect(lastMonth).toBe('https://download.db-ip.com/free/dbip-city-lite-2026-09.mmdb.gz');
    expect(geoDownloadUrls(new Date('2026-01-05T00:00:00Z'))[1]).toContain('2025-12');
  });

  it('downloads, unpacks and falls back to last month when this month is not published yet', async () => {
    const file = path.join(dir(), 'geo', 'dbip.mmdb');
    const asked: string[] = [];
    const fetchImpl = (async (url: string) => {
      asked.push(url);
      return url.includes('2026-10') ? reply(404) : reply(200, 'DATABASE');
    }) as unknown as typeof fetch;
    expect(
      await refreshGeoDatabase({ file, now: new Date('2026-10-02T00:00:00Z'), fetchImpl }),
    ).toBe(true);
    expect(asked).toHaveLength(2);
    expect(readFileSync(file, 'utf8')).toBe('DATABASE');
  });

  it('leaves a recent file alone and keeps the old one when every download fails', async () => {
    const file = path.join(dir(), 'dbip.mmdb');
    writeFileSync(file, 'OLD');
    const fetchImpl = (async () => reply(500)) as unknown as typeof fetch;
    expect(await refreshGeoDatabase({ file, fetchImpl })).toBe(false); // recent: not even asked

    const old = new Date(Date.now() - 40 * 86_400_000);
    utimesSync(file, old, old);
    expect(await refreshGeoDatabase({ file, fetchImpl })).toBe(false); // asked, failed
    expect(readFileSync(file, 'utf8')).toBe('OLD');
    expect(existsSync(`${file}.download`)).toBe(false);
  });
});
