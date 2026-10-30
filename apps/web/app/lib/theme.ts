const STORAGE_KEY = 'theme';

/**
 * Runs inline in <head> before the page paints, so dark mode never flashes.
 * Light is the default for everyone; dark only applies if the visitor chose it with the toggle.
 * Kept as a string because it must execute before React loads.
 */
export const themeInitScript = `(() => {
  try {
    if (localStorage.getItem('${STORAGE_KEY}') === 'dark') document.documentElement.classList.add('dark');
  } catch {}
})();`;

export function isDark(): boolean {
  return document.documentElement.classList.contains('dark');
}

export function toggleTheme(): boolean {
  const dark = document.documentElement.classList.toggle('dark');
  try {
    localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light');
  } catch {
    // Storage can be blocked (private mode); the toggle still works for this visit.
  }
  return dark;
}

/** Notifies React whenever the "dark" class on <html> changes. */
export function subscribeToTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}
