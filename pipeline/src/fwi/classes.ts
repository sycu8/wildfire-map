import type { FwiLevel } from "../types.ts";
import { FWI_CLASS_BOUNDS } from "./levels.ts";

export { FWI_CLASS_BOUNDS } from "./levels.ts";

/**
 * Neutral model-band names. These are not Vietnam's official forest-fire
 * forecast levels (Cấp I–V) and must not be renamed to those levels.
 */
export const FWI_LEVEL_LABELS: Record<FwiLevel, { en: string; vi: string }> = {
  low: { en: "Band 1", vi: "Nhóm 1" },
  moderate: { en: "Band 2", vi: "Nhóm 2" },
  high: { en: "Band 3", vi: "Nhóm 3" },
  very_high: { en: "Band 4", vi: "Nhóm 4" },
  extreme: { en: "Band 5", vi: "Nhóm 5" },
};

export function classifyFwi(fwi: number): FwiLevel {
  if (!Number.isFinite(fwi)) throw new Error("FWI must be a finite number");
  for (const band of FWI_CLASS_BOUNDS) {
    if (fwi <= band.maxInclusive) return band.level;
  }
  return "extreme";
}
