/**
 * Fills the DEVELOPMENT database with believable sample visits, so the admin Analytics page can be
 * seen without real traffic. Never runs against production or a remote database.
 *
 *   npm run analytics:seed -w @narua/api            # adds 60 days of sample visits
 *   npm run analytics:seed -w @narua/api -- 30      # adds 30 days
 *   npm run analytics:seed -w @narua/api -- --clear # removes ALL page views and events first
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { loadEnv } from '../config/env';
import { createDb } from '../db/client';
import {
  createAnalyticsRepository,
  type NewAnalyticsEvent,
} from '../modules/analytics/analytics.repository';

const env = loadEnv();
const host = new URL(env.DATABASE_URL).hostname;
if (env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '::1'].includes(host)) {
  console.error('Refusing to seed: this only runs against a local development database.');
  process.exit(1);
}

const args = process.argv.slice(2);
const clear = args.includes('--clear');
const days = Number(args.find((a) => /^\d+$/.test(a)) ?? 60);

const { db, pool } = createDb(env.DATABASE_URL);
const repo = createAnalyticsRepository(db);

if (clear) {
  await db.execute(sql`truncate page_views, analytics_events, analytics_daily`);
  console.log('Removed all analytics data.');
}

/** Picks one item; weights need not add up to 100. */
function pick<T>(items: [T, number][]): T {
  const total = items.reduce((sum, [, w]) => sum + w, 0);
  let r = Math.random() * total;
  for (const [item, weight] of items) {
    r -= weight;
    if (r <= 0) return item;
  }
  return items[0]![0];
}

type Place = { country: string; region: string; city: string; language: string; hour: number };
const places: [Place, number][] = [
  [{ country: 'US', region: 'Texas', city: 'Austin', language: 'en', hour: 16 }, 9],
  [{ country: 'US', region: 'California', city: 'San Francisco', language: 'en', hour: 18 }, 9],
  [{ country: 'US', region: 'New York', city: 'New York', language: 'en', hour: 15 }, 8],
  [{ country: 'US', region: 'Washington', city: 'Seattle', language: 'en', hour: 19 }, 4],
  [{ country: 'US', region: 'Florida', city: 'Miami', language: 'en', hour: 15 }, 3],
  [{ country: 'IN', region: 'Karnataka', city: 'Bengaluru', language: 'en', hour: 6 }, 9],
  [{ country: 'IN', region: 'Maharashtra', city: 'Mumbai', language: 'en', hour: 7 }, 5],
  [{ country: 'GB', region: 'England', city: 'London', language: 'en', hour: 11 }, 8],
  [{ country: 'CA', region: 'Ontario', city: 'Toronto', language: 'en', hour: 15 }, 5],
  [{ country: 'DE', region: 'Berlin', city: 'Berlin', language: 'de', hour: 10 }, 5],
  [{ country: 'FR', region: 'Île-de-France', city: 'Paris', language: 'fr', hour: 10 }, 4],
  [{ country: 'AU', region: 'New South Wales', city: 'Sydney', language: 'en', hour: 1 }, 4],
  [{ country: 'BR', region: 'São Paulo', city: 'São Paulo', language: 'pt', hour: 14 }, 3],
  [{ country: 'NL', region: 'North Holland', city: 'Amsterdam', language: 'nl', hour: 11 }, 2],
  [{ country: 'SG', region: 'Singapore', city: 'Singapore', language: 'en', hour: 3 }, 2],
];
const sources: [{ source: string; medium: string; referrerHost: string | null }, number][] = [
  [{ source: 'Direct', medium: 'direct', referrerHost: null }, 34],
  [{ source: 'Google', medium: 'search', referrerHost: 'google.com' }, 30],
  [{ source: 'LinkedIn', medium: 'social', referrerHost: 'linkedin.com' }, 13],
  [{ source: 'X (Twitter)', medium: 'social', referrerHost: 't.co' }, 4],
  [{ source: 'Instagram', medium: 'social', referrerHost: 'instagram.com' }, 4],
  [{ source: 'Bing', medium: 'search', referrerHost: 'bing.com' }, 3],
  [{ source: 'newsletter', medium: 'email', referrerHost: null }, 5],
  [{ source: 'designweekly.example', medium: 'referral', referrerHost: 'designweekly.example' }, 4],
];
const devices: [{ device: string; browser: string; os: string }, number][] = [
  [{ device: 'desktop', browser: 'Chrome', os: 'macOS' }, 24],
  [{ device: 'desktop', browser: 'Chrome', os: 'Windows' }, 18],
  [{ device: 'desktop', browser: 'Safari', os: 'macOS' }, 8],
  [{ device: 'desktop', browser: 'Edge', os: 'Windows' }, 6],
  [{ device: 'desktop', browser: 'Firefox', os: 'Windows' }, 3],
  [{ device: 'mobile', browser: 'Safari', os: 'iOS' }, 22],
  [{ device: 'mobile', browser: 'Chrome', os: 'Android' }, 15],
  [{ device: 'tablet', browser: 'Safari', os: 'iOS' }, 4],
];
const pages: [string, number][] = [
  ['/', 55],
  ['/pricing', 16],
  ['/about', 10],
  ['/contact', 8],
  ['/terms', 2],
  ['/privacy', 2],
];

let visits = 0;
let views = 0;
let events = 0;
const now = Date.now();

for (let back = days - 1; back >= 0; back--) {
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  dayStart.setTime(dayStart.getTime() - back * 86_400_000);
  const weekday = dayStart.getUTCDay();
  const growth = 0.6 + 0.4 * ((days - back) / days); // traffic grows over time
  const base = weekday === 0 || weekday === 6 ? 14 : 30;
  const count = Math.round(base * growth * (0.7 + Math.random() * 0.6));

  for (let v = 0; v < count; v++) {
    const place = pick(places);
    const channel = pick(sources);
    const client = pick(devices);
    const bot = Math.random() < 0.04;
    const visitorHash = randomBytes(16).toString('hex');
    const sessionId = randomUUID();
    const hour = Math.min(23, Math.max(0, Math.round(place.hour + (Math.random() - 0.5) * 8) % 24));
    let at = dayStart.getTime() + hour * 3_600_000 + Math.floor(Math.random() * 3_600_000);
    if (at > now) at = now - Math.floor(Math.random() * 600_000);
    const campaign =
      channel.source === 'newsletter'
        ? 'autumn_update'
        : channel.source === 'LinkedIn' && Math.random() < 0.4
          ? 'launch_post'
          : null;

    const length = Math.random() < 0.55 ? 1 : 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < length; i++) {
      const path = i === 0 ? pick(pages) : pick(pages);
      const id = randomUUID();
      await repo.insertView({
        id,
        path,
        referrerHost: i === 0 ? channel.referrerHost : null,
        source: i === 0 ? channel.source : 'Direct',
        medium: i === 0 ? channel.medium : 'direct',
        campaign: i === 0 ? campaign : null,
        country: place.country,
        region: place.region,
        city: place.city,
        device: bot ? 'bot' : client.device,
        browser: bot ? null : client.browser,
        os: bot ? null : client.os,
        language: place.language,
        timeZone: null,
        colorScheme: Math.random() < 0.35 ? 'dark' : 'light',
        visitorHash,
        sessionId,
        isEntry: i === 0,
        isBot: bot,
        createdAt: new Date(at),
      });
      if (!bot && Math.random() < 0.8) {
        await repo.setDuration(id, 8 + Math.floor(Math.random() * 110), new Date(0));
      }
      views++;
      at += 20_000 + Math.floor(Math.random() * 90_000);
    }
    visits++;

    if (!bot) {
      const made: NewAnalyticsEvent[] = [];
      const base = {
        label: null,
        visitorHash,
        sessionId,
        source: channel.source,
        medium: channel.medium,
        campaign,
        country: place.country,
        region: place.region,
        createdAt: new Date(at),
      };
      if (Math.random() < 0.09)
        made.push({
          ...base,
          name: 'cta_click',
          label: Math.random() < 0.5 ? 'book_a_call' : 'get_started',
        });
      if (Math.random() < 0.018) made.push({ ...base, name: 'contact_submitted' });
      if (Math.random() < 0.012) made.push({ ...base, name: 'signup_completed' });
      if (Math.random() < 0.007) made.push({ ...base, name: 'trial_started' });
      for (const e of made) {
        await repo.insertEvent(e);
        events++;
      }
    }
  }
}

console.log(
  `Added ${views} page views in ${visits} visits and ${events} events over ${days} days.`,
);
console.log('Open http://localhost:5173/admin/analytics (sign in as an owner or admin).');
await pool.end();
