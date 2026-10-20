import { describe, expect, it } from "vitest";
import { openDataFiles } from "../src/backfill.ts";
import { buildFwiBody, parseFwiGrid } from "../src/api/fwi.ts";
import { handleRequest } from "../src/api/http.ts";
import { scoreGrid } from "../src/api/risk.ts";
import { r2Keys } from "../src/export/keys.ts";
import { addDays } from "../src/fwi/series.ts";
import { localDate } from "../src/jobs/fwi.ts";
import type { FireRead } from "../src/store/read.ts";
import type { ObjectStore } from "../src/store/types.ts";
import type { NoonWeather } from "../src/types.ts";
import {
  ECMWF_AIFS_ATTRIBUTION,
  ECMWF_IFS_ATTRIBUTION,
  ERA5_ATTRIBUTION,
  parseNoonGridFile,
  type WeatherSource,
} from "../src/weather/opendata.ts";

/**
 * Contract between `openDataFiles` (what `npm run fwi-open-data` writes) and
 * GET /api/fwi. The clock is the fixture below, not the machine clock.
 */

class EmptyRead implements FireRead {
  async queryFires() {
    return [];
  }
  async queryProvinceFires() {
    return [];
  }
  async countFires() {
    return 0;
  }
  async heat() {
    return [];
  }
  async counts() {
    return [];
  }
  async lastUpdated() {
    return null;
  }
  async provincesSince() {
    return [];
  }
  async lastRuns() {
    return [];
  }
  async freshness() {
    return { latest_detection_utc: null, backfill: null, crons: [] };
  }
}

class MemoryObjects implements ObjectStore {
  constructor(private readonly files: Record<string, unknown>) {}
  async putJson(key: string, value: unknown): Promise<void> {
    this.files[key] = value;
  }
  async getJson(key: string): Promise<unknown> {
    return this.files[key] ?? null;
  }
}

const GRID_FIELDS = [
  "cell_id",
  "lon",
  "lat",
  "temp_c",
  "rh_pct",
  "wind_kmh",
  "precip_mm",
  "ffmc",
  "dmc",
  "dc",
  "isi",
  "bui",
  "fwi",
  "class",
] as const;

const LEVELS = ["low", "moderate", "high", "very_high", "extreme"] as const;
const ALLOWED_SOURCES = ["ecmwf_ifs", "ecmwf_aifs", "era5"] as const;

const now = new Date("2026-10-21T00:00:00.000Z");
const issued = localDate(now);

function noon(date: string): NoonWeather {
  return {
    cell_id: "c16.00_108.00",
    lat: 16,
    lon: 108,
    date,
    temp_c: 32,
    rh_pct: 40,
    wind_kmh: 12,
    precip_mm: 0,
  };
}

function written(source: WeatherSource, dates: readonly string[]) {
  return openDataFiles(
    dates.map((date) => ({ date, source, cells: [noon(date)] })),
    { issued, updatedAt: "2026-10-21T00:00:00.000Z" },
  );
}

function objectsFrom(files: { relativePath: string; contents: string }[]): Record<string, unknown> {
  const store: Record<string, unknown> = {};
  for (const file of files) {
    if (!file.relativePath.endsWith(".json")) continue;
    store[file.relativePath.replace(/^r2\//, "")] = JSON.parse(file.contents) as unknown;
  }
  return store;
}

async function getFwi(files: Record<string, unknown>, when = now) {
  return handleRequest(new Request("https://chayrung.orangecloud.vn/api/fwi"), {
    api: new EmptyRead(),
    now: when,
    objects: new MemoryObjects(files),
  });
}

describe("open-data writer and GET /api/fwi", () => {
  it("writes sourced grids and forecast keys that the API serves for the fixture date", async () => {
    expect(issued).toBe("2026-10-21");
    const today = issued;
    const tomorrow = addDays(issued, 1);
    const dates = [today, tomorrow];
    const built = written("ecmwf_ifs", dates);
    const store = objectsFrom(built.files);

    const uploadKeys = built.files
      .map((file) => file.relativePath.replace(/^r2\//, ""))
      .filter((key) => key.endsWith(".json"));
    expect(uploadKeys.sort()).toEqual(
      [
        r2Keys.fwiForecast(issued, today),
        r2Keys.fwiForecast(issued, tomorrow),
        r2Keys.fwiGrid(today),
        r2Keys.fwiGrid(tomorrow),
        r2Keys.weatherNoon(today),
        r2Keys.weatherNoon(tomorrow),
      ].sort(),
    );
    for (const key of uploadKeys) expect(r2Keys.isFwiUploadKey(key), key).toBe(true);
    for (const file of built.files) {
      if (file.relativePath.endsWith(".sql")) expect(r2Keys.isFwiUploadKey(file.relativePath)).toBe(false);
    }
    expect(JSON.stringify(built.files)).not.toContain("open_meteo");

    for (const day of dates) {
      const grid = store[r2Keys.fwiGrid(day)] as {
        schema: string;
        day: string;
        issued: string;
        kind: string;
        resolution_deg: number;
        timezone: string;
        source: string;
        attribution: string;
        spin_up: boolean;
        fields: string[];
        cells: (string | number)[][];
      };
      const forecast = store[r2Keys.fwiForecast(issued, day)];
      expect(forecast).toEqual(grid);
      expect(grid).toMatchObject({
        schema: "vn-wildfire-fwi-grid-v1",
        day,
        issued,
        kind: "forecast",
        resolution_deg: 0.25,
        timezone: "Asia/Ho_Chi_Minh",
        source: "ecmwf_ifs",
        attribution: ECMWF_IFS_ATTRIBUTION,
        spin_up: true,
        fields: [...GRID_FIELDS],
      });
      const row = grid.cells[0];
      expect(row).toHaveLength(GRID_FIELDS.length);
      expect(row?.[grid.fields.indexOf("cell_id")]).toBe("c16.00_108.00");
      expect(row?.[grid.fields.indexOf("lon")]).toBe(108);
      expect(row?.[grid.fields.indexOf("lat")]).toBe(16);
      expect(row?.[grid.fields.indexOf("temp_c")]).toBe(32);
      expect(row?.[grid.fields.indexOf("rh_pct")]).toBe(40);
      expect(row?.[grid.fields.indexOf("wind_kmh")]).toBe(12);
      expect(row?.[grid.fields.indexOf("precip_mm")]).toBe(0);
      expect(LEVELS).toContain(row?.[grid.fields.indexOf("class")]);
      expect(Number.isFinite(row?.[grid.fields.indexOf("fwi")])).toBe(true);
      const parsed = parseFwiGrid(grid);
      expect(parsed).toMatchObject({
        day,
        source: "ecmwf_ifs",
        attribution: ECMWF_IFS_ATTRIBUTION,
        spinUp: true,
      });
      expect(parsed?.cells[0]).toMatchObject({ lon: 108, lat: 16, level: row?.[grid.fields.indexOf("class")] });
      expect(scoreGrid(grid)?.cells[0]).toMatchObject({ lon: 108, lat: 16 });

      const noonFile = store[r2Keys.weatherNoon(day)];
      expect(parseNoonGridFile(noonFile)).toEqual(noonFile);
      expect(noonFile).toMatchObject({
        date: day,
        timezone: "Asia/Ho_Chi_Minh",
        source: "ecmwf_ifs",
        attribution: ECMWF_IFS_ATTRIBUTION,
        cells: [noon(day)],
      });
    }

    const response = await getFwi(store);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=600");
    const body = (await response.json()) as {
      schema: string;
      issued: string;
      timezone: string;
      status: string;
      reason: string | null;
      attribution: string;
      cell_cols: string[];
      horizon: string[];
      days: { day: string; available: boolean; spin_up: boolean; source: string | null; cells: unknown[][] }[];
    };
    expect(body).toMatchObject({
      schema: "vn-wildfire-fwi-api-v1",
      issued,
      timezone: "Asia/Ho_Chi_Minh",
      status: "ok",
      reason: null,
      attribution: ECMWF_IFS_ATTRIBUTION,
      cell_cols: ["lon", "lat", "fwi", "class"],
    });
    expect(body.horizon).toEqual(Array.from({ length: 7 }, (_, index) => addDays(issued, index)));
    for (const day of dates) {
      const entry = body.days.find((item) => item.day === day);
      const grid = store[r2Keys.fwiGrid(day)] as { cells: number[][]; fields: string[] };
      const raw = grid.cells[0]?.[grid.fields.indexOf("fwi")] as number;
      const level = (store[r2Keys.fwiGrid(day)] as { cells: string[][]; fields: string[] }).cells[0]?.[
        grid.fields.indexOf("class")
      ];
      expect(entry).toMatchObject({
        available: true,
        spin_up: true,
        source: "ecmwf_ifs",
        cells: [[108, 16, Math.round(raw * 10) / 10, level]],
      });
    }
    for (const entry of body.days.filter((item) => !dates.includes(item.day))) {
      expect(entry).toMatchObject({ available: false, spin_up: false, source: null, cells: [] });
    }
    const outside = await buildFwiBody(new URL("https://chayrung.orangecloud.vn/api/fwi?day=2026-11-01"), {
      now,
      objects: new MemoryObjects(store),
    });
    expect(outside.status).toBe(400);

    const forecastOnly: Record<string, unknown> = {};
    const gridOnly: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(store)) {
      if (key.startsWith("fwi/forecast/")) forecastOnly[key] = value;
      if (key.startsWith("fwi/grids/")) gridOnly[key] = value;
    }
    expect((await getFwi(forecastOnly)).status).toBe(200);
    expect((await getFwi(gridOnly)).status).toBe(200);

    const yesterday = addDays(issued, -1);
    const previousOnly = {
      [r2Keys.fwiForecast(yesterday, today)]: store[r2Keys.fwiGrid(today)],
    };
    const previous = await getFwi(previousOnly);
    expect(previous.status).toBe(200);
    const previousBody = (await previous.json()) as { days: { day: string; source: string }[] };
    expect(previousBody.days.find((item) => item.day === today)?.source).toBe("ecmwf_ifs");

    const mismatched = structuredClone(store[r2Keys.fwiGrid(today)]) as { day: string };
    mismatched.day = tomorrow;
    const skipped = await getFwi({ [r2Keys.fwiGrid(today)]: mismatched });
    expect(skipped.status).toBe(503);

    const aifs = objectsFrom(written("ecmwf_aifs", [today]).files);
    const aifsGrid = aifs[r2Keys.fwiGrid(today)] as { source: string; attribution: string; kind: string };
    expect(aifsGrid).toMatchObject({ source: "ecmwf_aifs", attribution: ECMWF_AIFS_ATTRIBUTION, kind: "forecast" });
    expect(aifs[r2Keys.weatherNoon(today)]).toMatchObject({ source: "ecmwf_aifs", attribution: ECMWF_AIFS_ATTRIBUTION });
    expect(aifs[r2Keys.fwiForecast(issued, today)]).toEqual(aifsGrid);
    expect((await getFwi(aifs)).status).toBe(200);

    const era5 = objectsFrom(written("era5", [today]).files);
    const era5Grid = era5[r2Keys.fwiGrid(today)] as { source: string; kind: string; attribution: string };
    expect(era5Grid).toMatchObject({ source: "era5", kind: "era5", attribution: ERA5_ATTRIBUTION });
    expect((await getFwi(era5)).status).toBe(200);

    const bare = structuredClone(store[r2Keys.fwiGrid(today)]) as { source?: string };
    for (const source of [undefined, null, "", "open_meteo", "other", "ECMWF", "ERA5", 1, { id: "ecmwf_ifs" }]) {
      const file = structuredClone(bare) as { source?: unknown };
      if (source === undefined) delete file.source;
      else file.source = source;
      expect(parseFwiGrid(file), String(source)).toBeNull();
      const rejected = await getFwi({ [r2Keys.fwiGrid(today)]: file });
      expect(rejected.status, String(source)).toBe(503);
      expect(rejected.headers.get("Cache-Control"), String(source)).toBe("no-store");
      const rejectedBody = (await rejected.json()) as { status: string; reason: string; days: { source: null }[] };
      expect(rejectedBody).toMatchObject({ status: "unavailable", reason: "weather_grids_missing" });
      expect(rejectedBody.days.find((item) => item.source)).toBeUndefined();
    }
    for (const source of ALLOWED_SOURCES) expect(parseFwiGrid({ ...bare, source })?.source).toBe(source);
  });
});
