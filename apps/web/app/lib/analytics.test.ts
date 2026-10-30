import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  analyticsAllowed,
  ctaLabel,
  leavePage,
  resetAnalyticsForTests,
  setOptOut,
  trackPageview,
} from './analytics';

const beacon = vi.fn<(url: string, data: Blob) => boolean>(() => true);

/** Everything sent so far, as [url, body]. */
async function sent() {
  return Promise.all(
    beacon.mock.calls.map(async ([url, blob]) => [url, JSON.parse(await blob.text())]),
  );
}

function setReferrer(value: string) {
  Object.defineProperty(document, 'referrer', { value, configurable: true });
}

beforeEach(() => {
  beacon.mockClear();
  resetAnalyticsForTests();
  window.localStorage.clear();
  Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
  Object.defineProperty(navigator, 'doNotTrack', { value: null, configurable: true });
  setReferrer('');
  window.history.replaceState({}, '', '/');
});

afterEach(() => vi.useRealTimers());

describe('trackPageview', () => {
  it('sends the page with where the visitor came from, only for the first page of a visit', async () => {
    setReferrer('https://www.google.com/');
    window.history.replaceState({}, '', '/?utm_source=Newsletter&utm_campaign=spring');
    trackPageview('/');
    vi.setSystemTime(Date.now() + 2000);
    trackPageview('/pricing');

    const views = (await sent())
      .map(([url, body]) => ({ url, ...body }))
      .filter((m) => m.url === '/api/analytics/view');
    const [first, second] = views;
    expect(first).toMatchObject({
      url: '/api/analytics/view',
      path: '/',
      referrer: 'https://www.google.com/',
      utmSource: 'Newsletter',
      utmCampaign: 'spring',
      language: expect.any(String),
      timeZone: expect.any(String),
    });
    expect(first.viewId).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).toMatchObject({ path: '/pricing' });
    expect(second.referrer).toBeUndefined();
    expect(second.utmSource).toBeUndefined();
    expect(second.viewId).not.toBe(first.viewId);
  });

  it('never sends private pages', async () => {
    for (const path of ['/dashboard', '/admin', '/admin/users', '/login', '/projects/1'])
      trackPageview(path);
    expect(beacon).not.toHaveBeenCalled();
  });

  it('counts a page only once when it is reported twice in a moment (React development mode)', () => {
    trackPageview('/about');
    trackPageview('/about');
    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it('sends nothing for "Do Not Track", Global Privacy Control or the visitor opt-out', () => {
    Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true });
    trackPageview('/');
    Object.defineProperty(navigator, 'doNotTrack', { value: null, configurable: true });
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
    trackPageview('/about');
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: false, configurable: true });
    setOptOut(true);
    expect(analyticsAllowed()).toBe(false);
    trackPageview('/pricing');
    expect(beacon).not.toHaveBeenCalled();

    setOptOut(false);
    expect(analyticsAllowed()).toBe(true);
  });
});

describe('time on page', () => {
  it('reports the seconds the page was open when the visitor leaves', async () => {
    vi.useFakeTimers();
    trackPageview('/pricing');
    vi.advanceTimersByTime(12_400);
    leavePage();
    const calls = await sent();
    expect(calls[1]).toEqual([
      '/api/analytics/leave',
      { viewId: calls[0]![1].viewId, seconds: 12.4 },
    ]);
  });

  it('says nothing for a page that was only there for a blink, or twice', async () => {
    vi.useFakeTimers();
    trackPageview('/pricing');
    vi.advanceTimersByTime(300);
    leavePage();
    leavePage();
    expect(beacon).toHaveBeenCalledTimes(1); // the view only
  });
});

describe('ctaLabel', () => {
  const link = (href: string, text: string) => {
    const a = document.createElement('a');
    a.setAttribute('href', href);
    a.textContent = text;
    return a;
  };

  it('names buttons that lead to getting in touch or signing up', () => {
    expect(ctaLabel(link('/#contact', 'Book a call'))).toBe('book_a_call');
    expect(ctaLabel(link('/#contact', 'Talk to Us'))).toBe('talk_to_us');
    expect(ctaLabel(link('/register', ' Get started '))).toBe('get_started');
    expect(ctaLabel(link('/subscribe?plan=pro&interval=month', 'Choose Pro'))).toBe('choose_pro');
    expect(ctaLabel(link('/contact', 'Contact'))).toBe('contact');
  });

  it('ignores every other link and links without text', () => {
    expect(ctaLabel(link('/about', 'About'))).toBeNull();
    expect(ctaLabel(link('/#pricing', 'Pricing'))).toBeNull();
    expect(ctaLabel(link('https://example.com/register', 'x'))).toBeNull();
    expect(ctaLabel(link('/register', '   '))).toBeNull();
  });
});
