import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readSync, unlinkSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { provinceCodeAt, assignProvinceCodes, type ProvinceIndex } from "../admin/provinces.ts";
import { compareBackfillFiles, type BackfillSummary } from "../backfill.ts";
import { CLUSTER, SQL_MAX_FILE_BYTES, SQL_MAX_STATEMENT_BYTES, SQL_ROWS_PER_STATEMENT, SQL_STATEMENTS_PER_FILE } from "../config.ts";
import { clusterDetections } from "../cluster/cluster.ts";
import { buildEvent, dailyStats, defaultEventId } from "../cluster/stats.ts";
import { eventsToGeoJson } from "../export/geojson.ts";
import { DETECTION_TILE_ZOOMS, r2Keys } from "../export/keys.ts";
import { detectionTiles } from "../export/tiles.ts";
import {
  backfillLoadTableSql,
  backfillStagingPreludeSql,
  dailyInsertSql,
  detectionInsertSql,
  eventInsertSql,
  filterReasonUpdateSql,
  membershipInsertSql,
  utf8Size,
} from "../export/sql.ts";
import { eventSwapPlan } from "../export/event-swap.ts";
import { isAreaSearchFallback } from "../firms/catchup.ts";
import { FILTER_RULES, persistentIdsFromMarked, persistentSpotMonths } from "../filter/public.ts";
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
  /**
   * Most detection objects held at once. Clustering and tiles run one year
   * at a time, plus the few events that cross the year boundary.
   */
  peakLoadedDetections: number;
  /** Detection tiles written under `r2/fires/tiles/`. One zoom of one year is built, written, then dropped. */
  tiles: number;
}

/**
 * Parse country CSVs one line at a time, spill rows to a local sqlite file,
 * and write D1 SQL in bounded chunks. The remote loader uses this so a
 * multi-year backfill does not hold every CSV, every statement, and the R2
 * tiles in the heap at once. Clustering and tiles then run one calendar
 * year at a time. Events that cross 1 January stay one cluster: the next
 * year is linked through the 36 h window and the members already spilled.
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
      province TEXT,
      event_id TEXT
    );
    CREATE INDEX det_acq ON det (acq);
    CREATE TABLE ev (
      id TEXT PRIMARY KEY,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      body TEXT NOT NULL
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
    const counts = { kept: 0, droppedNonVegetation: 0, droppedOutsideVietnam: 0, duplicates: 0, rejected: 0 };
    const clip = Boolean(options.provinces) && isAreaSearchFallback(file.name);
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
      // Country CSVs are already Vietnam. The 404 area fallback is a bbox, so clip it.
      if (clip && detection.province == null) {
        counts.droppedOutsideVietnam++;
        return;
      }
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
      droppedOutsideVietnam: counts.droppedOutsideVietnam,
      duplicates: counts.duplicates,
      rejected: counts.rejected,
    });
    note(true);
  }
  flushDetections();
  if (summary.detections === 0) detectionWriter.push("-- no rows");
  detectionWriter.finish();

  // One year at a time, same bound as event clustering. A cell-day aggregate
  // decides the year-round months; the public request never does this scan.
  const filterWriter = new ChunkWriter(
    options.outDir,
    "sql/filter_reason",
    "-- recompute filter_reason and label across the whole load",
    perFile,
  );
  writeFilterReasonSql(db, filterWriter);
  filterWriter.finish();
  note(true);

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
  let batch: { event: FireEvent; members: Detection[] }[] = [];
  let stagedMembers = 0;
  let stagedDaily = 0;
  const flushBatch = (): void => {
    if (batch.length === 0) return;
    const events = batch.map((item) => item.event);
    stagedMembers += events.reduce((total, event) => total + event.detection_ids.length, 0);
    for (const statement of eventInsertSql(events, options.ingestedAt, "fire_events_load")) eventWriter.push(statement);
    for (const statement of membershipInsertSql(events, "event_detections_load")) memberWriter.push(statement);
    const daily = batch.flatMap((item) =>
      dailyStats(
        item.event,
        options.provinces ? item.members.filter((member) => member.province != null) : item.members,
      ),
    );
    stagedDaily += daily.length;
    for (const statement of dailyInsertSql(daily, "event_daily_stats_load")) dailyWriter.push(statement);
    batch = [];
    note(true);
  };
  const assignEvent = db.prepare("UPDATE det SET event_id = ? WHERE id = ?");
  const saveEvent = db.prepare("INSERT INTO ev (id, start, end, body) VALUES (?, ?, ?, ?)");
  const closeEvents = (closed: { event: FireEvent; members: Detection[] }[]): void => {
    if (closed.length === 0) return;
    db.exec("BEGIN");
    for (const item of closed) {
      for (const member of item.members) assignEvent.run(item.event.id, member.id);
      saveEvent.run(item.event.id, item.event.start, item.event.end, JSON.stringify(item.event));
      summary.events++;
    }
    db.exec("COMMIT");
    for (const item of closed) {
      batch.push(item);
      if (batch.length >= rowsPer) flushBatch();
    }
  };

  const years = detectionYears(db);
  let carried: Detection[][] = [];
  let peakLoadedDetections = 0;
  for (const [index, year] of years.entries()) {
    const yearStart = `${year}-01-01T00:00:00Z`;
    const nextStart = `${year + 1}-01-01T00:00:00Z`;
    const bridgeStart = shiftIso(yearStart, -CLUSTER.epsHours * 3_600_000);
    const bridgeMembers: Detection[] = [];
    let carriedCount = 0;
    for (const group of carried) {
      carriedCount += group.length;
      for (const member of group) {
        if (member.acq_datetime_utc >= bridgeStart && member.acq_datetime_utc < yearStart) bridgeMembers.push(member);
      }
    }
    const yearRows = loadDetections(db, "acq >= ? AND acq < ?", [yearStart, nextStart]);
    const loadedNow = yearRows.length + carriedCount;
    if (loadedNow > peakLoadedDetections) peakLoadedDetections = loadedNow;
    const lastYear = index === years.length - 1;
    const { closed, open } = clusterOneYear(yearRows, bridgeMembers, carried, nextStart, lastYear, options.provinces);
    closeEvents(closed);
    carried = open;
    note(true);
  }
  if (carried.length > 0) {
    const closed = carried.map((members) => ({ event: finishEvent(members, options.provinces), members }));
    closeEvents(closed);
    carried = [];
  }
  flushBatch();
  if (summary.events === 0) {
    memberWriter.push("-- no rows");
    dailyWriter.push("-- no rows");
  }
  eventWriter.finish();
  memberWriter.finish();
  dailyWriter.finish();

  const swapSteps = eventSwapPlan({
    tableSql: backfillLoadTableSql().trim(),
    // Staged snapshot, taken before the folds. The count file is the gate.
    counts: { events: summary.events, members: stagedMembers, daily: stagedDaily },
    stamp: options.ingestedAt,
    resetEvents: false,
  });
  const resetAndIndexes = swapSteps.filter((step) => step.kind === "reset" || step.kind === "index");
  const afterLoad = swapSteps.filter((step) => step.kind !== "reset" && step.kind !== "index");
  const hashed = (step: { relativePath: string; contents: string }): StreamChunk => ({
    path: step.relativePath,
    sha256: writeChunk(options.outDir, step.relativePath, step.contents),
  });
  const chunks = [
    ...detectionWriter.chunks,
    ...resetAndIndexes.map(hashed),
    ...filterWriter.chunks,
    ...eventWriter.chunks,
    ...memberWriter.chunks,
    ...dailyWriter.chunks,
    ...afterLoad.map(hashed),
  ];
  const order =
    "-- Apply with wrangler from pipeline/, in this order, against the LOCAL database.\n" +
    "-- Remote apply creates nothing by itself but writes to a real D1 and needs approval.\n" +
    "--   npx wrangler d1 execute vn_wildfire --local --file=<path>\n" +
    chunks.map((chunk) => chunk.path).join("\n") +
    "\n";
  writeChunk(options.outDir, "sql/order.txt", order);

  let tiles = 0;
  for (const year of years) {
    const yearStart = `${year}-01-01T00:00:00Z`;
    const nextStart = `${year + 1}-01-01T00:00:00Z`;
    const yearEvents = loadYearEvents(db, yearStart, nextStart);
    writeChunk(options.outDir, `r2/${r2Keys.yearEvents(year)}`, `${JSON.stringify(eventsToGeoJson(yearEvents))}\n`);
    const yearDetections = loadDetections(db, "acq >= ? AND acq < ?", [yearStart, nextStart]);
    if (yearDetections.length > peakLoadedDetections) peakLoadedDetections = yearDetections.length;
    const eventIdByDetection = new Map<string, string>();
    for (const detection of yearDetections) {
      if (!detection.eventId) throw new Error(`detection ${detection.id} has no event after clustering`);
      eventIdByDetection.set(detection.id, detection.eventId);
    }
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
  db.close();
  try {
    unlinkSync(spillPath);
  } catch {
    // spill is only a scratch file
  }

  return {
    summary,
    chunks,
    from: from.slice(0, 10) || "2021-01-01",
    to: to.slice(0, 10) || from.slice(0, 10) || "2021-01-01",
    peakRssBytes,
    peakLoadedDetections,
    tiles,
  };
}

interface SpillDetection extends Detection {
  eventId: string | null;
}

function detectionYears(db: DatabaseSync): number[] {
  const rows = db.prepare("SELECT DISTINCT substr(acq, 1, 4) AS y FROM det ORDER BY y").all();
  return rows.map((row) => Number(row.y));
}

function shiftIso(iso: string, deltaMs: number): string {
  return new Date(Date.parse(iso) + deltaMs).toISOString().replace(".000Z", "Z");
}

function finishEvent(members: readonly Detection[], provinces?: ProvinceIndex): FireEvent {
  const event = buildEvent(members, defaultEventId(members));
  if (provinces) assignProvinceCodes(members, [event], provinces);
  return event;
}

/**
 * Cluster one calendar year plus the detections already inside the 36 h
 * bridge. Carried groups hold the rest of a chain that started earlier, so
 * a fire that crosses 1 January keeps one member set and the same id a
 * single clustering pass would assign.
 */
function clusterOneYear(
  yearRows: readonly Detection[],
  bridgeMembers: readonly Detection[],
  carried: readonly (readonly Detection[])[],
  nextStart: string,
  lastYear: boolean,
  provinces?: ProvinceIndex,
): { closed: { event: FireEvent; members: Detection[] }[]; open: Detection[][] } {
  const input = [...bridgeMembers, ...yearRows];
  if (input.length === 0 && carried.length === 0) return { closed: [], open: [] };
  const clustered = clusterDetections(input);
  const byId = new Map<string, Detection>();
  for (const group of carried) for (const member of group) byId.set(member.id, member);
  for (const detection of input) byId.set(detection.id, detection);

  const carriedByDetection = new Map<string, number>();
  carried.forEach((group, index) => {
    for (const member of group) carriedByDetection.set(member.id, index);
  });
  const partialCount = clustered.events.length;
  const parent = new Int32Array(partialCount + carried.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== root) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  };
  const unite = (left: number, right: number): void => {
    const ra = find(left);
    const rb = find(right);
    if (ra !== rb) parent[rb] = ra;
  };
  clustered.events.forEach((event, partialIndex) => {
    for (const id of event.detection_ids) {
      const carriedIndex = carriedByDetection.get(id);
      if (carriedIndex != null) unite(partialIndex, partialCount + carriedIndex);
    }
  });

  const buckets = new Map<number, Map<string, Detection>>();
  const take = (root: number): Map<string, Detection> => {
    let bucket = buckets.get(root);
    if (!bucket) {
      bucket = new Map();
      buckets.set(root, bucket);
    }
    return bucket;
  };
  clustered.events.forEach((event, partialIndex) => {
    const bucket = take(find(partialIndex));
    for (const id of event.detection_ids) {
      const detection = byId.get(id);
      if (detection) bucket.set(id, detection);
    }
  });
  carried.forEach((group, index) => {
    const bucket = take(find(partialCount + index));
    for (const member of group) bucket.set(member.id, member);
  });

  const bridgeCutoff = shiftIso(nextStart, -CLUSTER.epsHours * 3_600_000);
  const closed: { event: FireEvent; members: Detection[] }[] = [];
  const open: Detection[][] = [];
  for (const bucket of buckets.values()) {
    const members = [...bucket.values()];
    const crosses = members.some((member) => member.acq_datetime_utc >= bridgeCutoff && member.acq_datetime_utc < nextStart);
    if (!lastYear && crosses) open.push(members);
    else closed.push({ event: finishEvent(members, provinces), members });
  }
  return { closed, open };
}

function loadYearEvents(db: DatabaseSync, yearStart: string, nextStart: string): FireEvent[] {
  const rows = db.prepare("SELECT body FROM ev WHERE start < ? AND end >= ? ORDER BY start, id").all(nextStart, yearStart);
  return rows.map((row) => JSON.parse(String(row.body)) as FireEvent);
}

/**
 * Writes filter_reason SQL without holding every detection.
 * Cell-days decide which months are year-round. Each calendar year, plus the
 * 24 h before it, is classified and then dropped.
 */
function writeFilterReasonSql(db: DatabaseSync, writer: ChunkWriter): void {
  const days = db
    .prepare(
      `SELECT CAST(ROUND(lat * 100) AS INTEGER) AS latk,
              CAST(ROUND(lon * 100) AS INTEGER) AS lonk,
              substr(acq, 1, 10) AS day
       FROM det
       GROUP BY 1, 2, 3`,
    )
    .all() as { latk: number; lonk: number; day: string }[];
  const marked = persistentSpotMonths(
    days.map((row) => ({ lat: Number(row.latk) / 100, lon: Number(row.lonk) / 100, day: String(row.day) })),
  );
  let count = 0;
  for (const year of detectionYears(db)) {
    const yearStart = `${year}-01-01T00:00:00Z`;
    const nextStart = `${year + 1}-01-01T00:00:00Z`;
    const bridgeStart = shiftIso(yearStart, -FILTER_RULES.corroborationHours * 3_600_000);
    const rows = loadDetections(db, "acq >= ? AND acq < ?", [bridgeStart, nextStart]);
    const persistent = persistentIdsFromMarked(rows, marked);
    for (const statement of filterReasonUpdateSql(rows, persistent)) {
      writer.push(statement);
      count++;
    }
  }
  if (count === 0) writer.push("-- no rows");
}

function loadDetections(db: DatabaseSync, where: string, params: readonly string[]): SpillDetection[] {
  const rows = db.prepare(`SELECT * FROM det WHERE ${where} ORDER BY acq, id`).all(...params);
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
    eventId: row.event_id == null ? null : String(row.event_id),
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
