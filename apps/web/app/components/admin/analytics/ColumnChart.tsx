import { formatCount } from './format';
import styles from './analytics.module.css';

interface ColumnChartProps {
  values: number[];
  /** One name per column, e.g. "Mon" or "9 am". */
  names: string[];
  /** Short labels under the columns (empty strings hide a label). */
  labels: string[];
  unit: string;
  caption: string;
}

/** A small column chart: hover or focus a column for its value. */
export function ColumnChart({ values, names, labels, unit, caption }: ColumnChartProps) {
  const max = Math.max(...values, 1);
  return (
    <figure style={{ margin: 0 }}>
      <ul className={styles.columns} aria-label={caption}>
        {values.map((value, i) => (
          <li
            key={names[i]}
            className={styles.column}
            tabIndex={0}
            aria-label={`${names[i]}: ${value} ${unit}`}
          >
            <span className={styles.columnTip}>
              {names[i]}: <strong>{formatCount(value)}</strong> {unit}
            </span>
            <span className={styles.bar} style={{ height: `${(value / max) * 100}%` }} />
          </li>
        ))}
      </ul>
      <ul className={styles.columnLabels} aria-hidden="true">
        {labels.map((label, i) => (
          <li key={names[i]}>{label}</li>
        ))}
      </ul>
    </figure>
  );
}
