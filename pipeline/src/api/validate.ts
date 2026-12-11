import {
  API_DEFAULT_LIMIT,
  API_MAX_LIMIT,
  API_MAX_RANGE_DAYS,
  API_MAX_STATS_RANGE_DAYS,
  HEAT_CELLS,
  HEAT_DEFAULT_CELL,
} from "../config.ts";

export interface BBoxQuery {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export interface FireQuery {
  from: string;
  to: string;
  bbox: BBoxQuery | null;
  limit: number;
}

export interface DateWindow {
  from: string;
  to: string;
}

export type QueryError = { error: string; param: string };

export function parseFireQuery(params: URLSearchParams): { ok: true; query: FireQuery } | { ok: false; error: QueryError } {
  const dates = parseDateWindow(params, API_MAX_STATS_RANGE_DAYS);
  if (!dates.ok) return dates;
  const bbox = parseBBox(params.get("bbox"));
  if (!bbox.ok) return { ok: false, error: bbox.error };
  const limit = parseLimit(params.get("limit"));
  if (!limit.ok) return { ok: false, error: limit.error };
  return { ok: true, query: { ...dates.window, bbox: bbox.bbox, limit: limit.limit } };
}

export function parseStatsQuery(params: URLSearchParams): { ok: true; window: DateWindow } | { ok: false; error: QueryError } {
  return parseDateWindow(params, API_MAX_STATS_RANGE_DAYS);
}

export function parseHeatQuery(
  params: URLSearchParams,
): { ok: true; window: DateWindow; bbox: BBoxQuery | null; cell: number } | { ok: false; error: QueryError } {
  const dates = parseDateWindow(params, API_MAX_STATS_RANGE_DAYS);
  if (!dates.ok) return dates;
  const bbox = parseBBox(params.get("bbox"));
  if (!bbox.ok) return { ok: false, error: bbox.error };
  const cell = parseCell(params.get("cell"));
  if (!cell.ok) return { ok: false, error: cell.error };
  return { ok: true, window: dates.window, bbox: bbox.bbox, cell: cell.cell };
}

export function parseCell(value: string | null): { ok: true; cell: number } | { ok: false; error: QueryError } {
  if (value == null || value.trim() === "") return { ok: true, cell: HEAT_DEFAULT_CELL };
  const cell = Number(value.trim());
  if (!HEAT_CELLS.some((allowed) => allowed === cell)) return { ok: false, error: { error: "invalid_cell", param: "cell" } };
  return { ok: true, cell };
}

export function parseDateWindow(
  params: URLSearchParams,
  maxDays = API_MAX_RANGE_DAYS,
): { ok: true; window: DateWindow } | { ok: false; error: QueryError } {
  const from = params.get("from");
  const to = params.get("to");
  if (from == null || from === "") return { ok: false, error: { error: "invalid_date", param: "from" } };
  if (to == null || to === "") return { ok: false, error: { error: "invalid_date", param: "to" } };
  if (!isIsoDate(from)) return { ok: false, error: { error: "invalid_date", param: "from" } };
  if (!isIsoDate(to)) return { ok: false, error: { error: "invalid_date", param: "to" } };
  const span = dateSpanDays(from, to);
  if (span < 0) return { ok: false, error: { error: "invalid_range", param: "from" } };
  if (span > maxDays) return { ok: false, error: { error: "invalid_range", param: "to" } };
  return { ok: true, window: { from, to } };
}

export function parseBBox(value: string | null): { ok: true; bbox: BBoxQuery | null } | { ok: false; error: QueryError } {
  if (value == null || value.trim() === "") return { ok: true, bbox: null };
  const parts = value.split(",").map((part) => part.trim());
  if (parts.length !== 4) return { ok: false, error: { error: "invalid_bbox", param: "bbox" } };
  const nums = parts.map((part) => Number(part));
  if (nums.some((num) => !Number.isFinite(num))) return { ok: false, error: { error: "invalid_bbox", param: "bbox" } };
  const [minLon, minLat, maxLon, maxLat] = nums;
  if (!(minLon < maxLon && minLat < maxLat)) return { ok: false, error: { error: "invalid_bbox", param: "bbox" } };
  if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
    return { ok: false, error: { error: "invalid_bbox", param: "bbox" } };
  }
  return { ok: true, bbox: { minLon, minLat, maxLon, maxLat } };
}

export function parseLimit(value: string | null): { ok: true; limit: number } | { ok: false; error: QueryError } {
  if (value == null || value.trim() === "") return { ok: true, limit: API_DEFAULT_LIMIT };
  if (!/^\d+$/.test(value.trim())) return { ok: false, error: { error: "invalid_limit", param: "limit" } };
  const limit = Number(value);
  if (limit < 1 || limit > API_MAX_LIMIT) return { ok: false, error: { error: "invalid_limit", param: "limit" } };
  return { ok: true, limit };
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 2000 || year > 2100) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function dateSpanDays(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function yearsBefore(day: string, years: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year - years, month - 1, date));
  return next.toISOString().slice(0, 10);
}

export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Inclusive `from` / exclusive day after `to`, as ISO timestamps. */
export function windowBounds(from: string, to: string): { start: string; end: string } {
  return { start: `${from}T00:00:00Z`, end: `${addDays(to, 1)}T00:00:00Z` };
}
