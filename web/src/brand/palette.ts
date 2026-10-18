/**
 * FireTrace colour tokens. The same hex values are written in tokens.css.
 * Heat steps are a yellow–orange–brown sequence: each step is darker than the
 * last, so the order still reads when hue collapses.
 */

export const palette = {
  bg: "#f3f0e8",
  bgElevated: "#f6f3ec",
  card: "#fffcf7",
  surface: "#ffffff",
  tint: "#fff6eb",
  tintStrong: "#fff1e8",
  tintSoft: "#fff8f3",
  track: "#efe6d8",
  line: "#e3dcd0",
  lineWarm: "#e7cbb8",
  ink: "#1c1917",
  label: "#3c332b",
  muted: "#4f463c",
  onInk: "#ffffff",
  accent: "#9a3412",
  accentStrong: "#7c2d12",
  land: "#c9d5c8",
  heat: ["#fff7bc", "#fee391", "#fec44f", "#fe9929", "#d95f0e", "#993404"],
} as const;

export const darkPalette = {
  bg: "#1c1917",
  bgElevated: "#231f1c",
  card: "#292524",
  surface: "#312c28",
  tint: "#3a2c24",
  tintStrong: "#4a3428",
  tintSoft: "#332822",
  track: "#3f3832",
  line: "#8d7f74",
  lineWarm: "#a67a58",
  ink: "#f6f3ec",
  label: "#efe6da",
  muted: "#d2c6b8",
  onInk: "#1c1917",
  accent: "#fe9929",
  accentStrong: "#fdba74",
  land: "#3d4a40",
  heat: palette.heat,
} as const;

export type BrandPalette = typeof palette;

export function hexRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const heatRange: [number, number, number][] = palette.heat.map((hex) => hexRgb(hex));

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance for an #rrggbb colour. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const hi = Math.max(relativeLuminance(a), relativeLuminance(b));
  const lo = Math.min(relativeLuminance(a), relativeLuminance(b));
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Scatter colour for FRP in megawatts. Thresholds match the previous map;
 * the ramps are the colour-blind-safe heat steps, light to severe.
 */
export function frpFill(frp: number | null): [number, number, number, number] {
  const value = frp ?? 0;
  if (value >= 50) return [...heatRange[5], 235];
  if (value >= 20) return [...heatRange[4], 225];
  if (value >= 8) return [...heatRange[3], 215];
  return [...heatRange[2], 205];
}
