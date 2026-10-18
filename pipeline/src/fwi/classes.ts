import type { FwiLevel } from "../types.ts";
import { FWI_CLASS_BOUNDS } from "./levels.ts";

export { FWI_CLASS_BOUNDS } from "./levels.ts";

export const FWI_LEVEL_LABELS: Record<FwiLevel, { en: string; vi: string }> = {
  low: { en: "Low", vi: "Thấp" },
  moderate: { en: "Moderate", vi: "Trung bình" },
  high: { en: "High", vi: "Cao" },
  very_high: { en: "Very high", vi: "Rất cao" },
  extreme: { en: "Extreme", vi: "Cực cao" },
};

export function classifyFwi(fwi: number): FwiLevel {
  if (!Number.isFinite(fwi)) throw new Error("FWI must be a finite number");
  for (const band of FWI_CLASS_BOUNDS) {
    if (fwi <= band.maxInclusive) return band.level;
  }
  return "extreme";
}
