import { describe, expect, it } from 'vitest';
import { GLASS_THEMES } from './palette';

/** WCAG 2 relative luminance and contrast ratio. */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('glass card themes', () => {
  it.each(GLASS_THEMES.map((t, i) => [i, t] as const))(
    'theme %i keeps text readable (AA 4.5:1) across the whole gradient',
    (_, theme) => {
      expect(contrast(theme.text, theme.from)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.text, theme.to)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('every card looks different', () => {
    const keys = GLASS_THEMES.map((t) => `${t.from}-${t.to}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
