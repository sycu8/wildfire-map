import type { FwiLevel } from "../types.ts";
import { ASEAN_FWI_MAX } from "./calibrate.ts";

/**
 * Five display colours. The same hex values are copied in
 * `web/src/forecast.ts` so the legend matches this API.
 */
export const FWI_LEVEL_COLORS: Record<FwiLevel, string> = {
  low: "#efe6d6",
  moderate: "#f0c14a",
  high: "#e07a2f",
  very_high: "#d6452f",
  extreme: "#6b1d3a",
};

/**
 * Checked 2026-10-18.
 *
 * Lower cuts: ASEAN FDRS, Met Malaysia (Low 0–1, Moderate 2–6, High 7–13,
 * Extreme above 13). https://www.met.gov.my/en/iklim/fdrs-asean/
 *
 * Fifth cut: 27, status `calibrated` on a sample, not on the national grid.
 * `scripts/calibrate-from-firms.ts` joined NASA POWER local noon to public
 * VIIRS S-NPP Vietnam country CSVs (FIRMS type 0, vegetation) for the same
 * 10 cells. After the 90-day startup that is 10,050 cell-days and 861 fire
 * days, 2023-04-02 through 2025-12-31. On days with FWI above 13 (1,980 days,
 * 499 fires) Youden's J is 0.217 at a cut of 27. J is modest. The weather is
 * POWER noon, not the ECMWF noon grid the cron reads, and 10 cells are not
 * the whole country. NOAA-20/21 country files are not on the public path.
 *
 * Weather context, not a fire-rate fit: NASA POWER hourly (public domain)
 * at 05:00 UTC, which is local noon, for 10 Vietnam cells
 * (21.00N 105.00E, 22.00N 103.50E, 19.00N 105.50E, 16.25N 107.50E,
 * 14.00N 108.00E, 12.50N 108.00E, 11.00N 107.00E, 10.50N 105.50E,
 * 9.25N 105.00E, 10.25N 104.00E). After a 90-day startup, 10,050
 * cell-days from 2023-04-02 through 2025-12-31 have median FWI 1.9,
 * 90th percentile 24.8, and 7.4% of days above 30. See
 * `POWER_FWI_DISTRIBUTION`. Daily-mean humidity was not used. This is not
 * the ECMWF noon grid the forecast cron reads, so the percentiles describe
 * POWER noon weather only. They were not used to move the cut.
 */
export const EXTREME_CUT = 27;

export const EXTREME_CUT_STATUS = "calibrated" as const;

/** Layer title. Never replace this with the official Cấp I–V forecast name. */
export const FWI_LAYER_TITLE = {
  vi: "Chỉ số mô hình FWI",
  en: "FWI model index",
} as const;

export const FWI_LEVEL_NOTE = {
  vi: "Đây không phải dự báo cháy rừng chính thức. Nhóm 1 tới 1, nhóm 2 tới 6, nhóm 3 tới 13, nhóm 4 tới 27, nhóm 5 là trên 27. Các nhóm không phải Cấp I đến Cấp V. Mốc 27 được chỉnh trên điểm nhiệt vệ tinh 2023–2025 ở 10 ô. Đó vẫn là ước lượng, chưa phải cả nước.",
  en: "This is not the official forest-fire forecast. Band 1 goes through 1, band 2 through 6, band 3 through 13, band 4 through 27, and band 5 is above 27. These bands are not levels I to V. The 27 line was fit on satellite heat from 2023 to 2025 at 10 places. It is still an estimate, not a national fit.",
} as const;

export const FIRMS_FWI_SAMPLE = {
  sensor: "VIIRS S-NPP",
  detections: "FIRMS type 0 (vegetation)",
  licence: "NASA Earthdata open data",
  cells: 10,
  from: "2023-04-02",
  to: "2025-12-31",
  cell_days: 10050,
  fire_days: 861,
  tail_days: 1980,
  tail_fires: 499,
  tail_quiet: 1481,
  youden: 0.217,
  cut: EXTREME_CUT,
} as const;

export const FWI_DISCLAIMER = {
  vi: "Đây không phải cảnh báo chính thức. Nó không thay cho thông báo của chính quyền.",
  en: "This is not an official warning. It does not replace a notice from the authorities.",
} as const;

/**
 * Output of `scripts/fwi-power-distribution.ts` on the 10 cells above.
 * The forecast API serves this as documentation. It is not a new cut.
 */
export const POWER_FWI_DISTRIBUTION = {
  source: "NASA POWER hourly, public domain",
  cells: 10,
  noon: "05:00 UTC (12:00 Asia/Ho_Chi_Minh)",
  from: "2023-04-02",
  to: "2025-12-31",
  spin_up_days: 90 as const,
  n: 10050,
  p50: 1.872,
  p90: 24.766,
  p95: 37.053,
  p99: 59.558,
  share_above_13: 0.197,
  share_above_30: 0.074,
};

export const FWI_CLASS_BOUNDS: readonly { level: FwiLevel; maxInclusive: number }[] = [
  { level: "low", maxInclusive: ASEAN_FWI_MAX.low },
  { level: "moderate", maxInclusive: ASEAN_FWI_MAX.moderate },
  { level: "high", maxInclusive: ASEAN_FWI_MAX.high },
  { level: "very_high", maxInclusive: EXTREME_CUT },
];

export function calibrationReport(): {
  extreme_cut: number;
  extreme_cut_status: typeof EXTREME_CUT_STATUS;
  lower_cuts: { low: number; moderate: number; high: number };
  method: string;
  firms: typeof FIRMS_FWI_SAMPLE;
  power: typeof POWER_FWI_DISTRIBUTION;
} {
  return {
    extreme_cut: EXTREME_CUT,
    extreme_cut_status: EXTREME_CUT_STATUS,
    lower_cuts: { ...ASEAN_FWI_MAX },
    method:
      "ASEAN FDRS breaks at 1, 6, and 13. The fifth cut maximizes Youden J on FIRMS vegetation cell-days with FWI above 13, after a 90-day startup. This build uses VIIRS S-NPP public country CSVs joined to NASA POWER noon weather at 10 Vietnam cells, 2023-04-02 through 2025-12-31. The chosen cut is 27 (Youden J 0.217). It is not a national ECMWF fit.",
    firms: FIRMS_FWI_SAMPLE,
    power: POWER_FWI_DISTRIBUTION,
  };
}
