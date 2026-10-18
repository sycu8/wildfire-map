import { FIRE_COLUMN_CAP } from "../config.ts";

/** Tallest fire column. A few tens of kilometres, never thousands. */
export const COLUMN_CAP_M = 30_000;

/** True when a raised view should mesh one column per spot or bin. Shared with MapLibre. */
export function withinColumnCap(count: number): boolean {
  return count > 0 && count <= FIRE_COLUMN_CAP;
}

const COLUMN_FLOOR_M = 4_000;

/**
 * Log height for one intensity value, in meters.
 * A 1 MW spot and a 12 MW spot land at different heights.
 * A heat-bin sum in the thousands stops at the cap instead of becoming a 12,000 km spike.
 */
export function columnHeightMeters(frp: number | null): number {
  const value = frp != null && Number.isFinite(frp) && frp > 0 ? frp : 0.25;
  const t = Math.min(1, Math.log10(value + 1) / Math.log10(501));
  return COLUMN_FLOOR_M + t * (COLUMN_CAP_M - COLUMN_FLOOR_M);
}

/** Intensity for a column: the bin's hottest spot, otherwise the mean, otherwise the point value. */
export function columnIntensity(input: {
  frp: number | null;
  frpMax?: number | null;
  count?: number;
}): number | null {
  if (input.frpMax != null && Number.isFinite(input.frpMax) && input.frpMax > 0) return input.frpMax;
  if (input.count && input.count > 0 && input.frp != null && input.frp > 0) return input.frp / input.count;
  return input.frp;
}

/** Soft glow around a column, capped so a busy bin cannot paint a disc hundreds of kilometres wide. */
export function glowRadiusMeters(frp: number | null): number {
  return Math.min(8_000, 1_600 + columnHeightMeters(frp) * 0.12);
}
