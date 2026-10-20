import { FWI_FORECAST_DAYS } from "../config.ts";
import { r2Keys } from "../export/keys.ts";
import { addDays } from "../fwi/series.ts";
import { localDate } from "../jobs/fwi.ts";
import { RISK_LAYER_TITLE, RISK_DISCLAIMER, RISK_NOTE, riskBands, scoreWeather, type RiskBand } from "../risk/score.ts";
import { RISK_MODEL } from "../risk/model.ts";
import type { ObjectStore } from "../store/types.ts";

const CELL_COLS = ["lon", "lat", "chance", "band"] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

interface RiskGrid {
  day: string;
  source: string | null;
  spinUp: boolean;
  cells: { lon: number; lat: number; chance: number; band: RiskBand }[];
}

export async function buildRiskBody(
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
  const loaded = deps.objects ? await loadDays(deps.objects, issued, days) : new Map<string, RiskGrid>();
  const payloadDays = days.map((day) => {
    const grid = loaded.get(day);
    if (!grid) return { day, available: false, spin_up: false, source: null, cells: [] as (string | number)[][] };
    return {
      day,
      available: true,
      spin_up: grid.spinUp,
      source: grid.source,
      cells: grid.cells.map((cell) => [cell.lon, cell.lat, cell.chance, cell.band]),
    };
  });
  const available = payloadDays.filter((day) => day.available);
  return {
    status: 200,
    body: {
      schema: "vn-wildfire-risk-api-v1",
      title: RISK_LAYER_TITLE,
      experimental: true,
      issued,
      timezone: "Asia/Ho_Chi_Minh",
      status: available.length > 0 ? "ok" : "unavailable",
      reason: available.length > 0 ? null : "weather_grids_missing",
      disclaimer: RISK_DISCLAIMER,
      note: RISK_NOTE,
      metrics: RISK_MODEL.metrics,
      levels: riskBands(),
      cell_cols: CELL_COLS,
      horizon,
      days: payloadDays,
    },
  };
}

async function loadDays(
  objects: Pick<ObjectStore, "getJson">,
  issued: string,
  days: readonly string[],
): Promise<Map<string, RiskGrid>> {
  const previous = addDays(issued, -1);
  const found = new Map<string, RiskGrid>();
  for (const day of days) {
    const keys = [r2Keys.fwiForecast(issued, day), r2Keys.fwiForecast(previous, day), r2Keys.fwiGrid(day)];
    for (const key of keys) {
      const grid = scoreGrid(await objects.getJson(key));
      if (!grid || grid.day !== day) continue;
      found.set(day, grid);
      break;
    }
  }
  return found;
}

export function scoreGrid(body: unknown): RiskGrid | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { day?: unknown; source?: unknown; spin_up?: unknown; fields?: unknown; cells?: unknown };
  if (typeof record.day !== "string" || !DAY.test(record.day)) return null;
  if (record.source === "open_meteo") return null;
  if (!Array.isArray(record.fields) || !Array.isArray(record.cells)) return null;
  const fields = record.fields.map((field) => String(field));
  const lonAt = fields.indexOf("lon");
  const latAt = fields.indexOf("lat");
  const fwiAt = fields.indexOf("fwi");
  const rhAt = fields.indexOf("rh_pct");
  const windAt = fields.indexOf("wind_kmh");
  const precipAt = fields.indexOf("precip_mm");
  const tempAt = fields.indexOf("temp_c");
  if ([lonAt, latAt, fwiAt, rhAt, windAt, precipAt, tempAt].some((index) => index < 0)) return null;
  const cells: RiskGrid["cells"] = [];
  for (const row of record.cells) {
    if (!Array.isArray(row)) continue;
    const lon = Number(row[lonAt]);
    const lat = Number(row[latAt]);
    const fwi = Number(row[fwiAt]);
    const rh = Number(row[rhAt]);
    const wind = Number(row[windAt]);
    const precip = Number(row[precipAt]);
    const temp = Number(row[tempAt]);
    if (![lon, lat, fwi, rh, wind, precip, temp].every(Number.isFinite)) continue;
    const scored = scoreWeather({ day: record.day, lon, lat, fwi, rh, wind, precip, temp });
    if (!scored) continue;
    cells.push({ lon, lat, chance: scored.chance, band: scored.band });
  }
  return {
    day: record.day,
    source: typeof record.source === "string" ? record.source : null,
    spinUp: record.spin_up === true,
    cells,
  };
}
