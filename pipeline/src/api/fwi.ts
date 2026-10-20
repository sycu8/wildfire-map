import { FWI_FORECAST_DAYS } from "../config.ts";
import { r2Keys } from "../export/keys.ts";
import { FWI_LEVEL_LABELS } from "../fwi/classes.ts";
import { FWI_DISCLAIMER, FWI_LAYER_TITLE, FWI_LEVEL_COLORS, FWI_LEVEL_NOTE, calibrationReport } from "../fwi/levels.ts";
import { addDays } from "../fwi/series.ts";
import { localDate } from "../jobs/fwi.ts";
import type { ObjectStore } from "../store/types.ts";
import type { FwiLevel } from "../types.ts";
import type { WeatherSource } from "../weather/opendata.ts";

const LEVELS: readonly FwiLevel[] = ["low", "moderate", "high", "very_high", "extreme"];
const CELL_COLS = ["lon", "lat", "fwi", "class"] as const;

export interface ParsedFwiGrid {
  day: string;
  source: WeatherSource;
  attribution: string | null;
  spinUp: boolean;
  cells: { lon: number; lat: number; fwi: number; level: FwiLevel }[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parseFwiGrid(body: unknown): ParsedFwiGrid | null {
  if (!body || typeof body !== "object") return null;
  const record = body as {
    day?: unknown;
    source?: unknown;
    attribution?: unknown;
    spin_up?: unknown;
    fields?: unknown;
    cells?: unknown;
  };
  if (typeof record.day !== "string" || !DAY.test(record.day)) return null;
  // A grid is served only when source is exactly an ECMWF or ERA5 id.
  // A missing, null, or other source is treated as no grid.
  if (!isWeatherSource(record.source)) return null;
  if (!Array.isArray(record.fields) || !Array.isArray(record.cells)) return null;
  const fields = record.fields.map((field) => String(field));
  const lonAt = fields.indexOf("lon");
  const latAt = fields.indexOf("lat");
  const fwiAt = fields.indexOf("fwi");
  const classAt = fields.indexOf("class");
  if (lonAt < 0 || latAt < 0 || fwiAt < 0 || classAt < 0) return null;
  const cells: ParsedFwiGrid["cells"] = [];
  for (const row of record.cells) {
    if (!Array.isArray(row)) continue;
    const lon = Number(row[lonAt]);
    const lat = Number(row[latAt]);
    const fwi = Number(row[fwiAt]);
    const level = row[classAt];
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(fwi)) continue;
    if (!isLevel(level)) continue;
    cells.push({ lon, lat, fwi: Math.round(fwi * 10) / 10, level });
  }
  return {
    day: record.day,
    source: record.source,
    attribution: typeof record.attribution === "string" ? record.attribution : null,
    spinUp: record.spin_up === true,
    cells,
  };
}

export async function buildFwiBody(
  url: URL,
  deps: { now?: Date; objects?: Pick<ObjectStore, "getJson"> | null },
): Promise<{ status: number; body: unknown }> {
  const issued = localDate(deps.now ?? new Date());
  const horizon = Array.from({ length: FWI_FORECAST_DAYS }, (_, index) => addDays(issued, index));
  const requested = url.searchParams.get("day");
  if (requested && !horizon.includes(requested)) {
    return { status: 400, body: { error: "invalid_day", param: "day", horizon } };
  }
  const days = requested ? [requested] : horizon;
  const loaded = deps.objects ? await loadDays(deps.objects, issued, days) : new Map<string, ParsedFwiGrid>();
  const payloadDays = days.map((day) => {
    const grid = loaded.get(day);
    if (!grid) {
      return { day, available: false, spin_up: false, source: null, cells: [] as (string | number)[][] };
    }
    return {
      day,
      available: true,
      spin_up: grid.spinUp,
      source: grid.source,
      cells: grid.cells.map((cell) => [cell.lon, cell.lat, cell.fwi, cell.level]),
    };
  });
  const available = payloadDays.filter((day) => day.available);
  const attribution = available.map((day) => loaded.get(day.day)?.attribution).find((line) => line) ?? null;
  return { status: available.length > 0 ? 200 : 503, body: {
    schema: "vn-wildfire-fwi-api-v1",
    title: FWI_LAYER_TITLE,
    issued,
    timezone: "Asia/Ho_Chi_Minh",
    resolution_deg: 0.25,
    status: available.length > 0 ? "ok" : "unavailable",
    reason: available.length > 0 ? null : "weather_grids_missing",
    disclaimer: FWI_DISCLAIMER,
    note: FWI_LEVEL_NOTE,
    levels: levelTable(),
    calibration: calibrationReport(),
    cell_cols: CELL_COLS,
    attribution,
    horizon,
    days: payloadDays,
  } };
}

function levelTable(): {
  level: FwiLevel;
  max_inclusive: number | null;
  label_vi: string;
  label_en: string;
  color: string;
}[] {
  return LEVELS.map((level) => ({
    level,
    max_inclusive: maxFor(level),
    label_vi: FWI_LEVEL_LABELS[level].vi,
    label_en: FWI_LEVEL_LABELS[level].en,
    color: FWI_LEVEL_COLORS[level],
  }));
}

function maxFor(level: FwiLevel): number | null {
  const report = calibrationReport();
  if (level === "low") return report.lower_cuts.low;
  if (level === "moderate") return report.lower_cuts.moderate;
  if (level === "high") return report.lower_cuts.high;
  if (level === "very_high") return report.extreme_cut;
  return null;
}

async function loadDays(
  objects: Pick<ObjectStore, "getJson">,
  issued: string,
  days: readonly string[],
): Promise<Map<string, ParsedFwiGrid>> {
  const previous = addDays(issued, -1);
  const found = new Map<string, ParsedFwiGrid>();
  for (const day of days) {
    const keys = [r2Keys.fwiForecast(issued, day), r2Keys.fwiForecast(previous, day), r2Keys.fwiGrid(day)];
    for (const key of keys) {
      const grid = parseFwiGrid(await objects.getJson(key));
      if (!grid || grid.day !== day) continue;
      found.set(day, grid);
      break;
    }
  }
  return found;
}

function isWeatherSource(value: unknown): value is WeatherSource {
  return value === "ecmwf_ifs" || value === "ecmwf_aifs" || value === "era5";
}

function isLevel(value: unknown): value is FwiLevel {
  return value === "low" || value === "moderate" || value === "high" || value === "very_high" || value === "extreme";
}
