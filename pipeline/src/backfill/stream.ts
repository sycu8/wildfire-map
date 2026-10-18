import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readSync, unlinkSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { provinceCodeAt, assignProvinceCodes, type ProvinceIndex } from "../admin/provinces.ts";
import { compareBackfillFiles, type BackfillSummary } from "../backfill.ts";
import { CLUSTER, SQL_MAX_FILE_BYTES, SQL_MAX_STATEMENT_BYTES, SQL_ROWS_PER_STATEMENT, SQL_STATEMENTS_PER_FILE } from "../config.ts";
import { clusterDetections } from "../cluster/cluster.ts";
import { dailyStats } from "../cluster/stats.ts";
import { eventsToGeoJson } from "../export/geojson.ts";
import { DETECTION_TILE_ZOOMS, r2Keys } from "../export/keys.ts";
import { detectionTiles } from "../export/tiles.ts";
import {
  backfillLoadTableSql,
  backfillStagingPreludeSql,
  dailyInsertSql,
  detectionInsertSql,
  eventInsertSql,
  eventSwapSql,
  membershipInsertSql,
  utf8Size,
} from "../export/sql.ts";
import { sourceFromFilename } from "../firms/catalog.ts";
import { firmsHeader, parseFirmsDataLine } from "../firms/parse.ts";
import type { Detection, FireEvent } from "../types.ts";

export interface StreamBackfillFile {
  name: string;
  path: string;
}

export interface StreamChunk {
  path: string;
  sha256: string;
}

export interface StreamBackfillResult {
  summary: BackfillSummary;
  /** SQL paths in apply order, hashed as written. `order.txt` is not included. */
  chunks: StreamChunk[];
  from: string;
  to: string;
  peakRssBytes: number;
  /** Detection tiles written under `r2/fires/tiles/`. One zoom of one year is built, written, then dropped. */
  tiles: number;
}

/**
 * Parse country CSVs one line at a time, spill rows to a local sqlite file,
 * and write D1 SQL in bounded chunks. The remote loader uses this so a
 * multi-year backfill does not hold every CSV, every statement, and the R2
 * tiles in the heap at once. Clustering still sees every kept detection,
 * from the spill file, after the CSV buffers are gone.
 */
export function streamBackfill(options: {
  files: readonly StreamBackfillFile[];
  outDir: string;
  ingestedAt: string;
  provinces?: ProvinceIndex;
  includeNoaa?: boolean;
  vegetationOnly?: boolean;
  rowsPerStatement?: number;
  statementsPerFile?: number;
}): StreamBackfillResult {
  const rowsPer = options.rowsPerStatement ?? SQL_ROWS_PER_STATEMENT;
  const perFile = options.statementsPerFile ?? SQL_STATEMENTS_PER_FILE;
  const vegetationOnly = options.vegetationOnly ?? true;
  const summary: BackfillSummary = { files: [], detections: 0, events: 0, skippedFiles: [] };
  let peakRssBytes = residentSetBytes();
  const note = (force = false): void => {
    if (!force && summary.detections % 5000 !== 0) return;
    const rss = residentSetBytes();
    if (rss > peakRssBytes) peakRssBytes = rss;
  };

  mkdirSync(join(options.outDir, "sql"), { recursive: true });
  const spillPath = join(options.outDir, "spill.sqlite");
  try {
    unlinkSync(spillPath);
  } catch {
    // first run
  }
  const db = new DatabaseSync(spillPath);
  db.exec(`
    PRAGMA journal_mode = OFF;
    PRAGMA synchronous = OFF;
    PRAGMA cache_size = -2000;
    CREATE TABLE det (
      id TEXT PRIMARY KEY,
      satellite TEXT NOT NULL,
      instrument TEXT NOT NULL,
      acq TEXT NOT NULL,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      frp REAL,
      confidence TEXT NOT NULL,
      brightness REAL,
      daynight TEXT NOT NULL,
      source TEXT NOT NULL,
      type INTEGER,
      scan REAL,
      track REAL,
      version TEXT,
      brightness_2 REAL,
      province TEXT
    );
  `);
  const insert = db.prepare(`INSERT OR IGNORE INTO det (
    id, satellite, instrument, acq, lat, lon, frp, confidence, brightness, daynight, source, type, scan, track, version, brightness_2, province
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const changes = db.prepare("SELECT changes() AS n");

  const detectionWriter = new ChunkWriter(options.outDir, "sql/detections", "-- detections, INSERT OR IGNORE on the dedup key", perFile);
  let detectionBatch: Detection[] = [];
  let from = "";
  let to = "";

  const flushDetections = (): void => {
    if (detectionBatch.length === 0) return;
    for (const statement of detectionInsertSql(detectionBatch, options.ingestedAt)) detectionWriter.push(statement);
    detectionBatch = [];
    note(true);
  };

  const ordered = [...options.files].sort((left, right) => compareBackfillFiles(left.name, right.name));
  for (const file of ordered) {
    const source = sourceFromFilename(file.name);
    if (!source || (options.includeNoaa === false && source.includes("NOAA"))) {
      summary.skippedFiles.push(file.name);
      continue;
    }
    const counts = { kept: 0, droppedNonVegetation: 0, duplicates: 0, rejected: 0 };
    db.exec("BEGIN");
    let lineNumber = 0;
    let header: ReturnType<typeof firmsHeader> = null;
    let sawHeader = false;
    forEachLine(file.path, (line) => {
      lineNumber++;
      if (!sawHeader) {
        if (line.trim().length === 0) return;
        sawHeader = true;
        header = firmsHeader(line);
        if (!header) counts.rejected++;
        return;
      }
      if (!header) return;
      const parsed = parseFirmsDataLine(line, header, source, lineNumber);
      if (parsed.kind === "empty") return;
      if (parsed.kind === "reject") {
        counts.rejected++;
        return;
      }
      const detection = parsed.detection;
      if (vegetationOnly && detection.type != null && detection.type !== 0) {
        counts.droppedNonVegetation++;
        return;
      }
      if (options.provinces) detection.province = provinceCodeAt(options.provinces, detection.lon, detection.lat);
      insert.run(
        detection.id,
        detection.satellite,
        detection.instrument,
        detection.acq_datetime_utc,
        detection.lat,
        detection.lon,
        detection.frp,
        detection.confidence,
        detection.brightness,
        detection.daynight,
        detection.source,
        detection.type,
        detection.scan,
        detection.track,
        detection.version,
        detection.brightness_2,
        detection.province ?? null,
      );
      const wrote = Number(changes.get()?.n ?? 0);
      if (wrote === 0) {
        counts.duplicates++;
        return;
      }
      counts.kept++;
      summary.detections++;
      if (from === "" || detection.acq_datetime_utc < from) from = detection.acq_datetime_utc;
      if (detection.acq_datetime_utc > to) to = detection.acq_datetime_utc;
      detectionBatch.push(detection);
      if (detectionBatch.length >= rowsPer) flushDetections();
      note();
    });
    db.exec("COMMIT");
    if (!header) counts.rejected = Math.max(counts.rejected, 1);
    summary.files.push({
      name: file.name,
      source,
      kept: counts.kept,
      droppedNonVegetation: counts.droppedNonVegetation,
      duplicates: counts.duplicates,
      rejected: counts.rejected,
    });
    note(true);
  }
  flushDetections();
  if (summary.detections === 0) detectionWriter.push("-- no rows");
  detectionWriter.finish();

  const loaded = loadDetections(db);
  db.close();
  try {
    unlinkSync(spillPath);
  } catch {
    // spill is only a scratch file
  }
  note(true);

  const clustered = clusterDetections(loaded);
  if (options.provinces) assignProvinceCodes(loaded, clustered.events, options.provinces);
  summary.events = clustered.events.length;
  const byId = new Map(loaded.map((detection) => [detection.id, detection]));
  const eventWriter = new ChunkWriter(
    options.outDir,
    "sql/events",
    "-- stage fire_events_load; live fire_events is not deleted here",
    perFile,
    backfillLoadTableSql(),
  );
  const memberWriter = new ChunkWriter(options.outDir, "sql/event_detections", "-- stage event membership", perFile, backfillLoadTableSql());
  const dailyWriter = new ChunkWriter(options.outDir, "sql/event_daily_stats", "-- stage per-event UTC day stats", perFile, backfillLoadTableSql());
  eventWriter.push(backfillStagingPreludeSql().trim());
  let batch: FireEvent[] = [];
  const flushBatch = (): void => {
    if (batch.length === 0) return;
    for (const statement of eventInsertSql(batch, options.ingestedAt, "fire_events_load")) eventWriter.push(statement);
    for (const statement of membershipInsertSql(batch, "event_detections_load")) memberWriter.push(statement);
    const daily = batch.flatMap((event) => {
      const members = event.detection_ids.map((id) => byId.get(id)).filter((row): row is Detection => row != null);
      return dailyStats(event, members);
    });
    for (const statement of dailyInsertSql(daily, "event_daily_stats_load")) dailyWriter.push(statement);
    batch = [];
    note(true);
  };
  for (const event of clustered.events) {
    batch.push(event);
    if (batch.length >= rowsPer) flushBatch();
  }
  flushBatch();
  if (clustered.events.length === 0) {
    memberWriter.push("-- no rows");
    dailyWriter.push("-- no rows");
  }
  eventWriter.finish();
  memberWriter.finish();
  dailyWriter.finish();

  const swapPath = "sql/events_swap.sql";
  const swapBody = eventSwapSql(false);
  const swapHash = writeChunk(options.outDir, swapPath, swapBody);
  const chunks = [...detectionWriter.chunks, ...eventWriter.chunks, ...memberWriter.chunks, ...dailyWriter.chunks, { path: swapPath, sha256: swapHash }];
  const order =
    "-- Apply with wrangler from pipeline/, in this order, against the LOCAL database.\n" +
    "-- Remote apply creates nothing by itself but writes to a real D1 and needs approval.\n" +
    "--   npx wrangler d1 execute vn_wildfire --local --file=<path>\n" +
    chunks.map((chunk) => chunk.path).join("\n") +
    "\n";
  writeChunk(options.outDir, "sql/order.txt", order);

  const eventIdByDetection = new Map<string, string>();
  for (const event of clustered.events) {
    for (const id of event.detection_ids) eventIdByDetection.set(id, event.id);
  }
  const years = new Set<number>();
  for (const detection of loaded) years.add(Number(detection.acq_datetime_utc.slice(0, 4)));
  let tiles = 0;
  for (const year of [...years].sort((a, b) => a - b)) {
    const yearEvents = clustered.events.filter(
      (event) => event.start < `${year + 1}-01-01T00:00:00Z` && event.end >= `${year}-01-01T00:00:00Z`,
    );
    writeChunk(options.outDir, `r2/${r2Keys.yearEvents(year)}`, `${JSON.stringify(eventsToGeoJson(yearEvents))}\n`);
    const yearDetections = loaded.filter((detection) => detection.acq_datetime_utc.startsWith(String(year)));
    // One zoom of one year, then those buckets are dropped before the next zoom.
    for (const zoom of DETECTION_TILE_ZOOMS) {
      const yearTiles = detectionTiles(year, yearDetections, eventIdByDetection, [zoom]);
      for (const tile of yearTiles) {
        writeChunk(options.outDir, `r2/${tile.key}`, `${JSON.stringify(tile.body)}\n`);
        tiles++;
      }
      note(true);
    }
  }
  writeChunk(
    options.outDir,
    `r2/${r2Keys.manifest()}`,
    `${JSON.stringify({ mode: "backfill", generated_at: options.ingestedAt, cluster: CLUSTER, ...summary })}\n`,
  );
  note(true);

  return {
    summary,
    chunks,
    from: from.slice(0, 10) || "2021-01-01",
    to: to.slice(0, 10) || from.slice(0, 10) || "2021-01-01",
    peakRssBytes,
    tiles,
  };
}

function loadDetections(db: DatabaseSync): Detection[] {
  const rows = db.prepare("SELECT * FROM det ORDER BY acq, id").all();
  return rows.map((row) => ({
    id: String(row.id),
    satellite: String(row.satellite),
    instrument: String(row.instrument),
    acq_datetime_utc: String(row.acq),
    lat: Number(row.lat),
    lon: Number(row.lon),
    frp: row.frp == null ? null : Number(row.frp),
    confidence: String(row.confidence),
    brightness: row.brightness == null ? null : Number(row.brightness),
    daynight: row.daynight === "N" ? "N" : "D",
    source: String(row.source),
    type: row.type == null ? null : Number(row.type),
    scan: row.scan == null ? null : Number(row.scan),
    track: row.track == null ? null : Number(row.track),
    version: row.version == null ? null : String(row.version),
    brightness_2: row.brightness_2 == null ? null : Number(row.brightness_2),
    province: row.province == null ? null : String(row.province),
  }));
}

class ChunkWriter {
  readonly chunks: StreamChunk[] = [];
  private batch: string[] = [];
  private bytes: number;

  constructor(
    private readonly outDir: string,
    private readonly prefix: string,
    private readonly banner: string,
    private readonly perFile: number,
    private readonly prefixSql = "",
  ) {
    this.bytes = utf8Size(banner) + 1 + utf8Size(prefixSql);
  }

  push(statement: string): void {
    const size = utf8Size(statement);
    if (size > SQL_MAX_STATEMENT_BYTES) throw new Error(`SQL statement exceeds ${SQL_MAX_STATEMENT_BYTES} bytes`);
    const wouldExceed = this.batch.length >= this.perFile || (this.batch.length > 0 && this.bytes + size + 1 > SQL_MAX_FILE_BYTES);
    if (wouldExceed) this.flush();
    this.batch.push(statement);
    this.bytes += size + 1;
  }

  finish(): void {
    this.flush();
  }

  private flush(): void {
    if (this.batch.length === 0) return;
    const part = String(this.chunks.length + 1).padStart(4, "0");
    const path = `${this.prefix}_${part}.sql`;
    const contents = `${this.prefixSql}${this.banner}\n${this.batch.join("\n")}\n`;
    this.chunks.push({ path, sha256: writeChunk(this.outDir, path, contents) });
    this.batch = [];
    this.bytes = utf8Size(this.banner) + 1 + utf8Size(this.prefixSql);
  }
}

function writeChunk(outDir: string, relativePath: string, contents: string): string {
  const absolute = join(outDir, relativePath);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, contents);
  return createHash("sha256").update(contents).digest("hex");
}

function forEachLine(path: string, visit: (line: string) => void): void {
  const fd = openSync(path, "r");
  const buf = new Uint8Array(64 * 1024);
  const decoder = new TextDecoder("utf-8");
  let carry = "";
  try {
    while (true) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      carry += decoder.decode(buf.subarray(0, n), { stream: true });
      let nl = carry.indexOf("\n");
      while (nl >= 0) {
        let line = carry.slice(0, nl);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        visit(line);
        carry = carry.slice(nl + 1);
        nl = carry.indexOf("\n");
      }
    }
    carry += decoder.decode();
    if (carry.length > 0) visit(carry.replace(/\r$/, ""));
  } finally {
    closeSync(fd);
  }
}

function residentSetBytes(): number {
  try {
    const text = readFileSync("/proc/self/status", "utf8");
    const match = /^VmRSS:\s+(\d+)\s+kB$/m.exec(text);
    return match ? Number(match[1]) * 1024 : 0;
  } catch {
    return 0;
  }
}
