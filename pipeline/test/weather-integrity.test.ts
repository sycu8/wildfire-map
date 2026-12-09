import { describe, expect, it } from "vitest";
import { noonGridFile, noonSeriesFromOpenData, parseNoonGridFile, type OpenDataSample } from "../src/weather/opendata.ts";

function hourly(): OpenDataSample[] {
  return Array.from({ length: 24 }, (_, i) => ({
    valid_time: new Date(Date.parse("2026-10-17T06:00:00Z") + i * 3_600_000).toISOString(),
    temp_c: 30, rh_pct: 50, wind_kmh: 10, precip_mm: 1,
  }));
}
const extract = (samples: OpenDataSample[]) => noonSeriesFromOpenData({ lat: 16, lon: 108, samples });

describe("noon rainfall integrity", () => {
  it("does not let a duplicate compensate for a missing hour", () => {
    const samples = hourly(); samples[4] = { ...samples[3] };
    expect(extract(samples)).toEqual([]);
    const extra = hourly(); extra.push({ ...extra[3] });
    expect(extract(extra)).toEqual(extract(hourly()));
  });
  it("rejects negative rainfall and accumulation resets", () => {
    const negative = hourly(); negative[5].precip_mm = -1;
    expect(extract(negative)).toEqual([]);
    const accumulated = [...hourly(), { ...hourly()[23], valid_time: "2026-10-18T06:00:00Z" }]
      .map((row, i) => ({ ...row, precip_mm: undefined, precip_accum_mm: i < 5 ? i : i - 5 }));
    expect(extract(accumulated)).toEqual([]);
  });
  it("treats one ECMWF packing unit of negative precipitation as dry", () => {
    const noise = 1000 / 65536;
    const samples = Array.from({ length: 11 }, (_, i) => ({
      valid_time: new Date(Date.parse("2026-10-17T00:00:00Z") + i * 3 * 3_600_000).toISOString(),
      temp_c: 30, rh_pct: 105, wind_kmh: -0.01,
      precip_accum_mm: i === 4 ? 1 - noise : 1,
    }));
    const noon = extract(samples)[0];
    expect(noon).toBeDefined();
    expect(noon?.precip_mm).toBeCloseTo(0, 5);
    expect(noon?.rh_pct).toBe(100);
    expect(noon?.wind_kmh).toBe(0);
  });
  it("weights the two boundary intervals of three-hour rain around 05:00 UTC", () => {
    const samples = Array.from({ length: 11 }, (_, i) => ({
      valid_time: new Date(Date.parse("2026-10-17T00:00:00Z") + i * 3 * 3_600_000).toISOString(),
      temp_c: 30, rh_pct: 50, wind_kmh: 10,
      precip_mm: i === 2 ? 9 : i === 10 ? 3 : 0,
    }));
    // One of three hours from yesterday's 03–06Z total, two from today's.
    expect(extract(samples)[0]?.precip_mm).toBeCloseTo(9 / 3 + 3 * 2 / 3);
  });
  it("uses explicitly declared six-hour IFS steps without accepting missing intervals", () => {
    const samples = Array.from({ length: 6 }, (_, i) => ({
      valid_time: new Date(Date.parse("2026-10-17T00:00:00Z") + i * 6 * 3_600_000).toISOString(),
      temp_c: 30, rh_pct: 50, wind_kmh: 10,
      precip_accum_mm: i * 6, precip_interval_hours: 6,
    }));
    expect(extract(samples)[0]?.precip_mm).toBeCloseTo(24);
    expect(extract(samples.filter((_, i) => i !== 2))).toEqual([]);
  });
  it("does not assign a six-hour accumulation difference to a three-hour interval", () => {
    const samples = Array.from({ length: 11 }, (_, i) => ({
      valid_time: new Date(Date.parse("2026-10-17T00:00:00Z") + i * 3 * 3_600_000).toISOString(),
      temp_c: 30, rh_pct: 50, wind_kmh: 10, precip_accum_mm: i,
    }));
    samples.splice(1, 1);
    expect(extract(samples)).toEqual([]);
  });
});

describe("weather payload validation", () => {
  const cell = { cell_id: "c16.00_108.00", lat: 16, lon: 108, date: "2026-10-18", temp_c: 30, rh_pct: 50, wind_kmh: 10, precip_mm: 0 };
  it("validates stored grid dates, timezone, coordinates, and numeric ranges", () => {
    const file = noonGridFile(cell.date, "ecmwf_ifs", [cell]);
    expect(parseNoonGridFile(file)).toEqual(file);
    for (const bad of [
      { ...file, date: "2026-02-30" }, { ...file, timezone: "UTC" },
      { ...file, cells: [cell, cell] }, { ...file, cells: [null] },
      ...[{ date: "2026-10-19" }, { lat: 0 }, { rh_pct: 101 }, { wind_kmh: -1 }, { precip_mm: -1 }, { temp_c: null }]
        .map((change) => ({ ...file, cells: [{ ...cell, ...change }] })),
    ]) expect(parseNoonGridFile(bad)).toBeNull();
  });
});
