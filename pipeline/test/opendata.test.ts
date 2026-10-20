import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ecmwfOpenDataGribUrl,
  ecmwfOpenDataIndexUrl,
  noonSeriesFromOpenData,
  parseOpenDataTime,
  relativeHumidityFromDewpoint,
  type OpenDataCell,
  type OpenDataSample,
} from "../src/weather/opendata.ts";
import { stepCell } from "../src/fwi/series.ts";

function hourly(startIso: string, hours: number, precip: number): OpenDataSample[] {
  const start = Date.parse(startIso);
  const samples: OpenDataSample[] = [];
  for (let i = 0; i < hours; i++) {
    samples.push({
      valid_time: new Date(start + i * 3_600_000).toISOString().replace(".000Z", "Z"),
      temp_k: 303.15,
      dewpoint_c: 20,
      wind_u_ms: 3,
      wind_v_ms: 4,
      precip_mm: precip,
    });
  }
  return samples;
}

describe("ECMWF and ERA5 noon inputs", () => {
  it("builds the open-data index URL that the 2026-10-17 00z IFS file uses", () => {
    expect(ecmwfOpenDataIndexUrl({ model: "ifs", date: "20261017", hour: "00", stepHours: 3 })).toBe(
      "https://data.ecmwf.int/forecasts/20261017/00z/ifs/0p25/oper/20261017000000-3h-oper-fc.index",
    );
    expect(ecmwfOpenDataGribUrl({ model: "aifs-single", date: "20261017", hour: "00", stepHours: 0 })).toContain(
      "/aifs-single/0p25/oper/20261017000000-0h-oper-fc.grib2",
    );
  });

  it("derives RH from dewpoint and wind from u and v", () => {
    const rh = relativeHumidityFromDewpoint(30, 20);
    expect(rh).toBeGreaterThan(50);
    expect(rh).toBeLessThan(60);
    const series = noonSeriesFromOpenData({
      lat: 16,
      lon: 108,
      samples: hourly("2026-10-17T06:00:00Z", 24, 1),
    });
    expect(series).toHaveLength(1);
    expect(series[0]?.date).toBe("2026-10-18");
    expect(series[0]?.cell_id).toBe("c16.00_108.00");
    expect(series[0]?.temp_c).toBeCloseTo(30, 5);
    expect(series[0]?.wind_kmh).toBeCloseTo(18, 5);
    expect(series[0]?.rh_pct).toBeCloseTo(rh, 5);
    expect(series[0]?.precip_mm).toBe(24);
  });

  it("interpolates the 03:00 and 06:00 UTC steps to local noon and sums eight 3-hour accumulations", () => {
    const samples: OpenDataSample[] = [];
    let accum = 0;
    for (let step = 0; step <= 30; step += 3) {
      const time = Date.parse("2026-10-17T00:00:00Z") + step * 3_600_000;
      accum += 0.5;
      const temp = time === Date.parse("2026-10-18T03:00:00Z") ? 20 : time === Date.parse("2026-10-18T06:00:00Z") ? 32 : 25;
      samples.push({
        valid_time: new Date(time).toISOString().replace(".000Z", "Z"),
        temp_c: temp,
        rh_pct: 40,
        wind_kmh: 10,
        precip_accum_mm: accum,
      });
    }
    const series = noonSeriesFromOpenData({ lat: 16, lon: 108, samples });
    const noon = series.find((day) => day.date === "2026-10-18");
    expect(noon).toBeDefined();
    expect(noon?.temp_c).toBeCloseTo(20 * (1 / 3) + 32 * (2 / 3), 5);
    expect(noon?.precip_mm).toBeCloseTo(4, 5);
  });

  it("skips a noon whose rainfall window is incomplete", () => {
    const series = noonSeriesFromOpenData({
      lat: 16,
      lon: 108,
      samples: [
        { valid_time: "2026-10-18T05:00:00Z", temp_c: 30, rh_pct: 50, wind_kmh: 10, precip_mm: 0 },
      ],
    });
    expect(series).toEqual([]);
  });

  it("normalises nanosecond and microsecond cfgrib stamps to UTC milliseconds", () => {
    const ms = Date.parse("2026-10-20T00:00:00.000Z");
    expect(parseOpenDataTime("2026-10-20T00:00:00.000000000")).toBe(ms);
    expect(parseOpenDataTime("2026-10-20T00:00:00.000000")).toBe(ms);
    expect(parseOpenDataTime("2026-10-20T00:00:00.123456789Z")).toBe(Date.parse("2026-10-20T00:00:00.123Z"));
    expect(parseOpenDataTime("2026-10-20T00:00:00.000Z")).toBe(ms);
  });

  it("merges a cfgrib file that stores each variable as its own nanosecond sample", () => {
    const file = JSON.parse(
      readFileSync(fileURLToPath(new URL("./fixtures/opendata/ifs-split-ns.json", import.meta.url)), "utf8"),
    ) as { source: string; cells: OpenDataCell[] };
    expect(file.source).toBe("ecmwf_ifs");
    const cell = file.cells[0];
    expect(cell?.samples.length).toBeGreaterThan(4);
    expect(cell?.samples.filter((sample) => sample.valid_time.endsWith("000000000")).length).toBeGreaterThan(0);
    expect(cell?.samples.some((sample) => sample.temp_k != null && sample.wind_u_ms == null)).toBe(true);
    const series = noonSeriesFromOpenData(cell!);
    const noon = series.find((day) => day.date === "2026-10-18");
    const rh20 = relativeHumidityFromDewpoint(20, 15);
    const rh32 = relativeHumidityFromDewpoint(32, 15);
    expect(noon).toBeDefined();
    expect(noon?.cell_id).toBe("c16.00_108.00");
    expect(noon?.temp_c).toBeCloseTo(20 * (1 / 3) + 32 * (2 / 3), 5);
    expect(noon?.rh_pct).toBeCloseTo(rh20 * (1 / 3) + rh32 * (2 / 3), 5);
    expect(noon?.wind_kmh).toBeCloseTo(18, 5);
    expect(noon?.precip_mm).toBeCloseTo(4, 5);
  });

  it("keeps a noon when GRIB precipitation dips by one packing unit", () => {
    const file = JSON.parse(
      readFileSync(fileURLToPath(new URL("./fixtures/opendata/ifs-precip-noise.json", import.meta.url)), "utf8"),
    ) as { source: string; cells: OpenDataCell[] };
    expect(file.source).toBe("ecmwf_ifs");
    const cell = file.cells[0];
    const dip = cell?.samples.filter((sample) => sample.precip_accum_mm != null);
    const values = (dip ?? []).map((sample) => sample.precip_accum_mm as number);
    expect(Math.min(...values.map((value, index) => index === 0 ? 0 : value - values[index - 1]!))).toBeCloseTo(-1000 / 65536, 8);
    const series = noonSeriesFromOpenData(cell!);
    expect(series.map((day) => day.date)).toEqual(["2026-10-23", "2026-10-24", "2026-10-25"]);
    const saturated = series.find((day) => day.date === "2026-10-24");
    expect(saturated?.rh_pct).toBe(100);
    expect(saturated?.precip_mm).toBeCloseTo(0, 5);
    const gapped = series.filter((day) => day.date !== "2026-10-24");
    const stepped = stepCell(null, gapped, "forecast");
    expect(stepped.rows.map((row) => row.day)).toEqual(["2026-10-23", "2026-10-25"]);
    expect(stepped.carriedGaps).toBe(1);
  });

  it("drops a point that is not on the Vietnam grid", () => {
    expect(
      noonSeriesFromOpenData({
        lat: 0,
        lon: 0,
        samples: hourly("2026-10-17T06:00:00Z", 24, 0),
      }),
    ).toEqual([]);
  });
});
