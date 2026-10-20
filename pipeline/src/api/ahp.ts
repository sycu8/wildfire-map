import {
  AHP_BAND_COLORS,
  AHP_CITATION,
  AHP_DISCLAIMER,
  AHP_LAYER_TITLE,
  AHP_WEIGHTS,
  ahpComparison,
  ahpNote,
} from "../risk/ahp.ts";
import { AHP_BAND_CUTS, AHP_ROWS } from "../risk/ahp-grid.ts";
import { RISK_MODEL } from "../risk/model.ts";

const CELL_COLS = ["lon", "lat", "score", "band"] as const;

type AhpBand = 1 | 2 | 3 | 4 | 5;

export function ahpLevels(): {
  band: AhpBand;
  max_inclusive: number | null;
  label_vi: string;
  label_en: string;
  color: string;
}[] {
  const cuts = AHP_BAND_CUTS;
  return ([1, 2, 3, 4, 5] as const).map((band) => {
    const last = band === 5;
    const edge = last ? cuts[3] : cuts[band - 1];
    return {
      band,
      max_inclusive: last ? null : edge,
      label_vi: last ? `Trên ${edge}` : `Tới ${edge}`,
      label_en: last ? `Above ${edge}` : `Up to ${edge}`,
      color: AHP_BAND_COLORS[band - 1],
    };
  });
}

export function buildAhpBody(): { status: number; body: unknown } {
  const metrics = RISK_MODEL.metrics as typeof RISK_MODEL.metrics & {
    ahp_auc?: number;
    ahp_precision?: number;
    ahp_recall?: number;
  };
  const cells = AHP_ROWS.map((row) => [row[0], row[1], row[2], row[3]]);
  return {
    status: 200,
    body: {
      schema: "vn-wildfire-ahp-v1",
      title: AHP_LAYER_TITLE,
      experimental: true,
      status: cells.length > 0 ? "ok" : "unavailable",
      reason: cells.length > 0 ? null : "ahp_grid_missing",
      disclaimer: AHP_DISCLAIMER,
      note: ahpNote(ahpComparison(metrics)),
      citation: AHP_CITATION,
      weights: AHP_WEIGHTS,
      levels: ahpLevels(),
      cell_cols: CELL_COLS,
      cells,
    },
  };
}
