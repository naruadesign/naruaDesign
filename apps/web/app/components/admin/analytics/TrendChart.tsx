import type { AnalyticsDay } from '@narua/shared';
import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatCount, longDay, niceMax, shortDay } from './format';
import styles from './analytics.module.css';

const W = 720;
const H = 240;
const PAD = { left: 44, right: 16, top: 12, bottom: 28 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

/** Views and visitors per day: two thin lines, a hover/keyboard readout, and a table view. */
export function TrendChart({ days }: { days: AnalyticsDay[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const titleId = useId();

  const max = niceMax(Math.max(...days.map((d) => Math.max(d.views, d.visitors)), 0));
  const x = (i: number) =>
    PAD.left + (days.length <= 1 ? PLOT_W / 2 : (i * PLOT_W) / (days.length - 1));
  const y = (value: number) => PAD.top + PLOT_H * (1 - value / max);
  const line = (pick: (d: AnalyticsDay) => number) =>
    days
      .map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(pick(d)).toFixed(1)}`)
      .join(' ');

  const ticks = [0, 1, 2, 3, 4].map((n) => (max * n) / 4);
  const labelEvery = Math.max(1, Math.ceil(days.length / 6));
  const hasData = days.some((d) => d.views > 0);
  const current = active === null ? null : days[active];

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const index = days.length <= 1 ? 0 : Math.round(((px - PAD.left) / PLOT_W) * (days.length - 1));
    setActive(Math.min(days.length - 1, Math.max(0, index)));
  };
  const keys = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowLeft') setActive((i) => Math.max(0, (i ?? days.length) - 1));
    else if (e.key === 'ArrowRight') setActive((i) => Math.min(days.length - 1, (i ?? -1) + 1));
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };

  return (
    <div>
      <div className={styles.chartHead}>
        <ul className={styles.legend} aria-label="Legend">
          <li>
            <span className={styles.key} style={{ background: 'var(--viz-1)' }} /> Page views
          </li>
          <li>
            <span className={styles.key} style={{ background: 'var(--viz-2)' }} /> Visitors
          </li>
        </ul>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={table}
          onClick={() => setTable((v) => !v)}
        >
          {table ? 'Show chart' : 'Show table'}
        </button>
      </div>

      {table ? (
        <div className={styles.tableWrap}>
          <table className={styles.dataTable}>
            <caption className={styles.srOnly}>Page views and visitors per day</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col" className={styles.num}>
                  Page views
                </th>
                <th scope="col" className={styles.num}>
                  Visitors
                </th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day}>
                  <th scope="row">{longDay(d.day)}</th>
                  <td className={styles.num}>{d.views}</td>
                  <td className={styles.num}>{d.visitors}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.chartWrap}>
          <svg
            className={styles.svg}
            viewBox={`0 0 ${W} ${H}`}
            role="group"
            aria-labelledby={titleId}
            tabIndex={0}
            onPointerMove={move}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive((i) => i ?? days.length - 1)}
            onBlur={() => setActive(null)}
            onKeyDown={keys}
          >
            <title id={titleId}>
              Page views and visitors per day. Use the left and right arrow keys to read each day.
            </title>
            <g className={styles.gridLines}>
              {ticks.map((t) => (
                <line
                  key={t}
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={y(t)}
                  y2={y(t)}
                  strokeWidth={1}
                />
              ))}
            </g>
            {ticks.map((t) => (
              <text
                key={t}
                x={PAD.left - 8}
                y={y(t) + 4}
                textAnchor="end"
                className={styles.axisText}
              >
                {formatCount(t)}
              </text>
            ))}
            {days.map((d, i) =>
              i % labelEvery === 0 ? (
                <text
                  key={d.day}
                  x={x(i)}
                  y={H - 8}
                  textAnchor="middle"
                  className={styles.axisText}
                >
                  {shortDay(d.day)}
                </text>
              ) : null,
            )}

            {days.length > 1 && (
              <>
                <path
                  d={line((d) => d.visitors)}
                  fill="none"
                  stroke="var(--viz-2)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <path
                  d={line((d) => d.views)}
                  fill="none"
                  stroke="var(--viz-1)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            )}

            {/* The end of each line, or every point when there is just one day. */}
            {(days.length === 1 ? days : days.slice(-1)).map((d, k) => {
              const i = days.length === 1 ? 0 : days.length - 1 + k;
              return (
                <g key={d.day}>
                  <circle
                    cx={x(i)}
                    cy={y(d.visitors)}
                    r={4}
                    fill="var(--viz-2)"
                    stroke="var(--color-surface)"
                    strokeWidth={2}
                  />
                  <circle
                    cx={x(i)}
                    cy={y(d.views)}
                    r={4}
                    fill="var(--viz-1)"
                    stroke="var(--color-surface)"
                    strokeWidth={2}
                  />
                </g>
              );
            })}

            {current && active !== null && (
              <g>
                <line
                  x1={x(active)}
                  x2={x(active)}
                  y1={PAD.top}
                  y2={PAD.top + PLOT_H}
                  stroke="var(--color-text-subtle)"
                  strokeWidth={1}
                />
                <circle
                  cx={x(active)}
                  cy={y(current.visitors)}
                  r={4}
                  fill="var(--viz-2)"
                  stroke="var(--color-surface)"
                  strokeWidth={2}
                />
                <circle
                  cx={x(active)}
                  cy={y(current.views)}
                  r={4}
                  fill="var(--viz-1)"
                  stroke="var(--color-surface)"
                  strokeWidth={2}
                />
              </g>
            )}
          </svg>
          {!hasData && <div className={styles.noData}>No visits in this period yet.</div>}
          {current && active !== null && (
            <div
              className={styles.tooltip}
              style={{ left: `${Math.min(88, Math.max(12, (x(active) / W) * 100))}%` }}
              role="status"
            >
              <span className={styles.tipDate}>{longDay(current.day)}</span>
              <span className={styles.tipRow}>
                <span className={styles.key} style={{ background: 'var(--viz-1)' }} />
                <strong>{current.views}</strong> page views
              </span>
              <span className={styles.tipRow}>
                <span className={styles.key} style={{ background: 'var(--viz-2)' }} />
                <strong>{current.visitors}</strong> visitors
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
