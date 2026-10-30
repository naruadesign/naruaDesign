import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Tabs.module.css';

interface TabsProps {
  /** Describes the group for screen readers, e.g. "Task details". */
  label: string;
  /** `badge` shows a small red count on the tab (e.g. new messages). */
  tabs: { id: string; label: string; badge?: number; content: ReactNode }[];
  active: string;
  onChange: (id: string) => void;
}

/** Accessible tabs: a tab list (arrow keys, Home, End) and the panel of the active tab. */
export function Tabs({ label, tabs, active, onChange }: TabsProps) {
  const base = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const target =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (target === null) return;
    event.preventDefault();
    onChange(tabs[target]!.id);
    buttons.current[target]?.focus();
  }

  const current = tabs.find((tab) => tab.id === active) ?? tabs[0]!;
  return (
    <div>
      <div role="tablist" aria-label={label} className={styles.list}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(el) => {
              buttons.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${tab.id}`}
            aria-selected={tab.id === current.id}
            aria-controls={`${base}-panel-${tab.id}`}
            tabIndex={tab.id === current.id ? 0 : -1}
            className={`${styles.tab} ${tab.id === current.id ? styles.active : ''}`}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {tab.label}
            {tab.badge ? (
              <span className={styles.badge} aria-label={`${tab.badge} new`}>
                {tab.badge > 99 ? '99+' : tab.badge}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${base}-panel-${current.id}`}
        aria-labelledby={`${base}-tab-${current.id}`}
        className={styles.panel}
      >
        {current.content}
      </div>
    </div>
  );
}
