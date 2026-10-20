import { describe, expect, it } from "vitest";
import { FWI_LEVEL_LABELS, classifyFwi } from "../src/fwi/classes.ts";
import {
  buildupIndex,
  dcDryingFactor,
  dmcDayLength,
  droughtCode,
  duffMoistureCode,
  fineFuelMoistureCode,
  fireWeatherIndex,
  initialSpreadIndex,
  nextFwi,
} from "../src/fwi/fwi.ts";
import { stepCell } from "../src/fwi/series.ts";
import { buildFwiHistory } from "../src/backfill.ts";
import type { NoonWeather } from "../src/types.ts";

/**
 * Published reference vector from the pyFWI transcription of Van Wagner and
 * Pickett 1985:
 *   FFMC(17, 42, 25, 0, 85) = 87.69298009277445
 *   DMC(17, 42, 0, 6, 45.98, 4) = 8.545051136
 *   DC(17, 0, 15, 45.98, 4) = 19.014
 *   ISI(25, FFMC) = 10.853661074
 *   BUI(DMC, DC) = 8.490426536
 *   FWI(ISI, BUI) = 10.096371392
 * Latitude 45.98°N uses the same day-length factors as the Canadian tables.
 */
const PUBLISHED = {
  ffmc: 87.69298009277445,
  dmc: 8.5450511359999997,
  dc: 19.013999999999999,
  isi: 10.853661073655068,
  bui: 8.490426535837184,
  fwi: 10.096371392382368,
};

describe("Canadian FWI", () => {
  it("matches the published reference vector at 45.98°N in April", () => {
    const ffmc = fineFuelMoistureCode(85, 17, 42, 25, 0);
    const dmc = duffMoistureCode(6, 17, 42, 0, 45.98, 4);
    const dc = droughtCode(15, 17, 0, 45.98, 4);
    const isi = initialSpreadIndex(25, ffmc);
    const bui = buildupIndex(dmc, dc);
    const fwi = fireWeatherIndex(isi, bui);
    expect(ffmc).toBeCloseTo(PUBLISHED.ffmc, 6);
    expect(dmc).toBeCloseTo(PUBLISHED.dmc, 6);
    expect(dc).toBeCloseTo(PUBLISHED.dc, 6);
    expect(isi).toBeCloseTo(PUBLISHED.isi, 6);
    expect(bui).toBeCloseTo(PUBLISHED.bui, 6);
    expect(fwi).toBeCloseTo(PUBLISHED.fwi, 6);
    const combined = nextFwi(
      { ffmc: 85, dmc: 6, dc: 15 },
      { tempC: 17, rhPct: 42, windKmh: 25, precipMm: 0, month: 4, lat: 45.98 },
    );
    expect(combined.fwi).toBeCloseTo(PUBLISHED.fwi, 6);
  });

  it("follows the day-2 rain example from the same equations", () => {
    const day2 = nextFwi(
      { ffmc: PUBLISHED.ffmc, dmc: PUBLISHED.dmc, dc: PUBLISHED.dc },
      { tempC: 20, rhPct: 21, windKmh: 25, precipMm: 2.4, month: 4, lat: 45.98 },
    );
    expect(day2.ffmc).toBeCloseTo(86.24764219593841, 6);
    expect(day2.dmc).toBeCloseTo(10.411088097194945, 6);
    expect(day2.dc).toBeCloseTo(23.568, 3);
    expect(day2.fwi).toBeCloseTo(9.28387928454658, 6);
  });

  it("uses the tropical day-length adjustment inside Vietnam", () => {
    expect(dmcDayLength(45.98, 4)).toBe(12.8);
    expect(dcDryingFactor(45.98, 4)).toBe(0.9);
    expect(dmcDayLength(16, 4)).toBe(9.5);
    expect(dcDryingFactor(16, 4)).toBe(1.4);
    expect(dmcDayLength(8.5, 4)).toBe(9);
    const dmc = duffMoistureCode(6, 17, 42, 0, 16, 4);
    const dc = droughtCode(15, 17, 0, 16, 4);
    expect(dmc).toBeCloseTo(7.88890514, 6);
    expect(dc).toBeCloseTo(19.264, 6);
    expect(dmc).toBeLessThan(PUBLISHED.dmc);
  });

  it("uses the BUI > 80 branch of FWI", () => {
    expect(fireWeatherIndex(10, 90)).toBeCloseTo(29.936026956201, 6);
  });

  it("rejects a negative precipitation", () => {
    expect(() => fineFuelMoistureCode(85, 17, 42, 25, -1)).toThrow(/precipitation/);
  });
});

describe("FWI classes", () => {
  it("has five levels and follows the documented boundaries", () => {
    expect(Object.keys(FWI_LEVEL_LABELS)).toEqual(["low", "moderate", "high", "very_high", "extreme"]);
    expect(classifyFwi(0)).toBe("low");
    expect(classifyFwi(1)).toBe("low");
    expect(classifyFwi(1.01)).toBe("moderate");
    expect(classifyFwi(6)).toBe("moderate");
    expect(classifyFwi(6.01)).toBe("high");
    expect(classifyFwi(13)).toBe("high");
    expect(classifyFwi(13.01)).toBe("very_high");
    expect(classifyFwi(27)).toBe("very_high");
    expect(classifyFwi(27.01)).toBe("extreme");
    expect(FWI_LEVEL_LABELS.low).toEqual({ en: "Band 1", vi: "Nhóm 1" });
    expect(FWI_LEVEL_LABELS.extreme).toEqual({ en: "Band 5", vi: "Nhóm 5" });
    expect(Object.values(FWI_LEVEL_LABELS).some((label) => /cấp/i.test(label.vi))).toBe(false);
  });
});

describe("FWI series", () => {
  const cell = (date: string, precip = 0): NoonWeather => ({
    cell_id: "c16.00_108.00",
    lat: 16,
    lon: 108,
    date,
    temp_c: 30,
    rh_pct: 50,
    wind_kmh: 10,
    precip_mm: precip,
  });

  it("carries fuel codes across a missing noon instead of failing the run", () => {
    const first = stepCell(null, [cell("2026-10-23")], "forecast");
    const carried = stepCell(null, [cell("2026-10-23"), cell("2026-10-25", 4)], "forecast");
    const stepped = nextFwi(
      { ffmc: first.state.ffmc, dmc: first.state.dmc, dc: first.state.dc },
      { tempC: 30, rhPct: 50, windKmh: 10, precipMm: 4, month: 10, lat: 16 },
    );
    expect(carried.carriedGaps).toBe(1);
    expect(carried.rows.map((row) => row.day)).toEqual(["2026-10-23", "2026-10-25"]);
    expect(carried.state.ffmc).toBeCloseTo(stepped.ffmc, 8);
    expect(carried.state.dmc).toBeCloseTo(stepped.dmc, 8);
    expect(carried.state.dc).toBeCloseTo(stepped.dc, 8);
    const built = buildFwiHistory(
      [
        { date: "2026-10-23", cells: [cell("2026-10-23")] },
        { date: "2026-10-25", cells: [cell("2026-10-25", 4)] },
      ],
      { kind: "forecast" },
    );
    expect(built.carriedGaps).toBe(1);
    expect(built.states).toHaveLength(1);
  });

  it("still rejects a duplicate day and a state that is more than one day behind", () => {
    expect(() => stepCell(null, [cell("2026-10-23"), cell("2026-10-23")], "forecast")).toThrow(/duplicate/);
    const seeded = stepCell(null, [cell("2026-10-23")], "forecast");
    expect(() => stepCell(seeded.state, [cell("2026-10-25")], "forecast")).toThrow(/state/);
  });
});
