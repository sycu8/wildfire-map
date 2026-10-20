import { describe, expect, it } from "vitest";
import { calibrateExtremeCut, fwiDistribution, levelForCut } from "../src/fwi/calibrate.ts";
import { classifyFwi } from "../src/fwi/classes.ts";
import { EXTREME_CUT } from "../src/fwi/levels.ts";

describe("extreme-cut calibration", () => {
  it("keeps the provisional cut when the FIRMS tail is too small", () => {
    const result = calibrateExtremeCut([
      { fwi: 20, fire: true },
      { fwi: 40, fire: false },
    ]);
    expect(result.status).toBe("provisional");
    expect(result.cut).toBe(30);
    expect(result.youden).toBeNull();
  });

  it("moves the cut when fire days sit higher than quiet days", () => {
    const rows = [];
    for (let i = 0; i < 80; i += 1) rows.push({ fwi: 16 + (i % 5), fire: false });
    for (let i = 0; i < 40; i += 1) rows.push({ fwi: 36 + (i % 8), fire: true });
    for (let i = 0; i < 40; i += 1) rows.push({ fwi: 22, fire: false });
    const result = calibrateExtremeCut(rows);
    expect(result.status).toBe("calibrated");
    expect(result.cut).toBe(35);
    expect(result.youden).toBeGreaterThan(0.5);
    expect(levelForCut(result.cut, result.cut)).toBe("very_high");
    expect(levelForCut(result.cut + 0.1, result.cut)).toBe("extreme");
  });

  it("summarises a weather distribution without treating it as a fire fit", () => {
    const values = Array.from({ length: 100 }, (_, index) => index);
    const summary = fwiDistribution(values);
    expect(summary?.n).toBe(100);
    expect(summary?.p50).toBe(49);
    expect(summary && summary.share_above_30).toBeGreaterThan(0.5);
    expect(summary && "cut" in summary).toBe(false);
    expect(classifyFwi(EXTREME_CUT)).toBe("very_high");
    expect(classifyFwi(EXTREME_CUT + 0.01)).toBe("extreme");
  });
});
