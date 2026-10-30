import {
  ANALYTICS_EVENT_LABELS,
  ANALYTICS_RANGES,
  ANALYTICS_RANGE_LABELS,
  type AnalyticsPlaceRow,
  type AnalyticsRange,
  type AnalyticsReport,
  type AnalyticsRow,
} from '@narua/shared';
import { useEffect, useState } from 'react';
import adminStyles from '~/components/admin/admin.module.css';
import styles from '~/components/admin/analytics/analytics.module.css';
import { BarList, type BarRow } from '~/components/admin/analytics/BarList';
import { ColumnChart } from '~/components/admin/analytics/ColumnChart';
import {
  change,
  channelName,
  countryName,
  flag,
  formatCount,
  formatDuration,
  formatHour,
  formatPercent,
  languageName,
  WEEKDAYS,
  type Change,
} from '~/components/admin/analytics/format';
import { TrendChart } from '~/components/admin/analytics/TrendChart';
import { Alert } from '~/components/ui/Alert/Alert';
import { Card } from '~/components/ui/Card/Card';
import { Loading } from '~/components/ui/Loading/Loading';
import { pageMeta } from '~/content/site';
import { api, ApiError } from '~/lib/api';

export const meta = () => pageMeta('Analytics · Admin');

const REFRESH_MS = 60_000;

/** The visitor's own time zone: days are cut at midnight here. */
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export default function AdminAnalytics() {
  const [range, setRange] = useState<AnalyticsRange>('30d');
  // The answer is kept with the period it belongs to: while a new period loads, the old numbers
  // stay on screen (dimmed), so nothing flashes or jumps.
  const [loaded, setLoaded] = useState<{ range: AnalyticsRange; report: AnalyticsReport } | null>(
    null,
  );
  const [error, setError] = useState('');
  const [timeZone] = useState(browserTimeZone);
  const report = loaded?.report ?? null;
  const busy = loaded?.range !== range && !error;

  // Load when the period changes, and refresh quietly every minute while the tab is visible.
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .get<AnalyticsReport>(`/admin/analytics?range=${range}&tz=${encodeURIComponent(timeZone)}`)
        .then((data) => {
          if (cancelled) return;
          setLoaded({ range, report: data });
          setError('');
        })
        .catch((err: unknown) => {
          if (!cancelled)
            setError(err instanceof ApiError ? err.message : 'Could not load the statistics.');
        });
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [range, timeZone]);

  return (
    <div className={styles.root}>
      <header className={adminStyles.header}>
        <div>
          <h1 className={adminStyles.title}>Analytics</h1>
          <p className={adminStyles.subtitle}>
            Who visits the public pages of naruadesign.com, from where, and what they do. No
            cookies, no IP addresses stored.
          </p>
        </div>
      </header>

      <div className={styles.controls}>
        <div className={adminStyles.tabs} role="group" aria-label="Period">
          {ANALYTICS_RANGES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={r === range}
              className={`${adminStyles.tab} ${r === range ? adminStyles.tabActive : ''}`}
              onClick={() => setRange(r)}
            >
              {ANALYTICS_RANGE_LABELS[r]}
            </button>
          ))}
        </div>
        {report && (
          <span className={styles.live} aria-live="polite">
            <span className={styles.liveDot} aria-hidden="true" />
            {report.liveVisitors} {report.liveVisitors === 1 ? 'visitor' : 'visitors'} in the last
            30 minutes
          </span>
        )}
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {!report && !error && <Loading />}
      {report && (
        <div className={`${adminStyles.stack} ${busy ? styles.loading : ''}`} aria-busy={busy}>
          <Dashboard report={report} />
        </div>
      )}
    </div>
  );
}

function Dashboard({ report }: { report: AnalyticsReport }) {
  const { totals: t, previous: p } = report;

  const tiles: { label: string; value: string; delta: Change; upIsGood: boolean }[] = [
    {
      label: 'Page views',
      value: formatCount(t.views),
      delta: change(t.views, p.views),
      upIsGood: true,
    },
    {
      label: 'Visitors',
      value: formatCount(t.visitors),
      delta: change(t.visitors, p.visitors),
      upIsGood: true,
    },
    {
      label: 'Visits',
      value: formatCount(t.sessions),
      delta: change(t.sessions, p.sessions),
      upIsGood: true,
    },
    {
      label: 'Bounce rate',
      value: t.sessions ? formatPercent(t.bounceRate) : '–',
      delta: change(Math.round(t.bounceRate * 100), Math.round(p.bounceRate * 100)),
      upIsGood: false,
    },
    {
      label: 'Time per visit',
      value: formatDuration(t.avgVisitSeconds),
      delta: change(t.avgVisitSeconds, p.avgVisitSeconds),
      upIsGood: true,
    },
    {
      label: 'Pages per visit',
      value: t.sessions ? t.viewsPerVisit.toFixed(1) : '–',
      delta: change(Math.round(t.viewsPerVisit * 10), Math.round(p.viewsPerVisit * 10)),
      upIsGood: true,
    },
  ];

  return (
    <>
      <div className={`${adminStyles.stats} ${styles.tiles}`}>
        {tiles.map((tile) => {
          const good =
            tile.delta.direction === 'same' || tile.delta.direction === 'new'
              ? ''
              : (tile.delta.direction === 'up') === tile.upIsGood
                ? styles.deltaGood
                : styles.deltaBad;
          return (
            <div key={tile.label} className={adminStyles.stat}>
              <div className={adminStyles.statValue}>{tile.value}</div>
              <div className={adminStyles.statLabel}>{tile.label}</div>
              <span className={styles.tileDelta}>
                <span className={good}>{tile.delta.text}</span> vs the period before
              </span>
            </div>
          );
        })}
      </div>

      {report.geoMissing && (
        <Alert variant="info">
          The visitor-location database is not installed on this server yet, so countries and states
          show as unknown. It downloads by itself on the server (staging and production); on your
          own computer run <code>npm run geoip:update -w @narua/api</code>.
        </Alert>
      )}

      <Card
        title="Page views and visitors"
        description="Visitors are counted once per day; a person who comes on two days counts twice."
      >
        <TrendChart days={report.series} />
      </Card>

      <div className={styles.gridWide}>
        <Card title="Top pages" description="Entry: the visit started here. Exit: it ended here.">
          <PagesTable rows={report.pages} />
        </Card>
        <Card
          title="Where visits come from"
          description="Each visit is credited to its first page."
        >
          <BarList
            unit="visits"
            empty="No visits yet."
            rows={report.sources.map((s) => ({
              key: `${s.label}/${s.medium}`,
              name: channelName(s.label),
              label: channelName(s.label),
              value: s.views,
              hint: s.medium,
            }))}
          />
        </Card>
      </div>

      <div className={styles.grid3}>
        <Card title="Countries">
          <BarList unit="page views" rows={placeRows(report.countries, 'country')} />
        </Card>
        <Card title="States and provinces">
          <BarList unit="page views" rows={placeRows(report.regions, 'region')} />
        </Card>
        <Card title="Cities" description="Only cities with at least 5 visitors are shown.">
          <BarList
            unit="page views"
            empty="No city has 5 visitors yet."
            rows={placeRows(report.cities, 'city')}
          />
        </Card>
      </div>

      <Card
        title="Conversions"
        description="What visitors do. Each is credited to where they first came from that day."
      >
        <ul className={styles.events}>
          {report.events.map((e) => (
            <li key={e.name}>
              <div className={styles.eventHead}>
                <span>{ANALYTICS_EVENT_LABELS[e.name]}</span>
                <span className={styles.eventCount}>{formatCount(e.count)}</span>
              </div>
              {e.count > 0 && (
                <p className={styles.eventMeta}>
                  From: {e.bySource.map((s) => `${s.label} ${s.count}`).join(', ')}
                  {' · '}
                  Countries:{' '}
                  {e.byCountry.map((c) => `${countryName(c.label)} ${c.count}`).join(', ')}
                </p>
              )}
            </li>
          ))}
        </ul>
      </Card>

      {report.campaigns.length > 0 && (
        <Card
          title="Campaigns"
          description="Links you tagged with utm_source, utm_medium and utm_campaign."
        >
          <div className={adminStyles.tableWrap}>
            <table className={adminStyles.table}>
              <thead>
                <tr>
                  <th scope="col">Campaign</th>
                  <th scope="col">Source</th>
                  <th scope="col">Medium</th>
                  <th scope="col">Visits</th>
                  <th scope="col">Visitors</th>
                </tr>
              </thead>
              <tbody>
                {report.campaigns.map((c) => (
                  <tr key={`${c.source}/${c.medium}/${c.campaign}`}>
                    <th scope="row" className={styles.rowHead}>
                      {c.campaign}
                    </th>
                    <td>{c.source}</td>
                    <td>{c.medium}</td>
                    <td>{formatCount(c.views)}</td>
                    <td>{formatCount(c.visitors)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className={styles.grid}>
        <Card title="Devices">
          <BarList unit="page views" rows={simpleRows(report.devices, (l) => capitalize(l))} />
        </Card>
        <Card title="Browsers">
          <BarList unit="page views" rows={simpleRows(report.browsers)} />
        </Card>
        <Card title="Operating systems">
          <BarList unit="page views" rows={simpleRows(report.systems)} />
        </Card>
        <Card title="Languages">
          <BarList unit="page views" rows={simpleRows(report.languages, languageName)} />
        </Card>
      </div>

      <div className={styles.grid}>
        <Card
          title="Busiest days of the week"
          description={`In your time zone (${report.timeZone}).`}
        >
          <ColumnChart
            values={report.weekdays}
            names={WEEKDAYS}
            labels={WEEKDAYS}
            unit="page views"
            caption="Page views by day of the week"
          />
        </Card>
        <Card title="Busiest hours" description={`In your time zone (${report.timeZone}).`}>
          <ColumnChart
            values={report.hours}
            names={report.hours.map((_, h) => formatHour(h))}
            labels={report.hours.map((_, h) => (h % 6 === 0 ? formatHour(h) : ''))}
            unit="page views"
            caption="Page views by hour of the day"
          />
        </Card>
      </div>

      <p className={styles.note}>
        Crawlers that run JavaScript are not included: {formatCount(report.botViews)} such views in
        this period. Staff visits and visitors who send “Do Not Track” are never counted. Locations
        are approximate and come from the free IP database by{' '}
        <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer">
          DB-IP.com
        </a>{' '}
        (CC BY 4.0).
      </p>
    </>
  );
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function simpleRows(rows: AnalyticsRow[], name: (label: string) => string = (l) => l): BarRow[] {
  return rows.map((r) => ({
    key: r.label,
    name: name(r.label),
    label: name(r.label),
    value: r.views,
    hint: `${formatCount(r.visitors)} ${r.visitors === 1 ? 'visitor' : 'visitors'}`,
  }));
}

function placeRows(rows: AnalyticsPlaceRow[], level: 'country' | 'region' | 'city'): BarRow[] {
  return rows.map((r) => {
    const country = countryName(r.country);
    // Short on screen (the flag shows the country); the full place is in the hover text.
    const short =
      (level === 'country' ? country : level === 'region' ? r.region : r.city) ?? country;
    const full =
      level === 'country'
        ? country
        : level === 'region'
          ? `${r.region}, ${country}`
          : `${r.city}, ${r.region ?? country}, ${country}`;
    return {
      key: `${r.country}/${r.region}/${r.city}`,
      name: full,
      label: (
        <>
          <span aria-hidden="true">{flag(r.country)}</span> {short}
        </>
      ),
      value: r.views,
      hint: `${formatCount(r.visitors)} ${r.visitors === 1 ? 'visitor' : 'visitors'}`,
    };
  });
}

function PagesTable({ rows }: { rows: AnalyticsReport['pages'] }) {
  if (rows.length === 0) return <p className={styles.empty}>No page views yet.</p>;
  return (
    <div className={adminStyles.tableWrap}>
      <table className={adminStyles.table}>
        <thead>
          <tr>
            <th scope="col">Page</th>
            <th scope="col">Views</th>
            <th scope="col">Visitors</th>
            <th scope="col">Entry</th>
            <th scope="col">Exit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className={styles.rowHead}>
                {r.label}
              </th>
              <td>{formatCount(r.views)}</td>
              <td>{formatCount(r.visitors)}</td>
              <td>{formatCount(r.entries)}</td>
              <td>{formatCount(r.exits)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
