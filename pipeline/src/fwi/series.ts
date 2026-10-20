import { FWI_SPIN_UP_DAYS } from "../config.ts";
import type { FwiCellState, FwiDailyRow, FwiKind, NoonWeather } from "../types.ts";
import { classifyFwi } from "./classes.ts";
import { FWI_INITIAL, nextFwi } from "./fwi.ts";

export interface StepResult {
  state: FwiCellState;
  rows: FwiDailyRow[];
  /** True when the run started from Canadian spring startup codes. */
  usedStartup: boolean;
  /**
   * Calendar days skipped inside this series. Codes were carried forward
   * across each of them.
   */
  carriedGaps: number;
}

/**
 * Advance one cell through local noons.
 *
 * Days must be unique. A missing calendar day does not fail the run and does
 * not restart the cell. FFMC, DMC, and DC stay at the last computed values:
 * the gap is not a drying day and not a wetting day, and the next observed
 * noon is one ordinary daily step, not a step multiplied by the length of
 * the gap. No row is written for the missing day.
 *
 * A stored state must still be the calendar day before the first noon. The
 * forecast job skips a cell that is more than one day behind rather than
 * filling that gap with forecast weather.
 */
export function stepCell(
  state: FwiCellState | null,
  days: readonly NoonWeather[],
  kind: FwiKind,
): StepResult {
  if (days.length === 0) {
    if (!state) throw new Error("no weather and no previous FWI state");
    return { state, rows: [], usedStartup: false, carriedGaps: 0 };
  }
  const ordered = days.slice().sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i].date === ordered[i - 1].date) {
      throw new Error(`duplicate FWI day ${ordered[i].date}`);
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
  let carriedGaps = 0;
  for (const day of ordered) {
    if (day.cell_id !== anchor.cell_id) {
      throw new Error(`mixed cells in one step: ${anchor.cell_id} and ${day.cell_id}`);
    }
    if (current && day.date !== addDays(current.day, 1)) {
      carriedGaps += daysBetween(current.day, day.date) - 1;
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
  return { state: current, rows, usedStartup, carriedGaps };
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
