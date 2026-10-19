import { SQL_MAX_FILE_BYTES, SQL_MAX_STATEMENT_BYTES, SQL_ROWS_PER_STATEMENT, SQL_STATEMENTS_PER_FILE } from "../config.ts";
import { detectionToClassified, filterAssignment, type FilterAssignment } from "../filter/public.ts";
import { displacedDailyStatsSql, swapDailyStatsSql } from "./vietnam-stats.ts";
import { eventSwapPlan } from "./event-swap.ts";
import { latE4, lonE4 } from "../ids.ts";
import type { Detection, EventDailyStat, FireEvent } from "../types.ts";

export interface SqlFile {
  relativePath: string;
  contents: string;
}

export function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function sqlValue(value: string | number | null): string {
  if (value == null) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "NULL";
    return String(value);
  }
  return sqlString(value);
}

const DETECTION_COLUMNS = [
  "id",
  "satellite",
  "instrument",
  "acq_datetime_utc",
  "lat",
  "lon",
  "lat_e4",
  "lon_e4",
  "frp",
  "confidence",
  "brightness",
  "daynight",
  "source",
  "type",
  "scan",
  "track",
  "version",
  "brightness_2",
  "province",
  "ingested_at",
  "filter_reason",
  "label",
] as const;

/**
 * First insert wins. SQLite ignores a row that hits the primary key or
 * UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4). A re-run does not
 * add a second row and does not overwrite province.
 */
export function detectionInsertSql(rows: readonly Detection[], ingestedAt: string): string[] {
  const assigned = filterAssignment(rows.map(detectionToClassified));
  return insertBatches(
    "detections",
    DETECTION_COLUMNS,
    rows.map((row) => detectionValues(row, ingestedAt, assigned.get(row.id))),
    "INSERT OR IGNORE",
    SQL_ROWS_PER_STATEMENT,
  );
}

/**
 * Full-set recompute. INSERT OR IGNORE does not refresh a row that already
 * exists, and a single insert chunk cannot see a year of the same cell.
 * Apply this after the detection inserts, including after migration 0009.
 */
export function filterReasonUpdateSql(rows: readonly Detection[], persistent?: ReadonlySet<string>): string[] {
  if (rows.length === 0) return [];
  const assigned = filterAssignment(rows.map(detectionToClassified), persistent);
  return rows.map((row) => {
    const item = assigned.get(row.id);
    return `UPDATE detections SET filter_reason = ${sqlValue(item?.filter_reason ?? null)}, label = ${sqlValue(item?.label ?? null)} WHERE id = ${sqlString(row.id)};`;
  });
}

function detectionValues(
  row: Detection,
  ingestedAt: string,
  item: FilterAssignment | undefined,
): (string | number | null)[] {
  return [
    row.id,
    row.satellite,
    row.instrument,
    row.acq_datetime_utc,
    row.lat,
    row.lon,
    latE4(row.lat),
    lonE4(row.lon),
    row.frp,
    row.confidence,
    row.brightness,
    row.daynight,
    row.source,
    row.type,
    row.scan,
    row.track,
    row.version,
    row.brightness_2,
    row.province ?? null,
    ingestedAt,
    item?.filter_reason ?? null,
    item?.label ?? null,
  ];
}

export function eventInsertSql(events: readonly FireEvent[], updatedAt: string, table = "fire_events"): string[] {
  return insertBatches(
    table,
    [
      "id",
      "start",
      "end",
      "centroid_lat",
      "centroid_lon",
      "bbox_west",
      "bbox_south",
      "bbox_east",
      "bbox_north",
      "detection_count",
      "max_frp",
      "sum_frp",
      "est_area_ha",
      "province",
      "cluster_eps_km",
      "cluster_eps_hours",
      "updated_at",
    ],
    events.map((event) => [
      event.id,
      event.start,
      event.end,
      event.centroid.lat,
      event.centroid.lon,
      event.bbox.west,
      event.bbox.south,
      event.bbox.east,
      event.bbox.north,
      event.detection_count,
      event.max_frp,
      event.sum_frp,
      event.est_area_ha,
      event.province,
      event.cluster_eps_km,
      event.cluster_eps_hours,
      updatedAt,
    ]),
    "INSERT OR REPLACE",
  );
}

export function membershipInsertSql(events: readonly FireEvent[], table = "event_detections"): string[] {
  const rows: (string | number | null)[][] = [];
  for (const event of events) {
    for (const detectionId of event.detection_ids) rows.push([event.id, detectionId]);
  }
  return insertBatches(table, ["event_id", "detection_id"], rows, "INSERT OR IGNORE");
}

export function dailyInsertSql(stats: readonly EventDailyStat[], table = "event_daily_stats"): string[] {
  return insertBatches(
    table,
    ["event_id", "day", "detection_count", "max_frp", "sum_frp", "est_area_ha"],
    stats.map((stat) => [
      stat.event_id,
      stat.day,
      stat.detection_count,
      stat.max_frp,
      stat.sum_frp,
      stat.est_area_ha,
    ]),
    "INSERT OR REPLACE",
  );
}

export function fwiStateInsertSql(
  rows: readonly {
    cell_id: string;
    lat: number;
    lon: number;
    day: string;
    temp_c: number | null;
    rh_pct: number | null;
    wind_kmh: number | null;
    precip_mm: number | null;
    ffmc: number;
    dmc: number;
    dc: number;
    isi: number;
    bui: number;
    fwi: number;
    class: string;
  }[],
  updatedAt: string,
): string[] {
  return insertBatches(
    "fwi_cell_state",
    [
      "cell_id",
      "lat",
      "lon",
      "day",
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
      "updated_at",
    ],
    rows.map((row) => [
      row.cell_id,
      row.lat,
      row.lon,
      row.day,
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
      updatedAt,
    ]),
    "INSERT OR REPLACE",
  );
}

export function fwiDailyInsertSql(
  rows: readonly {
    cell_id: string;
    lat: number;
    lon: number;
    day: string;
    temp_c: number | null;
    rh_pct: number | null;
    wind_kmh: number | null;
    precip_mm: number | null;
    ffmc: number;
    dmc: number;
    dc: number;
    isi: number;
    bui: number;
    fwi: number;
    class: string;
    kind: string;
  }[],
): string[] {
  return insertBatches(
    "fwi_daily",
    [
      "cell_id",
      "day",
      "lat",
      "lon",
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
      "kind",
    ],
    rows.map((row) => [
      row.cell_id,
      row.day,
      row.lat,
      row.lon,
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
      row.kind,
    ]),
    "INSERT OR REPLACE",
  );
}

/**
 * Full backfill SQL. Detections insert in place. Events are loaded into
 * `*_load` tables. Indexes, cron folds, the count check, the metadata
 * rename, and the drop of `*_old` are separate files. A stopped run before
 * the rename does not empty fire_events. `resetEvents` skips the cron fold,
 * so the rename replaces every live event, including cron rows. Leave it
 * false for a remote run.
 */
export function backfillSqlFiles(input: {
  detections: readonly Detection[];
  events: readonly FireEvent[];
  daily: readonly EventDailyStat[];
  ingestedAt: string;
  rowsPerStatement?: number;
  statementsPerFile?: number;
  resetEvents?: boolean;
}): SqlFile[] {
  const rowsPer = input.rowsPerStatement ?? SQL_ROWS_PER_STATEMENT;
  const perFile = input.statementsPerFile ?? SQL_STATEMENTS_PER_FILE;
  const files: SqlFile[] = [];
  const detectionStatements = detectionInsertSql(input.detections, input.ingestedAt);
  // detectionInsertSql uses the module constant. Re-batch if the caller overrides.
  const detectionSql =
    rowsPer === SQL_ROWS_PER_STATEMENT
      ? detectionStatements
      : rebatchDetections(input.detections, input.ingestedAt, rowsPer);
  files.push(
    ...chunkFiles("sql/detections", detectionSql, perFile, "-- detections, INSERT OR IGNORE on the dedup key"),
  );
  files.push(
    ...chunkFiles(
      "sql/filter_reason",
      filterReasonUpdateSql(input.detections),
      perFile,
      "-- recompute filter_reason and label across the whole load",
    ),
  );
  const eventSql = [...stagingPreludeSql(), ...eventInsertSql(input.events, input.ingestedAt, "fire_events_load")];
  const memberSql = membershipInsertSql(input.events, "event_detections_load");
  const dailySql = dailyInsertSql(input.daily, "event_daily_stats_load");
  // CREATE lives on every chunk. A resume may skip events_0001, and the previous swap dropped the load tables.
  files.push(
    ...withLoadTables(chunkFiles("sql/events", eventSql, perFile, "-- stage fire_events_load; live fire_events is not deleted here")),
  );
  files.push(...withLoadTables(chunkFiles("sql/event_detections", memberSql, perFile, "-- stage event membership")));
  files.push(...withLoadTables(chunkFiles("sql/event_daily_stats", dailySql, perFile, "-- stage per-event UTC day stats")));
  const swapCounts = {
    events: input.events.length,
    members: input.events.reduce((total, event) => total + event.detection_ids.length, 0),
    daily: input.daily.length,
  };
  const tableSql = loadTableStatements().join("\n");
  const swapSteps = eventSwapPlan({
    tableSql,
    counts: swapCounts,
    stamp: input.ingestedAt,
    resetEvents: input.resetEvents === true,
  });
  const resetAndIndexes = swapSteps.filter((step) => step.kind === "reset" || step.kind === "index");
  const afterLoad = swapSteps.filter((step) => step.kind !== "reset" && step.kind !== "index");
  const staged = files.filter((file) => !file.relativePath.startsWith("sql/detections"));
  const detections = files.filter((file) => file.relativePath.startsWith("sql/detections"));
  files.splice(0, files.length, ...detections, ...resetAndIndexes, ...staged, ...afterLoad);
  const order = files.map((file) => file.relativePath).join("\n") + "\n";
  files.push({
    relativePath: "sql/order.txt",
    contents:
      "-- Apply with wrangler from pipeline/, in this order, against the LOCAL database.\n" +
      "-- Remote apply creates nothing by itself but writes to a real D1 and needs approval.\n" +
      "--   npx wrangler d1 execute vn_wildfire --local --file=<path>\n" +
      order,
  });
  return files;
}

function loadTableStatements(): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS fire_events_load (
  id TEXT PRIMARY KEY,
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  centroid_lat REAL NOT NULL,
  centroid_lon REAL NOT NULL,
  bbox_west REAL NOT NULL,
  bbox_south REAL NOT NULL,
  bbox_east REAL NOT NULL,
  bbox_north REAL NOT NULL,
  detection_count INTEGER NOT NULL,
  max_frp REAL,
  sum_frp REAL NOT NULL,
  est_area_ha REAL NOT NULL,
  province TEXT,
  cluster_eps_km REAL NOT NULL,
  cluster_eps_hours REAL NOT NULL,
  updated_at TEXT NOT NULL,
  forest_fraction REAL,
  dominant_landcover INTEGER,
  cropland_burn INTEGER
);`,
    `CREATE TABLE IF NOT EXISTS event_detections_load (
  event_id TEXT NOT NULL,
  detection_id TEXT NOT NULL,
  PRIMARY KEY (event_id, detection_id)
);`,
    `CREATE TABLE IF NOT EXISTS event_daily_stats_load (
  event_id TEXT NOT NULL,
  day TEXT NOT NULL,
  detection_count INTEGER NOT NULL,
  max_frp REAL,
  sum_frp REAL NOT NULL,
  est_area_ha REAL NOT NULL,
  PRIMARY KEY (event_id, day)
);`,
  ];
}

/** DELETE stays in the first events chunk only. Repeating it would wipe rows staged earlier in the same run. */
function stagingPreludeSql(): string[] {
  return [...loadTableStatements(), "DELETE FROM event_daily_stats_load;", "DELETE FROM event_detections_load;", "DELETE FROM fire_events_load;"];
}

function withLoadTables(files: SqlFile[]): SqlFile[] {
  const prefix = backfillLoadTableSql();
  return files.map((file) => ({ ...file, contents: `${prefix}${file.contents}` }));
}

/** CREATE TABLE IF NOT EXISTS for the three staging tables. Prepended to every event chunk. */
export function backfillLoadTableSql(): string {
  return `${loadTableStatements().join("\n")}\n`;
}

/** First events chunk only: create the staging tables and empty them. */
export function backfillStagingPreludeSql(): string {
  return `${stagingPreludeSql().join("\n")}\n`;
}

const EVENT_COLUMNS = [
  "id",
  "start",
  "end",
  "centroid_lat",
  "centroid_lon",
  "bbox_west",
  "bbox_south",
  "bbox_east",
  "bbox_north",
  "detection_count",
  "max_frp",
  "sum_frp",
  "est_area_ha",
  "province",
  "cluster_eps_km",
  "cluster_eps_hours",
  "updated_at",
] as const;

/**
 * Move staged clusters into the live tables.
 * Events from an earlier backfill share this load's `updated_at`. Ones this
 * load does not contain are deleted, so a run with `include_noaa` and a run
 * without it each leave a single clustering. Cron rows use a different
 * `updated_at` and stay, unless this load claims their detections: a
 * detection belongs to one event. `resetEvents` also deletes every other live event.
 */
export function eventSwapSql(resetEvents: boolean): string {
  const columns = EVENT_COLUMNS.join(", ");
  const updates = EVENT_COLUMNS.filter((column) => column !== "id")
    .map((column) =>
      column === "province"
        ? "  province = COALESCE(fire_events.province, excluded.province)"
        : `  ${column} = excluded.${column}`,
    )
    .join(",\n");
  const wipe = resetEvents
    ? `DELETE FROM event_daily_stats WHERE event_id NOT IN (SELECT id FROM fire_events_load);
DELETE FROM event_detections WHERE event_id NOT IN (SELECT id FROM fire_events_load);
DELETE FROM fire_events WHERE id NOT IN (SELECT id FROM fire_events_load);
`
    : "";
  return `-- Swap staged clusters into the live tables.
-- wrangler d1 execute --file already applies this file as one atomic batch.
-- D1 rejects a SQL transaction statement, so this file does not open one.
-- Events stamped with this load's updated_at that are not in the load are removed.
-- That drops the previous include_noaa clustering. A different updated_at stays
-- unless it holds a detection this load assigns. Those memberships are removed
-- and an event left with none is deleted.
${loadTableStatements().join("\n")}
INSERT INTO fire_events (${columns})
SELECT ${columns} FROM fire_events_load
WHERE 1
ON CONFLICT(id) DO UPDATE SET
${updates};
DELETE FROM event_detections WHERE event_id IN (SELECT id FROM fire_events_load);
INSERT OR IGNORE INTO event_detections (event_id, detection_id)
SELECT event_id, detection_id FROM event_detections_load;
CREATE TABLE IF NOT EXISTS event_detections_displaced (event_id TEXT PRIMARY KEY);
DELETE FROM event_detections_displaced;
INSERT OR IGNORE INTO event_detections_displaced (event_id)
SELECT event_detections.event_id
FROM event_detections
JOIN event_detections_load
  ON event_detections.detection_id = event_detections_load.detection_id
 AND event_detections.event_id != event_detections_load.event_id;
DELETE FROM event_detections
WHERE event_id IN (SELECT event_id FROM event_detections_displaced)
  AND detection_id IN (SELECT detection_id FROM event_detections_load);
DELETE FROM event_detail
WHERE event_id IN (SELECT event_id FROM event_detections_displaced)
  AND event_id NOT IN (SELECT event_id FROM event_detections);
DELETE FROM fire_events
WHERE id IN (SELECT event_id FROM event_detections_displaced)
  AND id NOT IN (SELECT event_id FROM event_detections);
${displacedDailyStatsSql()}
DROP TABLE IF EXISTS event_detections_displaced;
${swapDailyStatsSql()}
DELETE FROM event_daily_stats WHERE event_id IN (
  SELECT id FROM fire_events
  WHERE updated_at = (SELECT updated_at FROM fire_events_load LIMIT 1)
    AND id NOT IN (SELECT id FROM fire_events_load)
);
DELETE FROM event_detections WHERE event_id IN (
  SELECT id FROM fire_events
  WHERE updated_at = (SELECT updated_at FROM fire_events_load LIMIT 1)
    AND id NOT IN (SELECT id FROM fire_events_load)
);
DELETE FROM fire_events
WHERE updated_at = (SELECT updated_at FROM fire_events_load LIMIT 1)
  AND id NOT IN (SELECT id FROM fire_events_load);
${wipe}DROP TABLE IF EXISTS event_daily_stats_load;
DROP TABLE IF EXISTS event_detections_load;
DROP TABLE IF EXISTS fire_events_load;
`;
}

function rebatchDetections(rows: readonly Detection[], ingestedAt: string, rowsPer: number): string[] {
  const assigned = filterAssignment(rows.map(detectionToClassified));
  return insertBatches(
    "detections",
    DETECTION_COLUMNS,
    rows.map((row) => detectionValues(row, ingestedAt, assigned.get(row.id))),
    "INSERT OR IGNORE",
    rowsPer,
  );
}

function insertBatches(
  table: string,
  columns: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
  verb: "INSERT" | "INSERT OR IGNORE" | "INSERT OR REPLACE",
  rowsPer = SQL_ROWS_PER_STATEMENT,
  conflict?: string,
): string[] {
  const statements: string[] = [];
  let index = 0;
  while (index < rows.length) {
    let count = Math.min(rowsPer, rows.length - index);
    let sql = statementFor(table, columns, rows.slice(index, index + count), verb, conflict);
    while (count > 1 && utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      count = Math.max(1, Math.floor(count / 2));
      sql = statementFor(table, columns, rows.slice(index, index + count), verb, conflict);
    }
    if (utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      throw new Error(`SQL statement for ${table} exceeds ${SQL_MAX_STATEMENT_BYTES} bytes`);
    }
    statements.push(sql);
    index += count;
  }
  return statements;
}

function statementFor(
  table: string,
  columns: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
  verb: "INSERT" | "INSERT OR IGNORE" | "INSERT OR REPLACE",
  conflict?: string,
): string {
  const values = rows
    .map((row) => `  (${row.map((value) => sqlValue(value)).join(", ")})`)
    .join(",\n");
  const tail = conflict ? `\n${conflict}` : "";
  return `${verb} INTO ${table} (${columns.join(", ")})\nVALUES\n${values}${tail};`;
}

export function utf8Size(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/** Group statements into files that stay under the D1 statement and file caps. */
export function packSqlFiles(prefix: string, statements: readonly string[], banner: string, perFile = SQL_STATEMENTS_PER_FILE): SqlFile[] {
  if (statements.length === 0) {
    return [{ relativePath: `${prefix}_0001.sql`, contents: `${banner}\n-- no rows\n` }];
  }
  const files: SqlFile[] = [];
  let batch: string[] = [];
  let bytes = utf8Size(banner) + 1;
  const flush = (): void => {
    if (batch.length === 0) return;
    const part = String(files.length + 1).padStart(4, "0");
    files.push({ relativePath: `${prefix}_${part}.sql`, contents: `${banner}\n${batch.join("\n")}\n` });
    batch = [];
    bytes = utf8Size(banner) + 1;
  };
  for (const statement of statements) {
    const size = utf8Size(statement);
    if (size > SQL_MAX_STATEMENT_BYTES) {
      throw new Error(`SQL statement exceeds ${SQL_MAX_STATEMENT_BYTES} bytes`);
    }
    const wouldExceed = batch.length >= perFile || (batch.length > 0 && bytes + size + 1 > SQL_MAX_FILE_BYTES);
    if (wouldExceed) flush();
    batch.push(statement);
    bytes += size + 1;
  }
  flush();
  return files;
}

function chunkFiles(prefix: string, statements: readonly string[], perFile: number, banner: string): SqlFile[] {
  return packSqlFiles(prefix, statements, banner, perFile);
}

export interface BackfillImportEstimate {
  detections: number;
  events: number;
  daily: number;
  detection_files: number;
  event_files: number;
  membership_files: number;
  daily_files: number;
  /** SQL files, not counting order.txt. */
  sql_files: number;
  sql_bytes: number;
  bytes_per_detection_statement: number;
  max_statement_bytes: number;
  max_file_bytes: number;
}

/**
 * File count and size for a full backfill import, using the same chunking as
 * `backfillSqlFiles`. Row text is measured from one real INSERT, then scaled.
 * Events and daily stats are assumed to be one row per event (a lower bound
 * on daily rows when an event spans more than one UTC day).
 */
export function estimateBackfillImport(detections: number, events: number, daily = events): BackfillImportEstimate {
  const detectionBytes = bytesPerRow(detectionInsertSql(repeat(sampleDetection(), SQL_ROWS_PER_STATEMENT), "2026-10-18T00:00:00.000Z")[0]);
  const eventBytes = bytesPerRow(eventInsertSql(repeat(sampleEvent(), SQL_ROWS_PER_STATEMENT), "2026-10-18T00:00:00.000Z")[0]);
  const memberBytes = bytesPerRow(membershipInsertSql(repeat(sampleEvent(), SQL_ROWS_PER_STATEMENT))[0]);
  const dailyBytes = bytesPerRow(
    dailyInsertSql(
      repeat(
        { event_id: sampleEvent().id, day: "2024-03-01", detection_count: 1, max_frp: 10, sum_frp: 10, est_area_ha: 14.0625 },
        SQL_ROWS_PER_STATEMENT,
      ),
    )[0],
  );
  const detectionPlan = scalePlan(detections, detectionBytes);
  const eventPlan = scalePlan(events, eventBytes);
  const memberPlan = scalePlan(detections, memberBytes);
  const dailyPlan = scalePlan(daily, dailyBytes);
  return {
    detections,
    events,
    daily,
    detection_files: detectionPlan.files,
    event_files: eventPlan.files,
    membership_files: memberPlan.files,
    daily_files: dailyPlan.files,
    sql_files: detectionPlan.files + eventPlan.files + memberPlan.files + dailyPlan.files,
    sql_bytes: detectionPlan.bytes + eventPlan.bytes + memberPlan.bytes + dailyPlan.bytes,
    bytes_per_detection_statement: detectionBytes * SQL_ROWS_PER_STATEMENT,
    max_statement_bytes: SQL_MAX_STATEMENT_BYTES,
    max_file_bytes: SQL_MAX_FILE_BYTES,
  };
}

function bytesPerRow(statement: string): number {
  return utf8Size(statement) / SQL_ROWS_PER_STATEMENT;
}

function repeat<T>(row: T, count: number): T[] {
  return Array.from({ length: count }, () => row);
}

function scalePlan(rows: number, bytesPerRow: number): { files: number; bytes: number } {
  if (rows <= 0) return { files: 1, bytes: 0 };
  const rowsPer = SQL_ROWS_PER_STATEMENT;
  const statements = Math.ceil(rows / rowsPer);
  const bytesPerStatement = bytesPerRow * rowsPer + 1;
  let files = 0;
  let remaining = statements;
  let total = 0;
  while (remaining > 0) {
    let count = Math.min(SQL_STATEMENTS_PER_FILE, remaining);
    while (count > 1 && count * bytesPerStatement > SQL_MAX_FILE_BYTES) count--;
    files++;
    total += count * bytesPerStatement;
    remaining -= count;
  }
  return { files, bytes: total };
}

function sampleDetection(): Detection {
  return {
    id: "det_N_20240301T000000Z_160000_1080000",
    satellite: "N",
    instrument: "VIIRS",
    acq_datetime_utc: "2024-03-01T00:00:00Z",
    lat: 16,
    lon: 108,
    frp: 10,
    confidence: "n",
    brightness: 330,
    daynight: "D",
    source: "VIIRS_SNPP_SP",
    type: 0,
    scan: 0.4,
    track: 0.4,
    version: "2.0NRT",
    brightness_2: 290,
    province: "48",
  };
}

function sampleEvent(): FireEvent {
  return {
    id: "evt_0123456789abcdef",
    start: "2024-03-01T00:00:00Z",
    end: "2024-03-01T06:00:00Z",
    centroid: { lat: 16.002, lon: 108.001 },
    bbox: { west: 108, south: 16, east: 108.008, north: 16.008 },
    detection_count: 2,
    max_frp: 20,
    sum_frp: 30,
    est_area_ha: 14.0625,
    province: "48",
    detection_ids: ["det_N_20240301T000000Z_160000_1080000"],
    cluster_eps_km: 1.5,
    cluster_eps_hours: 36,
  };
}
