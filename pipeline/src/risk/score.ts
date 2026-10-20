import { FWI_DISCLAIMER } from "../fwi/levels.ts";
import { ahpAt } from "./ahp-lookup.ts";
import { riskVector, type RiskWeather } from "./features.ts";
import { applyStandard, predict } from "./logit.ts";
import { RISK_MODEL } from "./model.ts";

export const RISK_LAYER_TITLE = {
  vi: "Xác suất mô hình thử nghiệm",
  en: "Experimental model chance",
} as const;

export const RISK_DISCLAIMER = FWI_DISCLAIMER;

const RISK_METRICS = RISK_MODEL.metrics;

export const RISK_NOTE = {
  vi: `Đây là xác suất của một mô hình thử nghiệm, không phải dự báo cháy rừng chính thức và không phải Cấp I đến Cấp V. Nó cũng không phải chỉ số mô hình FWI. Mô hình được học trên 10 ô, các năm 2023 và 2024, rồi kiểm tra trên năm 2025: AUC ${RISK_METRICS.auc}, độ chính xác ${RISK_METRICS.precision}, độ nhạy ${RISK_METRICS.recall}. Trong số các lần mô hình báo có cháy, ${Math.round(RISK_METRICS.precision * 100)}% trùng ngày có điểm nhiệt. Nó bắt được ${Math.round(RISK_METRICS.recall * 100)}% số ngày có điểm nhiệt. Thời tiết là NASA POWER lúc giữa trưa. Điểm đất được đưa vào như đặc trưng. Cách tính và kết quả nằm ở trang Giới thiệu. Một nhóm cao không có nghĩa là đang có cháy.`,
  en: `This is an experimental model's chance, not the official forest-fire forecast and not levels I to V. It is also not the FWI model index. The model was fit on 10 places in 2023 and 2024, then checked on 2025: AUC ${RISK_METRICS.auc}, precision ${RISK_METRICS.precision}, recall ${RISK_METRICS.recall}. Of the alarms, ${Math.round(RISK_METRICS.precision * 100)}% landed on a day with satellite heat. It catches ${Math.round(RISK_METRICS.recall * 100)}% of the days that had heat. The weather is NASA POWER at midday. Land scores are included as features. The method and the result are on the About page. A high band does not mean a fire is burning.`,
} as const;

export const RISK_BAND_COLORS = ["#e7e4f2", "#c4b7e0", "#9b7ec4", "#6d4c9a", "#3b1d5e"] as const;

export type RiskBand = 1 | 2 | 3 | 4 | 5;

export function riskBands(): {
  band: RiskBand;
  max_inclusive: number | null;
  label_vi: string;
  label_en: string;
  color: string;
}[] {
  const cuts = RISK_MODEL.band_cuts;
  return ([1, 2, 3, 4, 5] as const).map((band) => {
    const last = band === 5;
    const edge = last ? cuts[3] : cuts[band - 1];
    return {
      band,
      max_inclusive: last ? null : edge,
      label_vi: last ? `Trên ${edge}` : `Tới ${edge}`,
      label_en: last ? `Above ${edge}` : `Up to ${edge}`,
      color: RISK_BAND_COLORS[band - 1],
    };
  });
}

export function bandForChance(chance: number): RiskBand {
  const cuts = RISK_MODEL.band_cuts;
  if (chance <= cuts[0]) return 1;
  if (chance <= cuts[1]) return 2;
  if (chance <= cuts[2]) return 3;
  if (chance <= cuts[3]) return 4;
  return 5;
}

export function scoreWeather(input: RiskWeather): { chance: number; band: RiskBand } | null {
  const land = ahpAt(input.lon, input.lat);
  if (!land) return null;
  const scaled = applyStandard(riskVector(input, land.scores), RISK_MODEL.mean, RISK_MODEL.std);
  const chance = Math.round(predict({ intercept: RISK_MODEL.intercept, weights: RISK_MODEL.weights }, scaled) * 1000) / 1000;
  if (!Number.isFinite(chance)) return null;
  return { chance, band: bandForChance(chance) };
}
