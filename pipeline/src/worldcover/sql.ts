import type { Detection, FireEvent } from "../types.ts";
import { packSqlFiles, sqlValue, utf8Size, type SqlFile } from "../export/sql.ts";
import { SQL_MAX_STATEMENT_BYTES } from "../config.ts";
import { summarizeLandcover, type LandcoverSummary } from "./sample.ts";

export interface LandcoverAnnotation {
  detections: { id: string; landcover_class: number }[];
  events: {
    id: string;
    forest_fraction: number;
    dominant_landcover: number;
    cropland_burn: number;
  }[];
}

/**
 * Sample every detection, then take the majority class across the event.
 * Detections with no sample stay out of the UPDATE. Events with no samples
 * are left NULL so the map can tell "unknown" from "not cropland".
 */
export function annotateLandcover(
  detections: readonly Detection[],
  events: readonly FireEvent[],
  sample: (lat: number, lon: number) => number | null,
): LandcoverAnnotation {
  const byId = new Map(detections.map((detection) => [detection.id, detection]));
  const classById = new Map<string, number>();
  const labeled: LandcoverAnnotation["detections"] = [];
  for (const detection of detections) {
    const landcover = sample(detection.lat, detection.lon);
    if (landcover == null) continue;
    classById.set(detection.id, landcover);
    labeled.push({ id: detection.id, landcover_class: landcover });
  }
  const eventRows: LandcoverAnnotation["events"] = [];
  for (const event of events) {
    const classes = event.detection_ids.map((id) => {
      const detection = byId.get(id);
      if (!detection) return null;
      return classById.get(detection.id) ?? null;
    });
    const summary = summarizeLandcover(classes);
    if (!hasSummary(summary)) continue;
    eventRows.push({
      id: event.id,
      forest_fraction: round4(summary.forest_fraction),
      dominant_landcover: summary.dominant_landcover,
      cropland_burn: summary.cropland_burn,
    });
  }
  return { detections: labeled, events: eventRows };
}

function hasSummary(summary: LandcoverSummary): summary is LandcoverSummary & {
  forest_fraction: number;
  dominant_landcover: number;
  cropland_burn: number;
} {
  return summary.forest_fraction != null && summary.dominant_landcover != null && summary.cropland_burn != null;
}

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

export function landcoverSqlFiles(annotation: LandcoverAnnotation): SqlFile[] {
  const detectionSql = caseUpdates(
    "detections",
    "id",
    "landcover_class",
    annotation.detections.map((row) => [row.id, row.landcover_class]),
  );
  const eventSql = eventUpdates(annotation.events);
  const files = [
    ...packSqlFiles("sql/worldcover_detections", detectionSql, "-- WorldCover class per detection"),
    ...packSqlFiles("sql/worldcover_events", eventSql, "-- forest fraction, dominant class, cropland flag"),
  ];
  const order = files.map((file) => file.relativePath).join("\n") + "\n";
  files.push({
    relativePath: "sql/worldcover_order.txt",
    contents:
      "-- Apply after migrations/0002_landcover.sql and after the backfill SQL.\n" +
      "-- A later backfill rebuilds fire_events and clears these columns; run this again.\n" +
      "--   npx wrangler d1 execute vn_wildfire --local --file=<path>\n" +
      order,
  });
  return files;
}

function eventUpdates(events: LandcoverAnnotation["events"]): string[] {
  return caseMultiUpdates(
    "fire_events",
    "id",
    ["forest_fraction", "dominant_landcover", "cropland_burn"],
    events.map((event) => [event.id, event.forest_fraction, event.dominant_landcover, event.cropland_burn]),
  );
}

function caseUpdates(table: string, key: string, column: string, rows: readonly (readonly [string, number])[]): string[] {
  return packRows(rows, (slice) => {
    const cases = slice.map(([id, value]) => `    WHEN ${sqlValue(id)} THEN ${sqlValue(value)}`).join("\n");
    const ids = slice.map(([id]) => sqlValue(id)).join(", ");
    return `UPDATE ${table} SET ${column} = CASE ${key}\n${cases}\n  END\nWHERE ${key} IN (${ids});`;
  });
}

function caseMultiUpdates(
  table: string,
  key: string,
  columns: readonly string[],
  rows: readonly (readonly [string, ...number[]])[],
): string[] {
  return packRows(rows, (slice) => {
    const assignments = columns
      .map((column, index) => {
        const cases = slice
          .map((row) => `    WHEN ${sqlValue(row[0])} THEN ${sqlValue(row[index + 1] ?? null)}`)
          .join("\n");
        return `${column} = CASE ${key}\n${cases}\n  END`;
      })
      .join(",\n  ");
    const ids = slice.map((row) => sqlValue(row[0])).join(", ");
    return `UPDATE ${table} SET ${assignments}\nWHERE ${key} IN (${ids});`;
  });
}

/**
 * One class per statement: `UPDATE detections SET landcover_class = N WHERE id IN (...)`.
 * Setting the same class again is a no-op, so the files are safe to apply twice.
 * Ids with no sample are omitted and stay NULL.
 */
export function landcoverClassUpdates(rows: readonly { id: string; landcover_class: number }[]): string[] {
  const byClass = new Map<number, string[]>();
  for (const row of rows) {
    if (!Number.isInteger(row.landcover_class) || row.landcover_class <= 0) continue;
    const list = byClass.get(row.landcover_class);
    if (list) list.push(row.id);
    else byClass.set(row.landcover_class, [row.id]);
  }
  const statements: string[] = [];
  for (const klass of [...byClass.keys()].sort((a, b) => a - b)) {
    const ids = byClass.get(klass) ?? [];
    ids.sort();
    statements.push(...idInUpdates(klass, ids));
  }
  return statements;
}

function idInUpdates(klass: number, ids: readonly string[]): string[] {
  const statements: string[] = [];
  let index = 0;
  while (index < ids.length) {
    let count = Math.min(1_500, ids.length - index);
    let sql = renderIdIn(klass, ids.slice(index, index + count));
    while (count > 1 && utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      count = Math.max(1, Math.floor(count * 0.8));
      sql = renderIdIn(klass, ids.slice(index, index + count));
    }
    if (utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      throw new Error(`WorldCover SQL statement exceeds ${SQL_MAX_STATEMENT_BYTES} bytes`);
    }
    statements.push(sql);
    index += count;
  }
  return statements;
}

function renderIdIn(klass: number, ids: readonly string[]): string {
  return `UPDATE detections SET landcover_class = ${sqlValue(klass)} WHERE id IN (${ids.map((id) => sqlValue(id)).join(", ")});`;
}

function packRows<T>(rows: readonly T[], render: (slice: readonly T[]) => string): string[] {
  const statements: string[] = [];
  let index = 0;
  while (index < rows.length) {
    let count = Math.min(40, rows.length - index);
    let sql = render(rows.slice(index, index + count));
    while (count > 1 && utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      count = Math.max(1, Math.floor(count / 2));
      sql = render(rows.slice(index, index + count));
    }
    if (utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      throw new Error(`WorldCover SQL statement exceeds ${SQL_MAX_STATEMENT_BYTES} bytes`);
    }
    statements.push(sql);
    index += count;
  }
  return statements;
}
