import { assignProvinceCodes, provinceCodeAt, type ProvinceIndex } from "./admin/provinces.ts";
import { REMOTE_BACKFILL_INGESTED_AT } from "./backfill/remote.ts";
import { CLUSTER } from "./config.ts";
import { clusterDetections } from "./cluster/cluster.ts";
import { dailyStats } from "./cluster/stats.ts";
import { eventsToGeoJson, eventDetailGeoJson } from "./export/geojson.ts";
import { r2Keys } from "./export/keys.ts";
import { detectionTiles } from "./export/tiles.ts";
import { backfillSqlFiles, fwiDailyInsertSql, fwiStateInsertSql, type SqlFile } from "./export/sql.ts";
import { isAreaSearchFallback } from "./firms/catchup.ts";
import { sourceFromFilename } from "./firms/catalog.ts";
import { parseFirmsCsv } from "./firms/parse.ts";
import type { Detection, EventDailyStat, FireEvent, FwiCellState, FwiDailyRow, NoonWeather } from "./types.ts";
import { stepCell } from "./fwi/series.ts";
import { isSpinUp } from "./fwi/series.ts";
import { gridFile } from "./jobs/fwi.ts";
import { attributionForSource, noonGridFile, type WeatherSource } from "./weather/opendata.ts";

function rankSource(filename: string): number {
  const source = sourceFromFilename(filename) ?? "";
  return source.includes("NRT") ? 1 : 0;
}

/** Standard processing before NRT, then filename. Matches the remote stream. */
export function compareBackfillFiles(left: string, right: string): number {
  return rankSource(left) - rankSource(right) || left.localeCompare(right);
}

/**
 * Midnight UTC on the newest acquisition day in the input.
 * This is the data's date, not the clock time of the process that wrote the file.
 */
export function snapshotAsOf(acqDatetimes: Iterable<string>): string {
  let latest = "";
  for (const value of acqDatetimes) {
    if (value > latest) latest = value;
  }
  const day = latest.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T00:00:00.000Z` : "1970-01-01T00:00:00.000Z";
}

export interface NamedCsv {
  name: string;
  text: string;
}

export interface BackfillSummary {
  files: {
    name: string;
    source: string;
    kept: number;
    droppedNonVegetation: number;
    /** Area-search rows outside the Vietnam polygon. Country CSVs do not use this. */
    droppedOutsideVietnam: number;
    duplicates: number;
    rejected: number;
  }[];
  detections: number;
  events: number;
  skippedFiles: string[];
}

export interface OutputFile {
  relativePath: string;
  contents: string;
}

export function buildBackfill(
  inputs: readonly NamedCsv[],
  options: {
    ingestedAt?: string;
    vegetationOnly?: boolean;
    rowsPerStatement?: number;
    statementsPerFile?: number;
    /** Default true: S-NPP, NOAA-20, NOAA-21, and MODIS. */
    includeNoaa?: boolean;
    /** When set, point-in-polygon writes a province code onto detections and events. */
    provinces?: ProvinceIndex;
    /** "none" skips SQL and R2 text. The default writes both. */
    outputs?: "all" | "none";
    /**
     * When true, the final swap deletes live events that are not in this load.
     * Default false so a remote re-run keeps cron rows outside the file.
     */
    resetEvents?: boolean;
  } = {},
): { files: OutputFile[]; summary: BackfillSummary; detections: Detection[]; events: FireEvent[] } {
  // A clock stamp changes every chunk hash, so a second identical run never skips.
  const ingestedAt = options.ingestedAt ?? REMOTE_BACKFILL_INGESTED_AT;
  const summary: BackfillSummary = { files: [], detections: 0, events: 0, skippedFiles: [] };
  const detections: Detection[] = [];
  const seen = new Set<string>();
  // Standard processing is parsed first. The same detection id from NRT is dropped.
  const ordered = [...inputs].sort((left, right) => compareBackfillFiles(left.name, right.name));
  for (const input of ordered) {
    const source = sourceFromFilename(input.name);
    if (!source) {
      summary.skippedFiles.push(input.name);
      continue;
    }
    if (options.includeNoaa === false && source.includes("NOAA")) {
      summary.skippedFiles.push(input.name);
      continue;
    }
    const parsed = parseFirmsCsv(input.text, source, { vegetationOnly: options.vegetationOnly ?? true });
    const clip = Boolean(options.provinces) && isAreaSearchFallback(input.name);
    let kept = 0;
    let duplicates = parsed.duplicates;
    let droppedOutsideVietnam = 0;
    for (const detection of parsed.detections) {
      if (seen.has(detection.id)) {
        duplicates++;
        continue;
      }
      if (clip && options.provinces) {
        detection.province = provinceCodeAt(options.provinces, detection.lon, detection.lat);
        if (detection.province == null) {
          droppedOutsideVietnam++;
          continue;
        }
      }
      seen.add(detection.id);
      detections.push(detection);
      kept++;
    }
    summary.files.push({
      name: input.name,
      source,
      kept,
      droppedNonVegetation: parsed.droppedNonVegetation,
      droppedOutsideVietnam,
      duplicates,
      rejected: parsed.rejected.length,
    });
  }
  const clustered = clusterDetections(detections);
  if (options.provinces) assignProvinceCodes(detections, clustered.events, options.provinces);
  const byId = new Map(detections.map((detection) => [detection.id, detection]));
  const daily: EventDailyStat[] = [];
  for (const event of clustered.events) {
    const members = event.detection_ids.map((id) => byId.get(id)).filter((row): row is Detection => row != null);
    const counted = options.provinces ? members.filter((member) => member.province != null) : members;
    daily.push(...dailyStats(event, counted));
  }
  summary.detections = detections.length;
  summary.events = clustered.events.length;
  if (options.outputs === "none") return { files: [], summary, detections, events: clustered.events };

  const sql = backfillSqlFiles({
    detections,
    events: clustered.events,
    daily,
    ingestedAt,
    rowsPerStatement: options.rowsPerStatement,
    statementsPerFile: options.statementsPerFile,
    resetEvents: options.resetEvents,
  });
  const files: OutputFile[] = sql.map(toOutput);
  const eventIdByDetection = new Map<string, string>();
  for (const event of clustered.events) {
    for (const id of event.detection_ids) eventIdByDetection.set(id, event.id);
  }
  const years = new Set(detections.map((detection) => Number(detection.acq_datetime_utc.slice(0, 4))));
  for (const year of [...years].sort()) {
    const yearEvents = clustered.events.filter(
      (event) => event.start < `${year + 1}-01-01T00:00:00Z` && event.end >= `${year}-01-01T00:00:00Z`,
    );
    files.push(jsonFile(r2Keys.yearEvents(year), eventsToGeoJson(yearEvents)));
    const yearDetections = detections.filter((detection) => detection.acq_datetime_utc.startsWith(String(year)));
    for (const tile of detectionTiles(year, yearDetections, eventIdByDetection)) {
      files.push(jsonFile(tile.key, tile.body));
    }
  }
  for (const event of clustered.events) {
    const members = event.detection_ids.map((id) => byId.get(id)).filter((row): row is Detection => row != null);
    files.push(jsonFile(r2Keys.event(event.id), eventDetailGeoJson(event, members)));
  }
  files.push(
    jsonFile("fires/manifest.json", {
      mode: "backfill",
      generated_at: ingestedAt,
      cluster: CLUSTER,
      ...summary,
    }),
  );
  return { files, summary, detections, events: clustered.events };
}

export interface HistoryDay {
  date: string;
  cells: NoonWeather[];
  /** ECMWF or ERA5 id copied onto the grid and noon files. */
  source?: WeatherSource;
}

/**
 * Step a prepared noon series (ERA5 history, or an ECMWF forecast grid) and
 * emit D1 SQL plus R2 grid JSON. This function does not touch the network.
 *
 * Every grid and noon file carries `source`. When `issued` is set, each day
 * is also written to `fwi/forecast/{issued}/{day}.json`, which is the first
 * key GET /api/fwi reads for that local date.
 */
export function buildFwiHistory(
  days: readonly HistoryDay[],
  options: { updatedAt?: string; kind?: "era5" | "forecast"; issued?: string } = {},
): { files: OutputFile[]; states: FwiCellState[]; carriedGaps: number } {
  const updatedAt = options.updatedAt ?? new Date().toISOString();
  const kind = options.kind ?? "era5";
  const ordered = days.slice().sort((a, b) => a.date.localeCompare(b.date));
  const sourceByDay = new Map<string, WeatherSource>();
  const noonByDay = new Map<string, NoonWeather[]>();
  const byCell = new Map<string, NoonWeather[]>();
  for (const day of ordered) {
    if (day.source) sourceByDay.set(day.date, day.source);
    noonByDay.set(day.date, day.cells);
    for (const cell of day.cells) {
      const list = byCell.get(cell.cell_id);
      if (list) list.push(cell);
      else byCell.set(cell.cell_id, [cell]);
    }
  }
  const allRows: FwiDailyRow[] = [];
  const states: FwiCellState[] = [];
  const spinUpByDay = new Map<string, boolean>();
  let carriedGaps = 0;
  for (const series of byCell.values()) {
    const stepped = stepCell(null, series, kind);
    carriedGaps += stepped.carriedGaps;
    allRows.push(...stepped.rows);
    states.push(stepped.state);
    stepped.rows.forEach((row, index) => {
      const spin = isSpinUp(stepped.usedStartup, index);
      spinUpByDay.set(row.day, (spinUpByDay.get(row.day) ?? false) || spin);
    });
  }
  const files: OutputFile[] = [];
  const stateSql = fwiStateInsertSql(states, updatedAt);
  const dailySql = fwiDailyInsertSql(allRows);
  if (stateSql.length > 0) {
    files.push({ relativePath: "sql/fwi_cell_state_0001.sql", contents: `${stateSql.join("\n")}\n` });
  }
  if (dailySql.length > 0) {
    files.push({ relativePath: "sql/fwi_daily_0001.sql", contents: `${dailySql.join("\n")}\n` });
  }
  const byDay = new Map<string, FwiDailyRow[]>();
  for (const row of allRows) {
    const list = byDay.get(row.day);
    if (list) list.push(row);
    else byDay.set(row.day, [row]);
  }
  const issued = options.issued ?? ordered[0]?.date ?? "";
  for (const [day, rows] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const source = sourceByDay.get(day) ?? (kind === "era5" ? "era5" : "ecmwf_ifs");
    const file = gridFile(day, issued || day, rows, spinUpByDay.get(day) ?? false, attributionForSource(source), source);
    files.push(jsonFile(r2Keys.fwiGrid(day), file));
    if (options.issued) files.push(jsonFile(r2Keys.fwiForecast(options.issued, day), file));
    files.push(jsonFile(r2Keys.weatherNoon(day), noonGridFile(day, source, noonByDay.get(day) ?? [])));
  }
  return { files, states, carriedGaps };
}

/**
 * Files `npm run fwi-open-data` writes. `issued` is the local date GET /api/fwi
 * uses, so `fwi/forecast/{issued}/{day}.json` is the key that request reads first.
 */
export function openDataFiles(
  days: readonly HistoryDay[],
  options: { issued: string; updatedAt?: string },
): { files: OutputFile[]; states: FwiCellState[]; carriedGaps: number } {
  const kind = days.length > 0 && days.every((day) => day.source === "era5") ? "era5" : "forecast";
  return buildFwiHistory(days, { ...options, kind });
}

function jsonFile(key: string, value: unknown): OutputFile {
  return { relativePath: `r2/${key}`, contents: `${JSON.stringify(value)}\n` };
}

function toOutput(file: SqlFile): OutputFile {
  return { relativePath: file.relativePath, contents: file.contents };
}
