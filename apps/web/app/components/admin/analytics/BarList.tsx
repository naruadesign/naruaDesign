import { useState, type ReactNode } from 'react';
import { formatCount } from './format';
import styles from './analytics.module.css';

export interface BarRow {
  key: string;
  label: ReactNode;
  /** The plain-text name, for the hover text. */
  name: string;
  value: number;
  /** Shown next to the value, e.g. "42 visitors". */
  hint?: string;
}

interface BarListProps {
  rows: BarRow[];
  /** What the value counts, e.g. "views" (used in the hover text). */
  unit: string;
  /** How many to show before "Show all". */
  limit?: number;
  empty?: string;
}

/** Ranked horizontal bars. Every value is printed, so nothing depends on hovering. */
export function BarList({ rows, unit, limit = 8, empty = 'Nothing yet.' }: BarListProps) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return <p className={styles.empty}>{empty}</p>;
  const shown = all ? rows : rows.slice(0, limit);
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <>
      <ul className={styles.bars}>
        {shown.map((row) => (
          <li key={row.key} className={styles.barRow} title={`${row.name}: ${row.value} ${unit}`}>
            <span className={styles.barLabel}>{row.label}</span>
            <span className={styles.barValue}>
              {formatCount(row.value)}
              {row.hint && <span className={styles.barHint}> · {row.hint}</span>}
            </span>
            <span className={styles.track} aria-hidden="true">
              <span className={styles.fill} style={{ width: `${(row.value / max) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
      {rows.length > limit && (
        <button type="button" className={styles.more} onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </>
  );
}
