import { describe, expect, it } from "vitest";
import { GRID_RESOLUTION_DEG } from "../src/config.ts";
import { cellContaining, VIETNAM_GRID } from "../src/weather/grid.ts";
import { archiveUrl, forecastUrl, noonSeriesFromHourly, parseOpenMeteoBody } from "../src/weather/openmeteo.ts";
import { readFixture } from "./helpers.ts";

describe("Vietnam 0.25° grid", () => {
  it("covers inland cities and the island samples, and skips neighbouring countries", () => {
    expect(GRID_RESOLUTION_DEG).toBe(0.25);
    expect(VIETNAM_GRID.length).toBeGreaterThan(500);
    expect(VIETNAM_GRID.length).toBeLessThan(700);
    for (const cell of VIETNAM_GRID) {
      expect(Math.abs(cell.lat / 0.25 - Math.round(cell.lat / 0.25))).toBeLessThan(1e-6);
      expect(Math.abs(cell.lon / 0.25 - Math.round(cell.lon / 0.25))).toBeLessThan(1e-6);
    }
    expect(cellContaining(21.028, 105.834)?.id).toBe("c21.00_105.75");
    expect(cellContaining(16.054, 108.202)).toBeDefined();
    expect(cellContaining(10.823, 106.63)).toBeDefined();
    expect(cellContaining(16.5, 112)?.id).toBe("c16.50_112.00");
    expect(cellContaining(10, 114)?.id).toBe("c10.00_114.00");
    expect(cellContaining(10.22, 103.96)?.id).toBe("c10.25_104.00");
    expect(cellContaining(17.97, 102.63)).toBeUndefined();
    expect(cellContaining(11.557, 104.928)).toBeUndefined();
    expect(cellContaining(16, 110.5)).toBeUndefined();
  });
});

describe("Open-Meteo noon extraction", () => {
  it("reads noon temperature, humidity, wind, and the 24 h precipitation sum", () => {
    const body = parseOpenMeteoBody(JSON.parse(readFixture("fixtures/openmeteo/hourly-one-cell.json")));
    const series = noonSeriesFromHourly(body[0]);
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({
      cell_id: "c16.00_108.00",
      date: "2024-04-14",
      temp_c: 32,
      rh_pct: 55,
      wind_kmh: 12,
      precip_mm: 3.5,
    });
  });

  it("builds forecast and archive URLs with ICT noon inputs", () => {
    const cell = { id: "c16.00_108.00", lat: 16, lon: 108 };
    const forecast = forecastUrl([cell], 7, 1);
    expect(forecast.startsWith("https://api.open-meteo.com/v1/forecast?")).toBe(true);
    expect(forecast).toContain("timezone=Asia%2FHo_Chi_Minh");
    expect(forecast).toContain("wind_speed_unit=kmh");
    expect(forecast).toContain("forecast_days=7");
    const archive = archiveUrl([cell], "2021-01-01", "2021-01-31");
    expect(archive.startsWith("https://archive-api.open-meteo.com/v1/archive?")).toBe(true);
    expect(archive).toContain("start_date=2021-01-01");
  });
});
