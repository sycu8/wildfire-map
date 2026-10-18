import { BACKFILL_START_YEAR } from "../config.ts";
import { looksLikeFirmsCsv } from "./archive.ts";
import { datasetById, firmsAreaUrl } from "./catalog.ts";
import { log } from "../log.ts";

/** Country CSVs for this year and later returned HTTP 404 on 2026-10-18. */
export const COUNTRY_CSV_LAST_YEAR = 2025;

/** Area API catch-up starts the day after the last country-CSV year. */
export const CATCHUP_FROM = "2026-01-01";

/** FIRMS area DAY_RANGE maximum. */
export const CATCHUP_DAY_RANGE = 5;

/** Recent windows also request NRT. Older windows use standard processing. */
export const NRT_OVERLAP_DAYS = 60;

const SP_SOURCES = ["VIIRS_SNPP_SP", "VIIRS_NOAA20_SP", "VIIRS_NOAA21_SP", "MODIS_SP"] as const;

const NRT_TWIN: Record<string, string> = {
  VIIRS_SNPP_SP: "VIIRS_SNPP_NRT",
  VIIRS_NOAA20_SP: "VIIRS_NOAA20_NRT",
  VIIRS_NOAA21_SP: "VIIRS_NOAA21_NRT",
  MODIS_SP: "MODIS_NRT",
};

export interface AreaWindow {
  date: string;
  dayRange: number;
}

export interface CatchupRequest {
  source: string;
  date: string;
  dayRange: number;
  filename: string;
}

/** Years whose public country CSV is requested, and years that are left to the area API. */
export function countryArchiveYears(now: Date): { years: number[]; skipped: number[] } {
  const end = now.getUTCFullYear();
  const years: number[] = [];
  const skipped: number[] = [];
  for (let year = BACKFILL_START_YEAR; year <= end; year++) {
    if (year > COUNTRY_CSV_LAST_YEAR) skipped.push(year);
    else years.push(year);
  }
  return { years, skipped };
}

export function catchupRange(now: Date): { from: string; to: string } | null {
  const to = now.toISOString().slice(0, 10);
  if (to < CATCHUP_FROM) return null;
  return { from: CATCHUP_FROM, to };
}

/** Inclusive windows of at most 5 days, covering `from` through `to`. */
export function areaWindows(from: string, to: string, maxDays = CATCHUP_DAY_RANGE): AreaWindow[] {
  if (to < from) return [];
  const windows: AreaWindow[] = [];
  let cursor = from;
  while (cursor <= to) {
    let dayRange = 1;
    while (dayRange < maxDays && addDays(cursor, dayRange) <= to) dayRange++;
    windows.push({ date: cursor, dayRange });
    cursor = addDays(cursor, dayRange);
  }
  return windows;
}

export function sourcesForWindow(date: string, today: string): string[] {
  const sources: string[] = [...SP_SOURCES];
  if (daysBetween(date, today) <= NRT_OVERLAP_DAYS) {
    sources.push(...SP_SOURCES.map((source) => NRT_TWIN[source]));
  }
  return sources;
}

export function catchupRequests(now: Date): CatchupRequest[] {
  const range = catchupRange(now);
  if (!range) return [];
  const today = range.to;
  const requests: CatchupRequest[] = [];
  for (const window of areaWindows(range.from, range.to)) {
    for (const source of sourcesForWindow(window.date, today)) {
      const dataset = datasetById(source);
      if (!dataset) continue;
      requests.push({
        source,
        date: window.date,
        dayRange: window.dayRange,
        filename: dataset.filename(Number(window.date.slice(0, 4))),
      });
    }
  }
  return requests;
}

export function mergeFirmsCsv(parts: readonly string[]): string {
  let header = "";
  const rows: string[] = [];
  for (const part of parts) {
    const lines = part.split(/\r?\n/).filter((line) => line.trim() !== "");
    if (lines.length === 0) continue;
    const hasHeader = lines[0].toLowerCase().includes("latitude");
    if (!header && hasHeader) header = lines[0];
    rows.push(...(hasHeader ? lines.slice(1) : lines));
  }
  if (!header) return "";
  return rows.length === 0 ? `${header}\n` : `${header}\n${rows.join("\n")}\n`;
}

export interface AreaCache {
  read(source: string, date: string): Promise<string | null>;
  write(source: string, date: string, body: string): Promise<void>;
}

/**
 * Download 2026-to-now area CSVs. A missing map key logs and returns no files.
 * The URL contains the key and is not logged.
 */
export async function downloadAreaCatchup(args: {
  mapKey: string | undefined;
  now: Date;
  fetch: typeof fetch;
  cache: AreaCache;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ skipped: boolean; files: { name: string; text: string }[] }> {
  const range = catchupRange(args.now);
  if (!range) return { skipped: false, files: [] };
  const key = args.mapKey?.trim() ?? "";
  if (!key) {
    log("warn", "firms_area_catchup_skipped", {
      reason: "missing_FIRMS_MAP_KEY",
      from: range.from,
      to: range.to,
    });
    return { skipped: true, files: [] };
  }
  const sleep = args.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const byFile = new Map<string, string[]>();
  for (const request of catchupRequests(args.now)) {
    const cached = await args.cache.read(request.source, request.date);
    const saved = cached && looksLikeFirmsCsv(cached)
      ? { text: cached, source: request.source }
      : await fetchWindow(args.fetch, key, request, sleep);
    if (!saved) continue;
    if (!(cached && looksLikeFirmsCsv(cached))) await args.cache.write(request.source, request.date, saved.text);
    const filename = datasetById(saved.source)?.filename(Number(request.date.slice(0, 4))) ?? request.filename;
    const list = byFile.get(filename);
    if (list) list.push(saved.text);
    else byFile.set(filename, [saved.text]);
  }
  const files = [...byFile.entries()].map(([name, parts]) => ({ name, text: mergeFirmsCsv(parts) }));
  return { skipped: false, files };
}

async function fetchWindow(
  fetchImpl: typeof fetch,
  mapKey: string,
  request: CatchupRequest,
  sleep: (ms: number) => Promise<void>,
): Promise<{ text: string; source: string } | null> {
  const tried = new Set<string>();
  let source = request.source;
  for (let attempt = 0; attempt < 4; attempt++) {
    tried.add(source);
    await sleep(attempt === 0 ? 300 : 2_000 * attempt);
    const url = firmsAreaUrl(mapKey, source, request.dayRange, request.date);
    const response = await fetchImpl(url, { headers: { accept: "text/csv" } });
    if (response.status === 429 || response.status === 503 || response.status === 504) {
      log("warn", "firms_area_retry", { source, date: request.date, status: response.status });
      continue;
    }
    if (!response.ok) {
      const twin = NRT_TWIN[source];
      if (response.status === 404 && twin && !tried.has(twin)) {
        log("warn", "firms_area_sp_missing", { source, date: request.date, fallback: twin });
        source = twin;
        attempt = -1;
        continue;
      }
      log("warn", "firms_area_failed", { source, date: request.date, status: response.status });
      return null;
    }
    const text = await response.text();
    if (!looksLikeFirmsCsv(text)) {
      log("warn", "firms_area_not_csv", { source, date: request.date });
      return null;
    }
    log("info", "firms_area_saved", { source, date: request.date, day_range: request.dayRange });
    return { text, source };
  }
  log("warn", "firms_area_failed", { source, date: request.date, status: 429 });
  return null;
}

function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

function daysBetween(start: string, end: string): number {
  const from = Date.parse(`${start}T00:00:00Z`);
  const to = Date.parse(`${end}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}
