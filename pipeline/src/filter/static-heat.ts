import { STATIC_BURN_MAX_SHARE, STATIC_CELL_SCALE, STATIC_MIN_DAYS, STATIC_MIN_YEARS } from "../config.ts";
import cells from "./static-cells.json";

const STATIC_CELLS = new Set<string>(cells);

/** Same ~375 m key the SQL batches use. Positive coordinates only. */
export function staticCell(lat: number, lon: number): string {
  return `${Math.round(lat * STATIC_CELL_SCALE)}:${Math.round(lon * STATIC_CELL_SCALE)}`;
}

export function isStaticCell(lat: number, lon: number): boolean {
  return STATIC_CELLS.has(staticCell(lat, lon));
}

export interface StaticDay {
  lat: number;
  lon: number;
  /** `YYYY-MM-DD` or `YYYYMMDD`. */
  day: string;
}

/**
 * Cells that repeat like a kiln: enough distinct days, enough years, and not
 * the February–April burn season. Built from every detection, including rows
 * that already have a filter reason, so a plant is not hidden by its own mask.
 */
export function qualifyingStaticCells(points: readonly StaticDay[]): Set<string> {
  const grouped = new Map<string, Map<string, boolean>>();
  for (const point of points) {
    const parsed = parseDay(point.day);
    if (!parsed) continue;
    const key = staticCell(point.lat, point.lon);
    let days = grouped.get(key);
    if (!days) {
      days = new Map();
      grouped.set(key, days);
    }
    const previous = days.get(parsed.day);
    days.set(parsed.day, previous === true || parsed.burn);
  }
  const qualified = new Set<string>();
  for (const [key, days] of grouped) {
    if (days.size < STATIC_MIN_DAYS) continue;
    const years = new Set<string>();
    let burn = 0;
    for (const [day, isBurn] of days) {
      years.add(day.slice(0, 4));
      if (isBurn) burn += 1;
    }
    if (years.size < STATIC_MIN_YEARS) continue;
    if (burn / days.size > STATIC_BURN_MAX_SHARE) continue;
    qualified.add(key);
  }
  return qualified;
}

function parseDay(value: string): { day: string; burn: boolean } | null {
  const digits = value.replaceAll("-", "");
  if (!/^\d{8}/.test(digits)) return null;
  const month = Number(digits.slice(4, 6));
  if (month < 1 || month > 12) return null;
  return { day: `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`, burn: month >= 2 && month <= 4 };
}
