import { FWI_DISCLAIMER } from "../fwi/levels.ts";

/**
 * Static susceptibility from Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, and Phạm
 * Xuân Cảnh, VNU Journal of Science: Earth and Environmental Sciences 33(3)
 * 53–66 (2017), https://doi.org/10.25073/2588-1094/vnuees.4088.
 *
 * Equation (3) in that paper. Each input is a 1–5 score before weighting.
 * The published consistency ratio is 0.065 and the reported R² is 0.711
 * against Sơn La district fire counts for 2011–2015. This file does not
 * reproduce their map.
 *
 * Class edges for the continuous layers are the five-point scale printed in
 * the same research group's Table 2 (Appl. Sci. 2020, 10, 4348), which matches
 * the edges that can be read in the 2017 table. The 2017 weights below are
 * not the 2020 weights. Forest type is Table 2's 1–5 forest score; WorldCover
 * is only a stand-in for that inventory map.
 */

export const AHP_WEIGHTS = {
  forest: 0.27,
  humidity: 0.21,
  elevation: 0.06,
  roads: 0.11,
  slope: 0.04,
  streams: 0.02,
  aspect: 0.16,
  fields: 0.04,
  settlements: 0.09,
} as const;

export const AHP_CITATION = {
  authors: "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh",
  year: 2017,
  title:
    "Remote Sensing and GIS Application to Establish a Forest Fire Risk Map for Planning of Forest Fire Prevention and Mitigation in Son La Province, Vietnam",
  journal: "VNU Journal of Science: Earth and Environmental Sciences",
  volume: "33(3)",
  pages: "53-66",
  doi: "10.25073/2588-1094/vnuees.4088",
  consistency_ratio: 0.065,
  r2: 0.711,
  r2_place: "Sơn La districts",
  r2_years: "2011-2015",
} as const;

export interface AhpScores {
  forest: number;
  humidity: number;
  elevation: number;
  roads: number;
  slope: number;
  streams: number;
  aspect: number;
  fields: number;
  settlements: number;
}

/** ESA WorldCover 2021 class to the paper's 1–5 forest score. Not the provincial forest map. */
export function forestScoreFromWorldcover(code: number): number | null {
  switch (code) {
    case 50:
    case 70:
    case 80:
    case 90:
      return 1;
    case 40:
    case 95:
    case 100:
      return 2;
    case 30:
      return 3;
    case 10:
    case 20:
      return 4;
    case 60:
      return 5;
    default:
      return null;
  }
}

/** Minimum relative humidity, percent. Drier scores higher. */
export function humidityScore(percent: number): number {
  if (percent >= 60) return 1;
  if (percent >= 55) return 2;
  if (percent >= 50) return 3;
  if (percent >= 45) return 4;
  return 5;
}

/** Elevation in metres. Higher scores higher on this Sơn La scale. */
export function elevationScore(metres: number): number {
  if (metres < 1100) return 1;
  if (metres < 1200) return 2;
  if (metres < 1300) return 3;
  if (metres <= 1600) return 4;
  return 5;
}

/** Distance to a road, kilometres. Closer scores higher. */
export function roadScore(km: number): number {
  if (km > 2) return 1;
  if (km > 1.5) return 2;
  if (km > 1) return 3;
  if (km >= 0.5) return 4;
  return 5;
}

/** Slope in degrees. Steeper scores higher. */
export function slopeScore(degrees: number): number {
  if (degrees <= 8) return 1;
  if (degrees <= 15) return 2;
  if (degrees <= 25) return 3;
  if (degrees <= 45) return 4;
  return 5;
}

/**
 * Distance to a stream, metres. The paper's equation names this stream
 * density; the scored table is distance, and farther from water scores higher.
 */
export function streamScore(metres: number): number {
  if (metres < 200) return 1;
  if (metres < 400) return 2;
  if (metres < 600) return 3;
  if (metres <= 800) return 4;
  return 5;
}

/**
 * Aspect in degrees clockwise from north. West scores highest.
 * South is grouped with the south-west bin because the 2017 text says
 * south-facing slopes dry faster. Flat ground (null) scores 1.
 */
export function aspectScore(degrees: number | null): number {
  if (degrees == null || !Number.isFinite(degrees)) return 1;
  const turn = ((degrees % 360) + 360) % 360;
  const sector = Math.round(turn / 45) % 8;
  // N, NE, E, SE, S, SW, W, NW
  const scores = [1, 2, 3, 3, 4, 4, 5, 4];
  return scores[sector];
}

/** Distance to fields or swidden, metres. Closer scores higher. */
export function fieldScore(metres: number): number {
  if (metres > 400) return 1;
  if (metres > 350) return 2;
  if (metres > 300) return 3;
  if (metres >= 200) return 4;
  return 5;
}

/** Distance to a settlement, kilometres. Farther scores higher on this scale. */
export function settlementScore(km: number): number {
  if (km < 1.5) return 1;
  if (km < 2) return 2;
  if (km < 2.5) return 3;
  if (km <= 3) return 4;
  return 5;
}

export function scoreMeasurements(input: {
  worldcover: number;
  humidityPct: number;
  elevationM: number;
  roadM: number;
  slopeDeg: number;
  streamM: number;
  aspectDeg: number | null;
  fieldM: number;
  placeM: number;
}): AhpScores | null {
  const forest = forestScoreFromWorldcover(input.worldcover);
  if (forest == null) return null;
  return {
    forest,
    humidity: humidityScore(input.humidityPct),
    elevation: elevationScore(input.elevationM),
    roads: roadScore(input.roadM / 1000),
    slope: slopeScore(input.slopeDeg),
    streams: streamScore(input.streamM),
    aspect: aspectScore(input.aspectDeg),
    fields: fieldScore(input.fieldM),
    settlements: settlementScore(input.placeM / 1000),
  };
}

export function ahpIndex(scores: AhpScores): number {
  const value =
    AHP_WEIGHTS.forest * scores.forest +
    AHP_WEIGHTS.humidity * scores.humidity +
    AHP_WEIGHTS.elevation * scores.elevation +
    AHP_WEIGHTS.roads * scores.roads +
    AHP_WEIGHTS.slope * scores.slope +
    AHP_WEIGHTS.streams * scores.streams +
    AHP_WEIGHTS.aspect * scores.aspect +
    AHP_WEIGHTS.fields * scores.fields +
    AHP_WEIGHTS.settlements * scores.settlements;
  return Math.round(value * 1000) / 1000;
}

export const AHP_LAYER_TITLE = {
  vi: "Chỉ số AHP thử nghiệm",
  en: "Experimental AHP index",
} as const;

export const AHP_DISCLAIMER = FWI_DISCLAIMER;

export const AHP_BAND_COLORS = ["#e4efe6", "#b7d4b0", "#7eaa78", "#c47b3a", "#8a3b12"] as const;

/**
 * Limits that belong in the i-bubble. The 2025 comparison with the logistic
 * model is appended in ahpNote once the holdout numbers exist.
 */
export const AHP_NOTE_BODY = {
  vi: "Đây là chỉ số AHP thử nghiệm, không phải dự báo cháy rừng chính thức và không phải Cấp I đến Cấp V. Nó cũng không phải chỉ số mô hình FWI, và không phải bản đồ trong bài báo. Công thức lấy từ Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn và Phạm Xuân Cảnh, VNU Journal of Science: Earth and Environmental Sciences 33(3), trang 53–66 (2017), https://doi.org/10.25073/2588-1094/vnuees.4088. Bài báo báo tỷ số nhất quán 0.065 và R² = 0.711 so với số vụ cháy theo huyện ở Sơn La, các năm 2011–2015, không phải cả nước. Loại rừng dùng lớp phủ ESA WorldCover thay cho bản đồ rừng của bài. Độ ẩm là tháng khô nhất của NASA POWER, không phải số liệu trạm 33 năm. Đường, suối và điểm dân cư lấy từ OpenStreetMap. Độ cao, độ dốc và hướng dốc lấy từ Copernicus DEM. Năm nhóm màu là thang số của bản đồ này, không phải tên mức nguy hiểm trong bài.",
  en: "This is an experimental AHP index, not the official forest-fire forecast and not levels I to V. It is also not the FWI model index, and it is not the map in the paper. The formula is from Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, and Phạm Xuân Cảnh, VNU Journal of Science: Earth and Environmental Sciences 33(3), pages 53–66 (2017), https://doi.org/10.25073/2588-1094/vnuees.4088. The paper reports a consistency ratio of 0.065 and R² = 0.711 against district fire counts in Sơn La for 2011–2015, not for the whole country. Forest type uses ESA WorldCover instead of the paper's forest map. Humidity is NASA POWER's driest month, not a 33-year station minimum. Roads, streams, and settlements come from OpenStreetMap. Elevation, slope, and aspect come from the Copernicus DEM. The five colour bands are this map's numeric scale, not the danger names in the paper.",
} as const;

export function ahpNote(comparison: { vi: string; en: string }): { vi: string; en: string } {
  const vi = comparison.vi ? `${AHP_NOTE_BODY.vi} ${comparison.vi}` : AHP_NOTE_BODY.vi;
  const en = comparison.en ? `${AHP_NOTE_BODY.en} ${comparison.en}` : AHP_NOTE_BODY.en;
  return { vi, en };
}

/** 2025 holdout of the logistic model next to the static AHP index on the same days. */
export function ahpComparison(metrics: {
  auc: number;
  precision: number;
  recall: number;
  ahp_auc?: number;
  ahp_precision?: number;
  ahp_recall?: number;
}): { vi: string; en: string } {
  if (metrics.ahp_auc == null || metrics.ahp_precision == null || metrics.ahp_recall == null) {
    return { vi: "", en: "" };
  }
  const below = metrics.ahp_auc < 0.5;
  return {
    vi: `Trên cùng 10 ô, năm 2025, chỉ số AHP đứng một mình có AUC ${metrics.ahp_auc}, độ chính xác ${metrics.ahp_precision}, độ nhạy ${metrics.ahp_recall}.${below ? " AUC dưới 0.5 nghĩa là trên mẫu này chỉ số AHP xếp ngày có điểm nhiệt kém hơn chọn ngẫu nhiên." : ""} Mô hình logistic trên cùng các ngày đó có AUC ${metrics.auc}, độ chính xác ${metrics.precision}, độ nhạy ${metrics.recall}.`,
    en: `On the same 10 places in 2025, the AHP index alone has AUC ${metrics.ahp_auc}, precision ${metrics.ahp_precision}, and recall ${metrics.ahp_recall}.${below ? " An AUC under 0.5 means that, on this sample, the AHP index ranks days with satellite heat worse than chance." : ""} The logistic model on those same days has AUC ${metrics.auc}, precision ${metrics.precision}, and recall ${metrics.recall}.`,
  };
}

/** Five display bands on the weighted score. Not the paper's named danger levels and not Cấp I–V. */
export function ahpBand(index: number, cuts: readonly [number, number, number, number]): 1 | 2 | 3 | 4 | 5 {
  if (index <= cuts[0]) return 1;
  if (index <= cuts[1]) return 2;
  if (index <= cuts[2]) return 3;
  if (index <= cuts[3]) return 4;
  return 5;
}
