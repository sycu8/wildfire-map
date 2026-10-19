import { BACKFILL_START_YEAR } from "../config.ts";
import { looksLikeFirmsCsv } from "./archive.ts";
import { datasetById, firmsAreaUrl, firmsAvailabilityUrl, sourceFromFilename, yearFromFilename } from "./catalog.ts";
import { log } from "../log.ts";

/** Country CSVs for this year and later returned HTTP 404 on 2026-10-18. */
export const COUNTRY_CSV_LAST_YEAR = 2025;

/** Area API catch-up starts the day after the last country-CSV year. */
export const CATCHUP_FROM = "2026-01-01";

/** FIRMS area DAY_RANGE maximum. */
export const CATCHUP_DAY_RANGE = 5;

/** Cap a bad Retry-After so one header cannot stall the job. */
export const RETRY_AFTER_CAP_MS = 600_000;

const SENSORS = ["VIIRS_SNPP", "VIIRS_NOAA20", "VIIRS_NOAA21", "MODIS"] as const;

/**
 * Used only when the availability CSV cannot be read. NOAA-21 standard
 * processing is not in this list: FIRMS has not published VIIRS_NOAA21_SP
 * as an area source, so a failed lookup must not request it.
 */
export const FALLBACK_AVAILABILITY: readonly ProductSpan[] = [
  { source: "VIIRS_SNPP_SP", from: "2012-01-20", to: "2099-12-31" },
  { source: "VIIRS_NOAA20_SP", from: "2018-04-01", to: "2099-12-31" },
  { source: "MODIS_SP", from: "2000-11-01", to: "2099-12-31" },
  { source: "VIIRS_SNPP_NRT", from: "2012-01-20", to: "2099-12-31" },
  { source: "VIIRS_NOAA20_NRT", from: "2018-04-01", to: "2099-12-31" },
  { source: "VIIRS_NOAA21_NRT", from: "2024-01-17", to: "2099-12-31" },
  { source: "MODIS_NRT", from: "2000-11-01", to: "2099-12-31" },
];

export interface AreaWindow {
  date: string;
  dayRange: number;
}

export interface ProductSpan {
  source: string;
  from: string;
  to: string;
}

export interface CatchupRequest {
  source: string;
  date: string;
  dayRange: number;
  filename: string;
}

export interface MissingWindow {
  source: string;
  date: string;
  day_range: number;
}

/**
 * True for a CSV written by the area API after the country file 404s.
 * Those years are after {@link COUNTRY_CSV_LAST_YEAR}. The caller clips them
 * to the OpenStreetMap province polygons (Natural Earth coast). Not GADM.
 * A 2021–2025 country CSV is already Vietnam and is not clipped again.
 */
export function isAreaSearchFallback(filename: string): boolean {
  const year = yearFromFilename(filename);
  if (year == null || year <= COUNTRY_CSV_LAST_YEAR) return false;
  return sourceFromFilename(filename) != null;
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

/**
 * FIRMS availability CSV. Header names vary; a column that mentions source,
 * and columns that mention the start and end, are enough.
 */
export function parseAvailabilityCsv(text: string): ProductSpan[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
  if (lines.length < 2) return [];
  const header = splitCsv(lines[0]).map((cell) => cell.toLowerCase());
  const sourceIdx = header.findIndex((cell) => cell.includes("source") || cell === "data_id" || cell === "product");
  const fromIdx = header.findIndex((cell) => cell.includes("min") || cell.includes("start") || cell === "from");
  const toIdx = header.findIndex((cell) => cell.includes("max") || cell.includes("end") || cell === "to");
  if (sourceIdx < 0 || fromIdx < 0 || toIdx < 0) return [];
  const spans: ProductSpan[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsv(line);
    const source = cells[sourceIdx]?.trim();
    const from = cells[fromIdx]?.trim().slice(0, 10);
    const to = cells[toIdx]?.trim().slice(0, 10);
    if (!source || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) continue;
    spans.push({ source, from, to: to < from ? from : to });
  }
  return spans;
}

/** Standard processing when it covers the day, otherwise NRT, otherwise nothing. */
export function productForDay(sensor: string, day: string, spans: readonly ProductSpan[]): string | null {
  const sp = spans.find((span) => span.source === `${sensor}_SP`);
  const nrt = spans.find((span) => span.source === `${sensor}_NRT`);
  if (sp && day >= sp.from && day <= sp.to) return sp.source;
  if (nrt && day >= nrt.from && day <= nrt.to) return nrt.source;
  return null;
}

export function alternateProduct(source: string, day: string, spans: readonly ProductSpan[]): string | null {
  const sensor = source.replace(/_(SP|NRT)$/, "");
  const other = source.endsWith("_SP") ? `${sensor}_NRT` : source.endsWith("_NRT") ? `${sensor}_SP` : null;
  if (!other) return null;
  const span = spans.find((item) => item.source === other);
  if (!span || day < span.from || day > span.to) return null;
  return other;
}

/**
 * One request per sensor per contiguous run of the same product.
 * A window that crosses the SP/NRT boundary is split. Day range stays ≤ 5.
 */
export function requestsFromAvailability(
  from: string,
  to: string,
  spans: readonly ProductSpan[],
  includeNoaa = true,
): CatchupRequest[] {
  const sensors = includeNoaa ? SENSORS : SENSORS.filter((sensor) => !sensor.includes("NOAA"));
  const requests: CatchupRequest[] = [];
  for (const sensor of sensors) {
    let cursor = from;
    while (cursor <= to) {
      const product = productForDay(sensor, cursor, spans);
      if (!product) {
        cursor = addDays(cursor, 1);
        continue;
      }
      let dayRange = 1;
      while (dayRange < CATCHUP_DAY_RANGE && addDays(cursor, dayRange) <= to) {
        if (productForDay(sensor, addDays(cursor, dayRange), spans) !== product) break;
        dayRange++;
      }
      const dataset = datasetById(product);
      if (dataset) {
        requests.push({
          source: product,
          date: cursor,
          dayRange,
          filename: dataset.filename(Number(cursor.slice(0, 4))),
        });
      }
      cursor = addDays(cursor, dayRange);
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

export interface CatchupResult {
  skipped: boolean;
  files: { name: string; text: string }[];
  missing: MissingWindow[];
}

/**
 * Download 2026-to-now area CSVs. A missing map key logs and returns no files.
 * The URL contains the key and is not logged. Product choice comes from the
 * FIRMS availability CSV, not a hard-coded NOAA-21 standard-processing name.
 */
export async function downloadAreaCatchup(args: {
  mapKey: string | undefined;
  now: Date;
  fetch: typeof fetch;
  cache: AreaCache;
  /** Default true. False keeps the 2026 catch-up on S-NPP and MODIS. */
  includeNoaa?: boolean;
  sleep?: (ms: number) => Promise<void>;
}): Promise<CatchupResult> {
  const range = catchupRange(args.now);
  if (!range) return { skipped: false, files: [], missing: [] };
  const key = args.mapKey?.trim() ?? "";
  if (!key) {
    log("warn", "firms_area_catchup_skipped", {
      reason: "missing_FIRMS_MAP_KEY",
      from: range.from,
      to: range.to,
    });
    return { skipped: true, files: [], missing: [] };
  }
  const sleep = args.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const availability = await loadAvailability(args.fetch, key, sleep);
  const requests = requestsFromAvailability(range.from, range.to, availability.spans, args.includeNoaa !== false);
  const byFile = new Map<string, string[]>();
  const missing: MissingWindow[] = [];
  for (const request of requests) {
    try {
      const cached = await args.cache.read(request.source, request.date);
      const saved = cached && looksLikeFirmsCsv(cached)
        ? { text: cached, source: request.source }
        : await fetchWindow(args.fetch, key, request, availability.spans, sleep);
      if (!saved) {
        missing.push({ source: request.source, date: request.date, day_range: request.dayRange });
        continue;
      }
      if (!(cached && looksLikeFirmsCsv(cached))) await args.cache.write(saved.source, request.date, saved.text);
      const filename = datasetById(saved.source)?.filename(Number(request.date.slice(0, 4))) ?? request.filename;
      const list = byFile.get(filename);
      if (list) list.push(saved.text);
      else byFile.set(filename, [saved.text]);
    } catch (error) {
      missing.push({ source: request.source, date: request.date, day_range: request.dayRange });
      log("warn", "firms_area_failed", {
        source: request.source,
        date: request.date,
        day_range: request.dayRange,
        message: error instanceof Error ? error.message : "network error",
      });
    }
  }
  const files = [...byFile.entries()].map(([name, parts]) => ({ name, text: mergeFirmsCsv(parts) }));
  return { skipped: false, files, missing };
}

/** Seconds or an HTTP-date. Null when the header is absent or not a delay. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (header == null) return null;
  const trimmed = header.trim();
  if (trimmed === "") return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.min(RETRY_AFTER_CAP_MS, Math.max(0, Number(trimmed) * 1000));
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.min(RETRY_AFTER_CAP_MS, Math.max(0, date - now));
}

async function loadAvailability(
  fetchImpl: typeof fetch,
  mapKey: string,
  sleep: (ms: number) => Promise<void>,
): Promise<{ spans: readonly ProductSpan[]; fromApi: boolean }> {
  try {
    await sleep(300);
    const response = await fetchImpl(firmsAvailabilityUrl(mapKey), { headers: { accept: "text/csv" } });
    if (!response.ok) {
      log("warn", "firms_availability_failed", { status: response.status, fallback: true });
      return { spans: FALLBACK_AVAILABILITY, fromApi: false };
    }
    const text = await response.text();
    const spans = parseAvailabilityCsv(text);
    if (spans.length === 0) {
      log("warn", "firms_availability_unparsed", { fallback: true });
      return { spans: FALLBACK_AVAILABILITY, fromApi: false };
    }
    log("info", "firms_availability_loaded", { products: spans.length });
    return { spans, fromApi: true };
  } catch (error) {
    log("warn", "firms_availability_failed", {
      fallback: true,
      message: error instanceof Error ? error.message : "network error",
    });
    return { spans: FALLBACK_AVAILABILITY, fromApi: false };
  }
}

async function fetchWindow(
  fetchImpl: typeof fetch,
  mapKey: string,
  request: CatchupRequest,
  spans: readonly ProductSpan[],
  sleep: (ms: number) => Promise<void>,
): Promise<{ text: string; source: string } | null> {
  const tried = new Set<string>();
  let source = request.source;
  for (let attempt = 0; attempt < 4; attempt++) {
    tried.add(source);
    const response = await fetchImpl(firmsAreaUrl(mapKey, source, request.dayRange, request.date), {
      headers: { accept: "text/csv" },
    });
    if (response.status === 429 || response.status === 503 || response.status === 504) {
      const delay = retryAfterMs(response.headers.get("retry-after")) ?? 2_000 * (attempt + 1);
      log("warn", "firms_area_retry", { source, date: request.date, status: response.status, delay_ms: delay });
      await sleep(delay);
      continue;
    }
    if (!response.ok) {
      const twin = twinFor(source, request, spans, tried);
      if (twin) {
        log("warn", "firms_area_fallback", { source, date: request.date, status: response.status, fallback: twin });
        source = twin;
        attempt = -1;
        continue;
      }
      log("warn", "firms_area_failed", { source, date: request.date, status: response.status });
      return null;
    }
    const text = await response.text();
    if (!looksLikeFirmsCsv(text)) {
      const twin = twinFor(source, request, spans, tried);
      if (twin) {
        log("warn", "firms_area_not_csv", { source, date: request.date, fallback: twin });
        source = twin;
        attempt = -1;
        continue;
      }
      log("warn", "firms_area_not_csv", { source, date: request.date });
      return null;
    }
    log("info", "firms_area_saved", { source, date: request.date, day_range: request.dayRange });
    return { text, source };
  }
  log("warn", "firms_area_failed", { source, date: request.date, status: 429 });
  return null;
}

function twinFor(
  source: string,
  request: CatchupRequest,
  spans: readonly ProductSpan[],
  tried: ReadonlySet<string>,
): string | null {
  const last = addDays(request.date, request.dayRange - 1);
  for (let day = request.date; day <= last; day = addDays(day, 1)) {
    const twin = alternateProduct(source, day, spans);
    if (twin && !tried.has(twin)) return twin;
  }
  return null;
}

function splitCsv(line: string): string[] {
  return line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
}

function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}
