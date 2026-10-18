import { SQL_ROWS_PER_STATEMENT, SQL_STATEMENTS_PER_FILE } from "../config.ts";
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
  "ingested_at",
] as const;

export function detectionInsertSql(rows: readonly Detection[], ingestedAt: string): string[] {
  return insertBatches(
    "detections",
    DETECTION_COLUMNS,
    rows.map((row) => [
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
      ingestedAt,
    ]),
    "INSERT OR IGNORE",
  );
}

export function eventInsertSql(events: readonly FireEvent[], updatedAt: string): string[] {
  return insertBatches(
    "fire_events",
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

export function membershipInsertSql(events: readonly FireEvent[]): string[] {
  const rows: (string | number | null)[][] = [];
  for (const event of events) {
    for (const detectionId of event.detection_ids) rows.push([event.id, detectionId]);
  }
  return insertBatches("event_detections", ["event_id", "detection_id"], rows, "INSERT OR IGNORE");
}

export function dailyInsertSql(stats: readonly EventDailyStat[]): string[] {
  return insertBatches(
    "event_daily_stats",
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
 * Full backfill SQL. Event tables are rebuilt (members and daily stats first)
 * so a re-run replaces clusters. event_detail and news_links are left in place;
 * deterministic event ids reattach details from a previous run.
 */
export function backfillSqlFiles(input: {
  detections: readonly Detection[];
  events: readonly FireEvent[];
  daily: readonly EventDailyStat[];
  ingestedAt: string;
  rowsPerStatement?: number;
  statementsPerFile?: number;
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
  const eventPrelude = [
    "DELETE FROM event_daily_stats;",
    "DELETE FROM event_detections;",
    "DELETE FROM fire_events;",
  ];
  const eventSql = [...eventPrelude, ...eventInsertSql(input.events, input.ingestedAt)];
  const memberSql = membershipInsertSql(input.events);
  const dailySql = dailyInsertSql(input.daily);
  files.push(...chunkFiles("sql/events", eventSql, perFile, "-- rebuild fire_events"));
  files.push(...chunkFiles("sql/event_detections", memberSql, perFile, "-- event membership"));
  files.push(...chunkFiles("sql/event_daily_stats", dailySql, perFile, "-- per-event UTC day stats"));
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

function rebatchDetections(rows: readonly Detection[], ingestedAt: string, rowsPer: number): string[] {
  return insertBatches(
    "detections",
    DETECTION_COLUMNS,
    rows.map((row) => [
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
      ingestedAt,
    ]),
    "INSERT OR IGNORE",
    rowsPer,
  );
}

function insertBatches(
  table: string,
  columns: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
  verb: "INSERT OR IGNORE" | "INSERT OR REPLACE",
  rowsPer = SQL_ROWS_PER_STATEMENT,
): string[] {
  const statements: string[] = [];
  for (let i = 0; i < rows.length; i += rowsPer) {
    const slice = rows.slice(i, i + rowsPer);
    const values = slice
      .map((row) => `  (${row.map((value) => sqlValue(value)).join(", ")})`)
      .join(",\n");
    statements.push(`${verb} INTO ${table} (${columns.join(", ")})\nVALUES\n${values};`);
  }
  return statements;
}

function chunkFiles(prefix: string, statements: readonly string[], perFile: number, banner: string): SqlFile[] {
  if (statements.length === 0) {
    return [{ relativePath: `${prefix}_0001.sql`, contents: `${banner}\n-- no rows\n` }];
  }
  const files: SqlFile[] = [];
  for (let i = 0; i < statements.length; i += perFile) {
    const part = String(files.length + 1).padStart(4, "0");
    const body = statements.slice(i, i + perFile).join("\n");
    files.push({ relativePath: `${prefix}_${part}.sql`, contents: `${banner}\n${body}\n` });
  }
  return files;
}
