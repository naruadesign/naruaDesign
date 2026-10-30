/**
 * Site statistics, browser side. Counts views of the public pages only (never the dashboard or the
 * admin), with no cookie and nothing that identifies a person. Sends: the page, where the visitor
 * came from, language, time zone, window width and light/dark preference. The server works out the
 * country from the IP address and does not keep the address.
 *
 * Not sent for visitors who set "Do Not Track" / Global Privacy Control or use the opt-out on the
 * Privacy page.
 */
import { ANALYTICS_PATHS, normalizeAnalyticsPath } from '@narua/shared';

const OPT_OUT_KEY = 'narua-no-analytics';

const canUseBrowser = () => typeof window !== 'undefined' && typeof document !== 'undefined';

/** The visitor's own choice, kept in this browser only. */
export function isOptedOut(): boolean {
  if (!canUseBrowser()) return true;
  try {
    return window.localStorage.getItem(OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

const OPT_OUT_EVENT = 'narua-analytics-opt-out';

export function setOptOut(optOut: boolean) {
  try {
    if (optOut) window.localStorage.setItem(OPT_OUT_KEY, '1');
    else window.localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    /* private mode: nothing to remember */
  }
  window.dispatchEvent(new Event(OPT_OUT_EVENT));
}

/** For React's useSyncExternalStore: tells a component when the choice changes (also from another tab). */
export function subscribeOptOut(onChange: () => void) {
  window.addEventListener(OPT_OUT_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(OPT_OUT_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** False when the browser asks not to be tracked, or the visitor opted out. */
export function analyticsAllowed(): boolean {
  if (!canUseBrowser()) return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  if (nav.doNotTrack === '1' || nav.msDoNotTrack === '1' || nav.globalPrivacyControl === true)
    return false;
  return !isOptedOut();
}

function send(url: string, body: unknown) {
  const json = JSON.stringify(body);
  try {
    if (navigator.sendBeacon?.(url, new Blob([json], { type: 'application/json' }))) return;
  } catch {
    /* fall back to fetch */
  }
  void fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: json,
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => undefined);
}

interface CurrentView {
  id: string;
  path: string;
  startedAt: number;
  /** Milliseconds the page was actually visible (a background tab does not count). */
  visibleMs: number;
  visibleSince: number | null;
}

let current: CurrentView | null = null;
/** The referrer and campaign tags belong to the first page of a visit only. */
let firstView = true;

const now = () => Date.now();

function pauseClock() {
  if (current?.visibleSince != null) {
    current.visibleMs += now() - current.visibleSince;
    current.visibleSince = null;
  }
}

function resumeClock() {
  if (current && current.visibleSince == null) current.visibleSince = now();
}

/** Counts a page view. Does nothing for pages that are not public or when tracking is off. */
export function trackPageview(pathname: string) {
  if (!analyticsAllowed()) return;
  const path = normalizeAnalyticsPath(pathname);
  if (!(ANALYTICS_PATHS as readonly string[]).includes(path)) {
    leavePage(); // moving from a public page to a private one
    return;
  }
  // React's development mode runs effects twice: one view per page and moment.
  if (current && current.path === path && now() - current.startedAt < 1000) return;

  leavePage();
  const params = new URLSearchParams(window.location.search);
  const view = {
    viewId: crypto.randomUUID(),
    path,
    ...(firstView && {
      referrer: document.referrer || undefined,
      utmSource: params.get('utm_source') ?? undefined,
      utmMedium: params.get('utm_medium') ?? undefined,
      utmCampaign: params.get('utm_campaign') ?? undefined,
    }),
    language: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    viewportWidth: window.innerWidth,
    colorScheme: window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  };
  firstView = false;
  current = {
    id: view.viewId,
    path,
    startedAt: now(),
    visibleMs: 0,
    visibleSince: document.visibilityState === 'hidden' ? null : now(),
  };
  send('/api/analytics/view', view);
}

/** Reports how long the page was visible. Called when the visitor goes elsewhere or closes the tab. */
export function leavePage() {
  if (!current) return;
  pauseClock();
  const { id, visibleMs } = current;
  current = null;
  if (visibleMs >= 1000) send('/api/analytics/leave', { viewId: id, seconds: visibleMs / 1000 });
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

/** Links that lead towards getting in touch or signing up. */
const CTA_TARGET = /(^|\/)(#contact|contact|register|subscribe)(\?|#|$)/;

/** The label of a "call to action" link (e.g. "book_a_call"), or null for any other link. */
export function ctaLabel(link: HTMLAnchorElement): string | null {
  const href = link.getAttribute('href') ?? '';
  // Only our own links: an external address that happens to end in /register is not ours.
  if (!/^(\/|#)/.test(href) || !CTA_TARGET.test(href)) return null;
  const label = slug(link.textContent ?? '');
  return label || null;
}

function onClick(event: MouseEvent) {
  if (!analyticsAllowed()) return;
  const link = (event.target as Element | null)?.closest?.('a');
  if (!link) return;
  const label = ctaLabel(link);
  if (label) send('/api/analytics/event', { name: 'cta_click', label });
}

let installed = false;

/** Starts listening for clicks, visibility changes and the page being closed. Safe to call twice. */
export function startAnalytics() {
  if (!canUseBrowser() || installed) return () => undefined;
  installed = true;
  const visibility = () => (document.visibilityState === 'hidden' ? pauseClock() : resumeClock());
  document.addEventListener('click', onClick, true);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', leavePage);
  return () => {
    installed = false;
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', leavePage);
  };
}

/** For tests: forget everything. */
export function resetAnalyticsForTests() {
  current = null;
  firstView = true;
}
