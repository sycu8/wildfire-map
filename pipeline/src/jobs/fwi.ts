import {
  CRON_FWI,
  FWI_FORECAST_DAYS,
  LOCAL_UTC_OFFSET_HOURS,
  OPEN_METEO_ATTRIBUTION,
  OPEN_METEO_BATCH_SIZE,
} from "../config.ts";
import { r2Keys } from "../export/keys.ts";
import { addDays, stepCell } from "../fwi/series.ts";
import { log } from "../log.ts";
import type { FireStore, ObjectStore } from "../store/types.ts";
import type { FwiCellState, FwiDailyRow, GridCell, NoonWeather } from "../types.ts";
import { VIETNAM_GRID } from "../weather/grid.ts";
import { chunkCells, fetchOpenMeteo, forecastUrl, noonSeriesFromHourly } from "../weather/openmeteo.ts";

export interface FwiGridFile {
  schema: "vn-wildfire-fwi-grid-v1";
  day: string;
  issued: string;
  kind: "forecast" | "era5";
  resolution_deg: 0.25;
  timezone: "Asia/Ho_Chi_Minh";
  /** Open-Meteo CC BY 4.0. Present on every exported FWI grid. */
  attribution: string;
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

export function gridFile(day: string, issued: string, rows: readonly FwiDailyRow[], spinUp: boolean): FwiGridFile {
  return {
    schema: "vn-wildfire-fwi-grid-v1",
    day,
    issued,
    kind: rows[0]?.kind ?? "forecast",
    resolution_deg: 0.25,
    timezone: "Asia/Ho_Chi_Minh",
    attribution: OPEN_METEO_ATTRIBUTION,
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
 * Daily 7-day FWI. One Open-Meteo forecast batch per 40 land cells.
 * Cells whose stored state is more than one day behind are skipped: filling
 * that gap needs the ERA5 history script, not the forecast model.
 * A cell with no state is stepped from the Canadian startup codes and flagged
 * spin_up so the map can hide it until the history run lands.
 */
export async function runFwiForecast(args: {
  store: FireStore;
  objects: ObjectStore;
  fetch: typeof fetch;
  now?: Date;
  cells?: readonly GridCell[];
  /** Default false. The cron passes true only when OPEN_METEO_ENABLED is on. */
  enabled?: boolean;
}): Promise<FwiJobResult> {
  const now = args.now ?? new Date();
  const issued = localDate(now);
  if (!args.enabled) {
    log("warn", "open_meteo_skipped", { reason: "OPEN_METEO_ENABLED" });
    return {
      cron: CRON_FWI,
      issued,
      cells: 0,
      days: 0,
      skipped_gap: 0,
      spin_up_cells: 0,
      skipped: true,
      reason: "OPEN_METEO_ENABLED",
    };
  }
  const horizonEnd = addDays(issued, FWI_FORECAST_DAYS - 1);
  const cells = args.cells ?? VIETNAM_GRID;
  const states = new Map((await args.store.getFwiStates()).map((state) => [state.cell_id, state]));
  const byCell = new Map<string, NoonWeather[]>();

  for (const group of chunkCells(cells, OPEN_METEO_BATCH_SIZE)) {
    const url = forecastUrl(group, FWI_FORECAST_DAYS, 1);
    const locations = await fetchOpenMeteo(args.fetch, url);
    for (const location of locations) {
      for (const noon of noonSeriesFromHourly(location)) {
        const list = byCell.get(noon.cell_id);
        if (list) list.push(noon);
        else byCell.set(noon.cell_id, [noon]);
      }
    }
  }

  const daily: FwiDailyRow[] = [];
  const nextStates: FwiCellState[] = [];
  let skippedGap = 0;
  let spinUpCells = 0;
  const producedDays = new Set<string>();

  for (const cell of cells) {
    const series = (byCell.get(cell.id) ?? [])
      .filter((day) => day.date >= issued && day.date <= horizonEnd)
      .sort((a, b) => a.date.localeCompare(b.date));
    const state = states.get(cell.id) ?? null;
    const todo = state ? series.filter((day) => day.date > state.day) : series;
    if (todo.length === 0) continue;
    if (state && todo[0].date !== addDays(state.day, 1)) {
      skippedGap++;
      log("warn", "fwi_gap", { cell_id: cell.id, state_day: state.day, next: todo[0].date });
      continue;
    }
    try {
      const stepped = stepCell(state, todo, "forecast");
      if (stepped.usedStartup) spinUpCells++;
      daily.push(...stepped.rows);
      nextStates.push(stepped.state);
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
    const file = gridFile(day, issued, rows, spinUp);
    await args.objects.putJson(r2Keys.fwiGrid(day), file);
    await args.objects.putJson(r2Keys.fwiForecast(issued, day), file);
    await args.objects.putJson(r2Keys.weatherNoon(day), {
      date: day,
      timezone: "Asia/Ho_Chi_Minh",
      attribution: OPEN_METEO_ATTRIBUTION,
      cells: rows.map((row) => ({
        cell_id: row.cell_id,
        lat: row.lat,
        lon: row.lon,
        temp_c: row.temp_c,
        rh_pct: row.rh_pct,
        wind_kmh: row.wind_kmh,
        precip_mm: row.precip_mm,
      })),
    });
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
    skipped: false,
  };
}
