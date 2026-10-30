import { createHmac } from 'node:crypto';
import { ANALYTICS_RANGES, type AnalyticsRange } from '@narua/shared';
import Bowser from 'bowser';
import { isbot } from 'isbot';

// ---------------------------------------------------------------------------------------------
// Where did the visitor come from?
// ---------------------------------------------------------------------------------------------

interface KnownSite {
  match: RegExp;
  name: string;
  medium: 'search' | 'social';
}

/** Well-known search engines and social sites, so "l.facebook.com" and "m.facebook.com" are one row. */
const KNOWN_SITES: KnownSite[] = [
  { match: /(^|\.)google\.[a-z.]+$/, name: 'Google', medium: 'search' },
  { match: /(^|\.)bing\.com$/, name: 'Bing', medium: 'search' },
  { match: /(^|\.)duckduckgo\.com$/, name: 'DuckDuckGo', medium: 'search' },
  { match: /(^|\.)yahoo\.[a-z.]+$/, name: 'Yahoo', medium: 'search' },
  { match: /(^|\.)ecosia\.org$/, name: 'Ecosia', medium: 'search' },
  { match: /(^|\.)baidu\.com$/, name: 'Baidu', medium: 'search' },
  { match: /(^|\.)yandex\.[a-z.]+$/, name: 'Yandex', medium: 'search' },
  { match: /(^|\.)brave\.com$/, name: 'Brave', medium: 'search' },
  { match: /(^|\.)startpage\.com$/, name: 'Startpage', medium: 'search' },
  { match: /(^|\.)(linkedin\.com|lnkd\.in)$/, name: 'LinkedIn', medium: 'social' },
  { match: /(^|\.)(facebook\.com|fb\.com|fb\.me)$/, name: 'Facebook', medium: 'social' },
  { match: /(^|\.)instagram\.com$/, name: 'Instagram', medium: 'social' },
  { match: /(^|\.)(twitter\.com|x\.com|t\.co)$/, name: 'X (Twitter)', medium: 'social' },
  { match: /(^|\.)(youtube\.com|youtu\.be)$/, name: 'YouTube', medium: 'social' },
  { match: /(^|\.)reddit\.com$/, name: 'Reddit', medium: 'social' },
  { match: /(^|\.)pinterest\.[a-z.]+$/, name: 'Pinterest', medium: 'social' },
  { match: /(^|\.)tiktok\.com$/, name: 'TikTok', medium: 'social' },
  { match: /(^|\.)threads\.(net|com)$/, name: 'Threads', medium: 'social' },
  { match: /(^|\.)behance\.net$/, name: 'Behance', medium: 'social' },
  { match: /(^|\.)dribbble\.com$/, name: 'Dribbble', medium: 'social' },
  { match: /(^|\.)whatsapp\.com$/, name: 'WhatsApp', medium: 'social' },
];

export interface Attribution {
  /** Host of the page that linked here (no path, no query). Null: direct, or our own site. */
  referrerHost: string | null;
  source: string;
  medium: string;
  campaign: string | null;
}

const clip = (value: string | undefined, max: number) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : null;
};

/**
 * Turns the raw referrer and the campaign tags of the first page of a visit into a channel.
 * Campaign tags (utm_*) win over the referrer. Our own site counts as "direct".
 */
export function parseAttribution(input: {
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  /** The site's own host(s), e.g. "naruadesign.com": links from our own pages are not a source. */
  ownHosts: string[];
}): Attribution {
  let host: string | null = null;
  if (input.referrer) {
    try {
      const url = new URL(input.referrer);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        host = url.hostname.toLowerCase().replace(/^www\./, '') || null;
      }
    } catch {
      host = null;
    }
  }
  if (host && input.ownHosts.some((own) => host === own || host!.endsWith(`.${own}`))) host = null;

  const known = host ? KNOWN_SITES.find((site) => site.match.test(host)) : undefined;
  const utmSource = clip(input.utmSource, 100)?.toLowerCase() ?? null;
  const utmMedium = clip(input.utmMedium, 100)?.toLowerCase() ?? null;

  const source = utmSource ?? known?.name ?? host ?? 'Direct';
  const medium =
    utmMedium ?? known?.medium ?? (host ? 'referral' : utmSource ? 'campaign' : 'direct');
  return {
    referrerHost: host ? host.slice(0, 120) : null,
    source,
    medium,
    campaign: clip(input.utmCampaign, 100)?.toLowerCase() ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// Which browser and device?
// ---------------------------------------------------------------------------------------------

export type DeviceKind = 'desktop' | 'mobile' | 'tablet' | 'bot' | 'unknown';

export interface Client {
  device: DeviceKind;
  browser: string | null;
  os: string | null;
  isBot: boolean;
}

/** Reads the user-agent text into browser / system / device. The raw text is never stored. */
export function parseClient(userAgent: string, viewportWidth?: number): Client {
  if (!userAgent.trim() || isbot(userAgent)) {
    return { device: 'bot', browser: null, os: null, isBot: true };
  }
  const result = Bowser.parse(userAgent);
  const platform = result.platform.type;
  let device: DeviceKind =
    platform === 'mobile' || platform === 'tablet' || platform === 'desktop' ? platform : 'unknown';
  // An unknown device is guessed from the window width.
  if (device === 'unknown' && viewportWidth !== undefined) {
    device = viewportWidth < 700 ? 'mobile' : viewportWidth < 1100 ? 'tablet' : 'desktop';
  }
  const name = (value: string | undefined) => (value ? value.slice(0, 40) : null);
  return {
    device,
    browser: name(result.browser.name),
    os: name(result.os.name),
    isBot: false,
  };
}

/** "en-US" and "en_us" both become "en". */
export function primaryLanguage(tag: string | undefined): string | null {
  const primary = tag?.split(/[-_]/)[0]?.toLowerCase();
  return primary && /^[a-z]{2,8}$/.test(primary) ? primary : null;
}

// ---------------------------------------------------------------------------------------------
// Who is it? (without cookies and without keeping the IP)
// ---------------------------------------------------------------------------------------------

export const utcDay = (at: Date) => at.toISOString().slice(0, 10);

/**
 * A visitor is a keyed hash of IP + browser + the UTC date. The key is a server secret, so the hash
 * cannot be reversed to an IP, and the date changes it every day, so nobody can be followed from
 * one day to the next.
 */
export function visitorHash(secret: string, ip: string, userAgent: string, at: Date): string {
  return createHmac('sha256', `${secret}:analytics`)
    .update(`${utcDay(at)}|${ip}|${userAgent}`)
    .digest('hex')
    .slice(0, 32);
}

// ---------------------------------------------------------------------------------------------
// Dashboard periods (cut at midnight in the admin's time zone)
// ---------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;

export const RANGE_DAYS: Record<AnalyticsRange, number> = {
  today: 1,
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '12m': 365,
};

interface Wall {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

/** The wall-clock reading in a time zone. */
function wallClock(at: Date, timeZone: string): Wall {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    y: get('year'),
    m: get('month'),
    d: get('day'),
    h: get('hour'),
    mi: get('minute'),
    s: get('second'),
  };
}

/** The instant of the most recent midnight in the time zone (within an hour across a DST change). */
export function startOfDayIn(timeZone: string, at: Date): Date {
  const w = wallClock(at, timeZone);
  const wallNow = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  const offset = wallNow - Math.floor(at.getTime() / 1000) * 1000;
  return new Date(Date.UTC(w.y, w.m - 1, w.d) - offset);
}

/** The calendar date (YYYY-MM-DD) in the time zone. */
export function dayIn(timeZone: string, at: Date): string {
  const w = wallClock(at, timeZone);
  return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
}

/** Every date from `from` to `to`, both included (dates as YYYY-MM-DD; no time zone maths needed). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export interface Period {
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
}

/** "Last 7 days" = today and the six days before, from midnight; compared with an equally long period before. */
export function periodFor(range: AnalyticsRange, timeZone: string, now: Date): Period {
  const days = RANGE_DAYS[range];
  const from = new Date(startOfDayIn(timeZone, now).getTime() - (days - 1) * DAY_MS);
  const length = now.getTime() - from.getTime();
  return {
    from,
    to: now,
    previousFrom: new Date(from.getTime() - length),
    previousTo: from,
  };
}

export const isAnalyticsRange = (value: string): value is AnalyticsRange =>
  (ANALYTICS_RANGES as readonly string[]).includes(value);
