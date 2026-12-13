import { CRON_FWI, FWI_FORECAST_DAYS, LOCAL_UTC_OFFSET_HOURS } from "../config.ts";
import { r2Keys } from "../export/keys.ts";
import { addDays, stepCell } from "../fwi/series.ts";
import { log } from "../log.ts";
import type { FireStore, ObjectStore } from "../store/types.ts";
import type { FwiCellState, FwiDailyRow, GridCell, NoonWeather } from "../types.ts";
import { VIETNAM_GRID } from "../weather/grid.ts";
import {
  ECMWF_IFS_ATTRIBUTION,
  ERA5_ATTRIBUTION,
  fwiKindForSource,
  parseNoonGridFile,
  type NoonGridFile,
  type WeatherSource,
} from "../weather/opendata.ts";

export interface FwiGridFile {
  schema: "vn-wildfire-fwi-grid-v1";
  day: string;
  issued: string;
  kind: "forecast" | "era5";
  resolution_deg: 0.25;
  timezone: "Asia/Ho_Chi_Minh";
  /** Licence line for the weather that produced this grid. */
  attribution: string;
  /** Where the noon inputs came from. Absent on grids written before the open-data switch. */
  source?: WeatherSource;
  /** True when any cell in this file was still on the Canadian startup codes. */
  spin_up: boolean;
  fields: ["cell_id", "lon", "lat", "temp_c", "rh_pct", "wind_kmh", "precip_mm", "ffmc", "dmc", "dc", "isi", "bui", "fwi", "class"];
  cells: (string | number | null)[][];
}

export interface FwiJobResult {
  cron: string;
  issued: string;
  cells: number;
  days: number;
  skipped_gap: number;
  spin_up_cells: number;
  skipped: boolean;
  reason?: string;
}

export function localDate(utc: Date, offsetHours = LOCAL_UTC_OFFSET_HOURS): string {
  return new Date(utc.getTime() + offsetHours * 3_600_000).toISOString().slice(0, 10);
}

export function gridFile(
  day: string,
  issued: string,
  rows: readonly FwiDailyRow[],
  spinUp: boolean,
  attribution?: string,
  source?: WeatherSource,
): FwiGridFile {
  const kind = rows[0]?.kind ?? "forecast";
  return {
    schema: "vn-wildfire-fwi-grid-v1",
    day,
    issued,
    kind,
    resolution_deg: 0.25,
    timezone: "Asia/Ho_Chi_Minh",
    attribution: attribution ?? (kind === "era5" ? ERA5_ATTRIBUTION : ECMWF_IFS_ATTRIBUTION),
    ...(source ? { source } : {}),
    spin_up: spinUp,
    fields: [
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
    ],
    cells: rows.map((row) => [
      row.cell_id,
      row.lon,
      row.lat,
      row.temp_c,
      row.rh_pct,
      row.wind_kmh,
      row.precip_mm,
      row.ffmc,
      row.dmc,
      row.dc,
      row.isi,
      row.bui,
      row.fwi,
      row.class,
    ]),
  };
}

/**
 * Daily 7-day FWI from noon grids the offline ECMWF/ERA5 step wrote to R2.
 * The Worker does not decode GRIB and does not call a weather API.
 *
 * Forecasts are disposable projections, not checkpoints at the horizon.
 * Each issue restarts from the latest day before that issue.
 * Cells whose stored state is more than one day behind are skipped: filling
 * that gap needs the ERA5 history script, not the forecast model.
 * A cell with no state is stepped from the Canadian startup codes and flagged
 * spin_up so the map can hide it until the history run lands.
 */
export async function runFwiForecast(args: {
  store: FireStore;
  objects: ObjectStore;
  now?: Date;
  cells?: readonly GridCell[];
}): Promise<FwiJobResult> {
  const now = args.now ?? new Date();
  const issued = localDate(now);
  const horizonEnd = addDays(issued, FWI_FORECAST_DAYS - 1);
  const cells = args.cells ?? VIETNAM_GRID;
  const byCell = new Map<string, NoonWeather[]>();
  const attributionByDay = new Map<string, string>();
  const sourceByDay = new Map<string, WeatherSource>();

  const loaded = await loadStoredNoon(args.objects, issued, horizonEnd);
  if (loaded.length === 0) {
    log("warn", "fwi_weather_missing", {
      reason: "weather_grids_missing",
      hint: "Run scripts/fwi-open-data.ts (or the fwi-open-data GitHub Action) to write weather/noon from ECMWF open data and ERA5.",
    });
    return {
      cron: CRON_FWI,
      issued,
      cells: 0,
      days: 0,
      skipped_gap: 0,
      spin_up_cells: 0,
      skipped: true,
      reason: "weather_grids_missing",
    };
  }
  for (const file of loaded) {
    attributionByDay.set(file.date, file.attribution);
    sourceByDay.set(file.date, file.source);
    for (const noon of file.cells) {
      const list = byCell.get(noon.cell_id);
      if (list) list.push(noon);
      else byCell.set(noon.cell_id, [noon]);
    }
  }

  // Forecasts are disposable projections, not checkpoints at the horizon.
  // Always restart from the latest day BEFORE this issue, including on retry.
  const states = new Map((await args.store.getFwiStates(issued)).map((state) => [state.cell_id, state]));
  const priorGrid = await args.objects.getJson(r2Keys.fwiGrid(addDays(issued, -1)));
  // Preserve the conservative startup warning until a spun-up historical
  // grid replaces the seed. A new forecast run is not evidence of spin-up.
  const priorSpinUp = priorGrid != null && typeof priorGrid === "object"
    && "spin_up" in priorGrid && priorGrid.spin_up === true;

  const daily: FwiDailyRow[] = [];
  const nextStates: FwiCellState[] = [];
  let skippedGap = 0;
  let spinUpCells = 0;
  const producedDays = new Set<string>();

  for (const cell of cells) {
    const series = (byCell.get(cell.id) ?? [])
      .filter((day) => day.date >= issued && day.date <= horizonEnd)
      .sort((a, b) => a.date.localeCompare(b.date));
    const previous = states.get(cell.id);
    // Never bridge a missing month. Restart with startup codes and flag spin-up.
    const state = previous && addDays(previous.day, 1) === issued ? previous : null;
    const todo = series;
    if (todo.length === 0) {
      skippedGap++;
      continue;
    }
    if (todo[0].date !== issued) {
      skippedGap++;
      log("warn", "fwi_gap", { cell_id: cell.id, state_day: state?.day, next: todo[0].date });
      continue;
    }
    try {
      const kind = fwiKindForSource(sourceByDay.get(todo[0].date) ?? "ecmwf_ifs");
      const gap = todo.findIndex((day,index) => day.date !== addDays(issued,index));
      if (gap > 0) skippedGap++;
      const stepped = stepCell(state, gap < 0 ? todo : todo.slice(0,gap), kind);
      if (stepped.usedStartup || priorSpinUp) spinUpCells++;
      daily.push(...stepped.rows.map((row) => ({
        ...row,
        kind: fwiKindForSource(sourceByDay.get(row.day) ?? "ecmwf_ifs"),
      })));
      if (state) nextStates.push(state);
      for (const row of stepped.rows) producedDays.add(row.day);
    } catch (error) {
      skippedGap++;
      const message = error instanceof Error ? error.message : "unknown error";
      log("warn", "fwi_cell_failed", { cell_id: cell.id, message });
    }
  }

  const updatedAt = now.toISOString();
  await args.store.saveFwi(daily, nextStates, updatedAt);

  const spinUp = spinUpCells > 0;
  for (const day of [...producedDays].sort()) {
    const rows = daily.filter((row) => row.day === day);
    const source = sourceByDay.get(day) ?? "ecmwf_ifs";
    const attribution = attributionByDay.get(day) ?? ECMWF_IFS_ATTRIBUTION;
    const file = gridFile(day, issued, rows, spinUp, attribution, source);
    await args.objects.putJson(r2Keys.fwiGrid(day), file);
    await args.objects.putJson(r2Keys.fwiForecast(issued, day), file);
    // Stored ECMWF/ERA5 inputs are source data. The cron does not rewrite them.
  }

  log("info", "fwi_forecast_done", {
    issued,
    cells: cells.length,
    days: producedDays.size,
    skipped_gap: skippedGap,
    spin_up_cells: spinUpCells,
  });
  return {
    cron: CRON_FWI,
    issued,
    cells: cells.length,
    days: producedDays.size,
    skipped_gap: skippedGap,
    spin_up_cells: spinUpCells,
    skipped: producedDays.size === 0,
    ...(producedDays.size === 0 ? { reason: "no_usable_weather" } : {}),
  };
}

async function loadStoredNoon(objects: ObjectStore, issued: string, horizonEnd: string): Promise<NoonGridFile[]> {
  const files: NoonGridFile[] = [];
  for (let day = issued; day <= horizonEnd; day = addDays(day, 1)) {
    const body = await objects.getJson(r2Keys.weatherNoon(day));
    const file = parseNoonGridFile(body);
    if (body != null && (!file || file.date !== day)) throw new Error(`invalid weather grid for ${day}`);
    if (!file) continue;
    files.push(file);
  }
  return files;
}
