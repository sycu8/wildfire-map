import type { FwiLevel } from "../types.ts";

/**
 * Five display levels for the Vietnam map.
 *
 * The first four cuts follow the ASEAN Fire Danger Rating System breaks
 * published by Met Malaysia for FWI: Low 0–1, Moderate 2–6, High 7–13,
 * and Extreme above 13 (https://www.met.gov.my/en/iklim/fdrs-asean/).
 * ASEAN publishes four classes. The spec asks for five, so the open-ended
 * Extreme class is split, provisionally, into Very high (above 13 through 30)
 * and Extreme (above 30). The 30 cut is NOT an ASEAN threshold and is NOT
 * calibrated on Vietnamese FWI. Replace this table with percentiles of the
 * 2021–2025 Vietnam distribution once that grid exists (plan P1.1).
 *
 * Upper bounds below are inclusive.
 */
export const FWI_CLASS_BOUNDS: readonly { level: FwiLevel; maxInclusive: number }[] = [
  { level: "low", maxInclusive: 1 },
  { level: "moderate", maxInclusive: 6 },
  { level: "high", maxInclusive: 13 },
  { level: "very_high", maxInclusive: 30 },
];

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
