import { FWI_SPIN_UP_DAYS } from "../config.ts";
import type { FwiCellState, FwiDailyRow, FwiKind, NoonWeather } from "../types.ts";
import { classifyFwi } from "./classes.ts";
import { FWI_INITIAL, nextFwi } from "./fwi.ts";

export interface StepResult {
  state: FwiCellState;
  rows: FwiDailyRow[];
  /** True when the run started from Canadian spring startup codes. */
  usedStartup: boolean;
}

/**
 * Advance one cell through a contiguous sequence of local noons.
 * `days` must be sorted, unique, and have no calendar gaps. The first day
 * must be the day after `state.day`, unless there is no state yet.
 */
export function stepCell(
  state: FwiCellState | null,
  days: readonly NoonWeather[],
  kind: FwiKind,
): StepResult {
  if (days.length === 0) {
    if (!state) throw new Error("no weather and no previous FWI state");
    return { state, rows: [], usedStartup: false };
  }
  const ordered = days.slice().sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 1; i < ordered.length; i++) {
    if (addDays(ordered[i - 1].date, 1) !== ordered[i].date) {
      throw new Error(`FWI day gap between ${ordered[i - 1].date} and ${ordered[i].date}`);
    }
  }
  const usedStartup = state == null;
  if (state && ordered[0].date !== addDays(state.day, 1)) {
    throw new Error(`FWI day gap between state ${state.day} and ${ordered[0].date}`);
  }
  let codes = state
    ? { ffmc: state.ffmc, dmc: state.dmc, dc: state.dc }
    : { ...FWI_INITIAL };
  const anchor = ordered[0];
  const rows: FwiDailyRow[] = [];
  let current: FwiCellState | null = state;
  for (const day of ordered) {
    if (day.cell_id !== anchor.cell_id) {
      throw new Error(`mixed cells in one step: ${anchor.cell_id} and ${day.cell_id}`);
    }
    const month = Number(day.date.slice(5, 7));
    const next = nextFwi(codes, {
      tempC: day.temp_c,
      rhPct: day.rh_pct,
      windKmh: day.wind_kmh,
      precipMm: day.precip_mm,
      month,
      lat: day.lat,
    });
    codes = next;
    current = {
      cell_id: day.cell_id,
      lat: day.lat,
      lon: day.lon,
      day: day.date,
      temp_c: day.temp_c,
      rh_pct: day.rh_pct,
      wind_kmh: day.wind_kmh,
      precip_mm: day.precip_mm,
      ...next,
      class: classifyFwi(next.fwi),
    };
    rows.push({ ...current, kind });
  }
  if (!current) throw new Error("FWI step produced no state");
  return { state: current, rows, usedStartup };
}

/** A grid day is still inside the startup spin-up window. */
export function isSpinUp(usedStartup: boolean, daysFromStart: number): boolean {
  return usedStartup && daysFromStart < FWI_SPIN_UP_DAYS;
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const utc = Date.UTC(year, month - 1, day + days);
  return new Date(utc).toISOString().slice(0, 10);
}

export function daysBetween(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T00:00:00Z`);
  const end = Date.parse(`${endIso}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}
