import assert from "node:assert/strict";
import test from "node:test";
import { copy } from "./i18n.ts";
import { parseRisk, RISK_BANDS } from "./risk.ts";

test("experimental chance is not the official forecast", () => {
  assert.equal(copy.vi.riskTitle, "Xác suất mô hình thử nghiệm");
  assert.equal(copy.en.riskTitle, "Experimental model chance");
  assert.match(copy.vi.riskDisclaimer, /không phải cảnh báo chính thức/);
  assert.match(copy.en.riskDisclaimer, /not an official warning/i);
  assert.match(copy.vi.infoRisk, /không phải dự báo cháy rừng chính thức/);
  assert.match(copy.vi.infoRisk, /Cấp I/);
  assert.match(copy.vi.infoRisk, /không phải chỉ số mô hình FWI/);
  assert.match(copy.en.infoRisk, /not the official forest-fire forecast/);
  assert.match(copy.en.infoRisk, /AUC 0\.825/);
  assert.match(copy.en.infoRisk, /precision 0\.281/);
  assert.match(copy.en.infoRisk, /recall 0\.372/);
  assert.doesNotMatch(copy.en.infoRisk, /AUC 0\.461/);
  assert.doesNotMatch(copy.vi.riskTitle, /Cấp/);
});

test("parse keeps a scored cell and drops a bad band", () => {
  const payload = parseRisk({
    status: "ok",
    cell_cols: ["lon", "lat", "chance", "band"],
    levels: [{ band: 1, label_vi: "Tới 0.14", label_en: "Up to 0.14" }],
    days: [
      {
        day: "2026-10-18",
        available: true,
        cells: [
          [108, 16, 0.42, 3],
          [108, 16, 0.1, 9],
        ],
      },
    ],
  });
  assert.ok(payload);
  assert.equal(payload.days[0].cells.length, 1);
  assert.equal(payload.days[0].cells[0].band, 3);
  assert.equal(payload.levels[0].label_en, "Up to 0.14");
  assert.equal(RISK_BANDS.length, 5);
  assert.equal(parseRisk(null), null);
});
