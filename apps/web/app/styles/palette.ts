/**
 * Narua's signature palette: the 12 vertical stripes behind the home-page hero.
 * Each stripe is [top color, bottom color]. Used by the Hero and the feature cards,
 * so changing a color here changes it everywhere.
 */
export const STRIPES: readonly (readonly [string, string])[] = [
  ['#807E7C', '#938F85'],
  ['#746E6C', '#857D75'],
  ['#6A6462', '#7A706A'],
  ['#666262', '#746A68'],
  ['#606060', '#6E6462'],
  ['#5C5858', '#6A6260'],
  ['#585252', '#72605A'],
  ['#5C5050', '#8C6C66'],
  ['#6A5856', '#A47E78'],
  ['#7E6462', '#BC9288'],
  ['#9A7872', '#D0AC9E'],
  ['#BA9688', '#E8C8B0'],
];

export interface GlassTheme {
  /** Gradient start (top-left) and end (bottom-right). */
  from: string;
  to: string;
  /** Text color that stays readable (WCAG AA, 4.5:1) on both ends of the gradient. */
  text: string;
}

const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#1c1917';

/**
 * Named gradients taken from different parts of the stripe palette, each paired with the
 * text color that has enough contrast on it. palette.test.ts fails if one becomes hard to read.
 */
export const GLASS = {
  /** Cool slate: stripes 4 → 6 (the deep middle of the hero). Feature card "Fast". */
  slate: { from: STRIPES[3]![0], to: STRIPES[6]![0], text: LIGHT_TEXT },
  /** Rosewood: stripe 8, top → bottom. Feature card "Reliable" and the pricing section. */
  rosewood: { from: STRIPES[7]![0], to: STRIPES[7]![1], text: LIGHT_TEXT },
  /** Warm peach: stripes 11 → 12 (the bright edge of the hero). Feature card "Simple". */
  peach: { from: STRIPES[10]![1], to: STRIPES[11]![1], text: DARK_TEXT },
} as const satisfies Record<string, GlassTheme>;

/** Feature cards cycle through these in order. */
export const GLASS_THEMES: readonly GlassTheme[] = [GLASS.slate, GLASS.rosewood, GLASS.peach];

export function glassTheme(index: number): GlassTheme {
  return GLASS_THEMES[index % GLASS_THEMES.length]!;
}

/** CSS variables for a theme, to spread into a `style` prop. */
export function glassVars(theme: GlassTheme): Record<string, string> {
  return { '--glass-from': theme.from, '--glass-to': theme.to, '--glass-text': theme.text };
}
