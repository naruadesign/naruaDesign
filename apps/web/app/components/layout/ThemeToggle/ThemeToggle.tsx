import { useSyncExternalStore } from 'react';
import { Icon } from '~/components/ui/Icon/Icon';
import { isDark, subscribeToTheme, toggleTheme } from '~/lib/theme';
import styles from './ThemeToggle.module.css';

export function ThemeToggle() {
  // Pre-rendered HTML cannot know the visitor's theme, so the server snapshot is "light".
  const dark = useSyncExternalStore(subscribeToTheme, isDark, () => false);

  return (
    <button
      type="button"
      className={styles.toggle}
      aria-label="Toggle dark mode"
      onClick={toggleTheme}
    >
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}
