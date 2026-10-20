import type { FwiLevel } from "../types.ts";

/**
 * How the five map levels are chosen.
 *
 * The first three upper bounds are the ASEAN Fire Danger Rating System
 * breaks published by Met Malaysia: Low through 1, Moderate through 6,
 * High through 13. ASEAN stops at four classes. The spec asks for five,
 * so the open class above 13 is split into Very high and Extreme.
 *
 * `calibrateExtremeCut` is the fire-occurrence rule for that split. It
 * uses cell-days after the Canadian startup window, keeps only days with
 * FWI above 13, and picks the integer cut with the best Youden J
 * (true-positive rate minus false-positive rate) for "this cell had a
 * FIRMS detection that local day". A cut is accepted only when both sides
 * of the tail have enough days and J clears a small floor. Otherwise the
 * published provisional cut stays.
 *
 * The numbers in `levels.ts` record the latest run of that rule. A weather
 * distribution from NASA POWER is not a substitute for the FIRMS join.
 */

export const ASEAN_FWI_MAX = {
  low: 1,
  moderate: 6,
  high: 13,
} as const;

/** Provisional split used when the FIRMS tail is too thin to move it. */
export const PROVISIONAL_EXTREME_CUT = 30;

const MIN_TAIL_FIRES = 30;
const MIN_TAIL_QUIET = 100;
const MIN_YOUDEN = 0.05;
const CUT_MIN = 14;
const CUT_MAX = 60;

export interface FireDay {
  fwi: number;
  /** True when the cell had at least one FIRMS detection that local day. */
  fire: boolean;
}

export interface ExtremeCutResult {
  cut: number;
  status: "calibrated" | "provisional";
  youden: number | null;
  tail_days: number;
  tail_fires: number;
  tail_quiet: number;
  reason: string;
}

export function calibrateExtremeCut(rows: readonly FireDay[]): ExtremeCutResult {
  const tail = rows.filter((row) => Number.isFinite(row.fwi) && row.fwi > ASEAN_FWI_MAX.high);
  const tailFires = tail.filter((row) => row.fire).length;
  const tailQuiet = tail.length - tailFires;
  const base = {
    cut: PROVISIONAL_EXTREME_CUT,
    tail_days: tail.length,
    tail_fires: tailFires,
    tail_quiet: tailQuiet,
  };
  if (tailFires < MIN_TAIL_FIRES || tailQuiet < MIN_TAIL_QUIET) {
    return {
      ...base,
      status: "provisional",
      youden: null,
      reason: `Need at least ${MIN_TAIL_FIRES} fire days and ${MIN_TAIL_QUIET} quiet days with FWI above ${ASEAN_FWI_MAX.high}. This sample has ${tailFires} and ${tailQuiet}.`,
    };
  }
  let bestCut = PROVISIONAL_EXTREME_CUT;
  let bestJ = Number.NEGATIVE_INFINITY;
  for (let cut = CUT_MIN; cut <= CUT_MAX; cut += 1) {
    const above = tail.filter((row) => row.fwi > cut);
    const below = tail.length - above.length;
    if (above.length < tail.length * 0.1 || below < tail.length * 0.1) continue;
    let tp = 0;
    let fp = 0;
    for (const row of above) {
      if (row.fire) tp += 1;
      else fp += 1;
    }
    const tpr = tp / tailFires;
    const fpr = fp / tailQuiet;
    const youden = tpr - fpr;
    if (youden >= bestJ) {
      bestJ = youden;
      bestCut = cut;
    }
  }
  if (!Number.isFinite(bestJ) || bestJ < MIN_YOUDEN) {
    return {
      ...base,
      status: "provisional",
      youden: Number.isFinite(bestJ) ? round3(bestJ) : null,
      reason: `Best Youden J on the ASEAN extreme tail is ${Number.isFinite(bestJ) ? round3(bestJ) : "undefined"}, below ${MIN_YOUDEN}. The provisional cut stays.`,
    };
  }
  return {
    cut: bestCut,
    status: "calibrated",
    youden: round3(bestJ),
    tail_days: tail.length,
    tail_fires: tailFires,
    tail_quiet: tailQuiet,
    reason: `Youden J ${round3(bestJ)} on FIRMS cell-days with FWI above ${ASEAN_FWI_MAX.high}.`,
  };
}

export interface FwiDistribution {
  n: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  p99: number;
  share_above_13: number;
  share_above_30: number;
}

export function fwiDistribution(values: readonly number[]): FwiDistribution | null {
  const sorted = values.filter((value) => Number.isFinite(value)).slice().sort((a, b) => a - b);
  if (sorted.length < 30) return null;
  const share = (cut: number) => sorted.filter((value) => value > cut).length / sorted.length;
  return {
    n: sorted.length,
    p50: round3(percentile(sorted, 0.5)),
    p75: round3(percentile(sorted, 0.75)),
    p90: round3(percentile(sorted, 0.9)),
    p95: round3(percentile(sorted, 0.95)),
    p99: round3(percentile(sorted, 0.99)),
    share_above_13: round3(share(ASEAN_FWI_MAX.high)),
    share_above_30: round3(share(PROVISIONAL_EXTREME_CUT)),
  };
}

export function levelForCut(fwi: number, extremeCut: number): FwiLevel {
  if (fwi <= ASEAN_FWI_MAX.low) return "low";
  if (fwi <= ASEAN_FWI_MAX.moderate) return "moderate";
  if (fwi <= ASEAN_FWI_MAX.high) return "high";
  if (fwi <= extremeCut) return "very_high";
  return "extreme";
}

function percentile(sorted: readonly number[], q: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[index];
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
