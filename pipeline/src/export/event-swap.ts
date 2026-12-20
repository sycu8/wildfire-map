/**
 * Split the old single-file event swap into one D1 call per bounded step.
 *
 * Run 39179119124 failed in `sql/events_swap.sql` with
 * "D1 DB exceeded its CPU time limit and was reset". Wrangler reported the
 * file, not a statement. The log does not prove which statement burned the
 * CPU. On f5da8d40 that file was one batch (`pipeline/src/export/sql.ts`
 * `eventSwapSql`). It did not contain CREATE INDEX. The heavy statements,
 * as a hypothesis, were:
 * - 442–446 INSERT…SELECT of fire_events_load (~215.1k) into live fire_events
 * - 448–449 INSERT…SELECT of event_detections_load (~375.8k)
 * - 452–457 JOIN of live memberships to that load on detection_id
 * - 458–466 the deletes that follow that join
 * - 470–471 INSERT…SELECT of event_daily_stats_load (~229.6k)
 * - 472–484 anti-joins `id NOT IN (SELECT id FROM fire_events_load)`
 * - the call at line 467 to `displacedDailyStatsSql` (vietnam-stats.ts:66),
 *   which aggregates detections with a window
 *
 * Indexes are created on the empty *_load tables, one index per call, so
 * each later insert chunk maintains them. Cron rows are copied onto *_load
 * in id or day slices. The count check is its own call. The rename file is
 * metadata only. Live rows are not written until that rename.
 *
 * Run 39185640251 then failed that count gate: expected members 375769,
 * actual 375780, events and daily equal. `expected` is the staged snapshot
 * in `-- swap-expect`, written before any fold. The old actual query counted
 * a load membership whenever its event was not a non-stamp load row, so the
 * member fold's copy of a cron detection was included when that event was
 * missing from the load or already had this backfill's id. The id slices do
 * not overlap, and the load primary key is (event_id, detection_id), so
 * those 11 rows were not duplicate pairs. The member fold now copies a row
 * only when its event is already a non-stamp load row. The count file copies
 * a cron event that arrived after its slice, and a detection that shares a
 * staged event id. The check in that same file requires the staged member
 * count plus exactly the rows in `event_swap_member_delta`.
 */

import { clearProvinceCoverageSql } from "./vietnam-stats.ts";

export interface SwapCounts {
  events: number;
  members: number;
  daily: number;
}

export type SwapStepKind =
  | "reset"
  | "index"
  | "fold-events"
  | "fold-members"
  | "fold-prune"
  | "fold-daily"
  | "count"
  | "rename"
  | "drop-old";

export interface SwapStep {
  relativePath: string;
  contents: string;
  kind: SwapStepKind;
}

export interface SwapRelation {
  live: string;
  load: string;
  old: string;
}

export const SWAP_RELATIONS: readonly SwapRelation[] = [
  { live: "fire_events", load: "fire_events_load", old: "fire_events_old" },
  { live: "event_detections", load: "event_detections_load", old: "event_detections_old" },
  { live: "event_daily_stats", load: "event_daily_stats_load", old: "event_daily_stats_old" },
];

export const SWAP_RENAME_PATH = "sql/events_swap.sql";
export const SWAP_COUNT_PATH = "sql/events_swap_count.sql";

/** Cuts that divide every string into 8 ranges. A test passes a shorter list. */
const ID_CUTS = ["2", "4", "6", "8", "a", "e", "m"] as const;

export const SWAP_ID_SLICES = ID_CUTS.length + 1;

export const SWAP_INDEXES = [
  { name: "idx_fire_events_load_time", table: "fire_events_load", columns: "start, end" },
  { name: "idx_fire_events_load_centroid", table: "fire_events_load", columns: "centroid_lat, centroid_lon" },
  { name: "idx_fire_events_load_province", table: "fire_events_load", columns: "province" },
  { name: "idx_fire_events_load_updated", table: "fire_events_load", columns: "updated_at" },
  { name: "idx_fire_events_load_cropland", table: "fire_events_load", columns: "cropland_burn" },
  { name: "idx_event_detections_load_detection", table: "event_detections_load", columns: "detection_id" },
  { name: "idx_event_daily_stats_load_day", table: "event_daily_stats_load", columns: "day" },
  { name: "stac_priority", table: "fire_events_load", columns: "detection_count DESC, start DESC, id" },
  { name: "fire_export_order", table: "fire_events_load", columns: "start, id" },
  { name: "news_event_end", table: "fire_events_load", columns: "end" },
  { name: "fire_export_carry", table: "fire_events_load", columns: "start, id, end",
    where: "substr(start, 1, 4) <> substr(end, 1, 4)" },
] as const;

export interface StringRange {
  start: string | null;
  end: string | null;
}

export interface DayRange {
  start: string;
  end: string;
}

export function stringRanges(parts: number): StringRange[] {
  if (!Number.isInteger(parts) || parts < 1 || parts > SWAP_ID_SLICES) {
    throw new Error(`id slices must be an integer from 1 to ${SWAP_ID_SLICES}`);
  }
  const cuts = ID_CUTS.slice(0, parts - 1);
  const ranges: StringRange[] = [];
  let start: string | null = null;
  for (const cut of cuts) {
    ranges.push({ start, end: cut });
    start = cut;
  }
  ranges.push({ start, end: null });
  return ranges;
}

/** One slice per year, plus the days before and after that window. */
export function yearRanges(startYear = 2021, endYearExclusive = 2027): DayRange[] {
  const ranges: DayRange[] = [{ start: "0000-01-01", end: `${startYear}-01-01` }];
  for (let year = startYear; year < endYearExclusive; year += 1) {
    ranges.push({ start: `${year}-01-01`, end: `${year + 1}-01-01` });
  }
  ranges.push({ start: `${endYearExclusive}-01-01`, end: "9999-12-31" });
  return ranges;
}

export function eventSwapPlan(input: {
  tableSql: string;
  counts: SwapCounts;
  stamp: string;
  resetEvents: boolean;
  idRanges?: readonly StringRange[];
  dayRanges?: readonly DayRange[];
}): SwapStep[] {
  const idRanges = input.idRanges ?? stringRanges(SWAP_ID_SLICES);
  const dayRanges = input.dayRanges ?? yearRanges();
  const stamp = quote(input.stamp);
  const steps: SwapStep[] = [
    {
      relativePath: "sql/events_swap_reset.sql",
      kind: "reset",
      contents: file(
        "Drop leftover staging from a killed run. The loader restores a half-finished rename before this file.",
        resetSql(),
      ),
    },
  ];
  SWAP_INDEXES.forEach((index, offset) => {
    steps.push({
      relativePath: `sql/events_swap_index_${pad(offset)}.sql`,
      kind: "index",
      contents: file(
        "One index on an empty load table. Later insert chunks maintain it. DROP INDEX only frees the name if a previous rename left it on the live table. It does not rewrite rows.",
        `${input.tableSql.trim()}\nDROP INDEX IF EXISTS ${index.name};\nCREATE INDEX ${index.name} ON ${index.table} (${index.columns})${"where" in index ? " WHERE " + index.where : ""};\n`,
      ),
    });
  });
  if (!input.resetEvents) {
    idRanges.forEach((range, offset) => {
      steps.push({
        relativePath: `sql/events_swap_fold_events_${pad(offset)}.sql`,
        kind: "fold-events",
        contents: file(
          "Copy cron events (a different updated_at) into the load table for this id slice. Live rows are only read.",
          `${input.tableSql.trim()}\n${foldEventsSql(stamp, range)}`,
        ),
      });
    });
    idRanges.forEach((range, offset) => {
      steps.push({
        relativePath: `sql/events_swap_fold_members_${pad(offset)}.sql`,
        kind: "fold-members",
        contents: file(
          "Copy cron memberships for this detection id slice when that event is already a non-stamp load row.",
          `${input.tableSql.trim()}\n${foldMembersSql(stamp, range)}`,
        ),
      });
    });
    steps.push({
      relativePath: "sql/events_swap_fold_prune.sql",
      kind: "fold-prune",
      contents: file(
        "Drop a cron event from the load when every one of its detections moved to this backfill. An event with no members that never had any stays.",
        `${input.tableSql.trim()}\n${pruneSql(stamp)}`,
      ),
    });
    dayRanges.forEach((range, offset) => {
      steps.push({
        relativePath: `sql/events_swap_fold_daily_${pad(offset)}.sql`,
        kind: "fold-daily",
        contents: file(
          "Copy or rebuild cron daily stats for one day range, on the load table.",
          `${input.tableSql.trim()}\n${foldDailySql(stamp, range)}`,
        ),
      });
    });
  }
  steps.push({
    relativePath: SWAP_COUNT_PATH,
    kind: "count",
    contents: file(
      "Copy cron rows that arrived after the slices, then require the staged stamp counts. A detection that shares a staged event id is the only member surplus, and it is exactly event_swap_member_delta.",
      `${input.tableSql.trim()}\n${expectComment(input.counts, input.stamp)}${countSql(stamp, input.counts)}`,
    ),
  });
  steps.push({
    relativePath: SWAP_RENAME_PATH,
    kind: "rename",
    contents: file(
      "Metadata rename. No live row is copied here. The loader checks the same counts and skips this file when the rename already committed.",
      `${input.tableSql.trim()}\n${expectComment(input.counts, input.stamp)}${renameSql()}`,
    ),
  });
  steps.push({
    relativePath: "sql/events_swap_drop.sql",
    kind: "drop-old",
    contents: file(
      "Drop the previous live tables after the rename. Orphan event_detail rows go in this later call.",
      dropSql(),
    ),
  });
  return steps;
}

/** Old renamed and the load not yet renamed: put the old table back. */
export function swapRestoreStatements(tableNames: readonly string[]): string[] {
  const present = new Set(tableNames);
  const statements: string[] = [];
  for (const relation of SWAP_RELATIONS) {
    if (!present.has(relation.live) && present.has(relation.old)) {
      statements.push(`ALTER TABLE ${relation.old} RENAME TO ${relation.live};`);
    }
  }
  return statements;
}

/** Rename committed and the progress row did not: load name is gone, old and live both exist. */
export function swapAlreadyRenamed(tableNames: readonly string[]): boolean {
  const names = new Set(tableNames);
  return !names.has("fire_events_load") && names.has("fire_events_old") && names.has("fire_events");
}

export function decideSwapRename(input: {
  tables: readonly string[];
  actual: SwapCounts | null;
  expected: SwapCounts;
  orphans?: number;
  memberDelta?: number;
  guardOk?: number;
  /** Count runs before the collision insert. Rename requires the guard row. */
  phase?: "count" | "rename";
}): { action: "rename" } | { action: "already-renamed" } | { action: "mismatch" } {
  if (swapAlreadyRenamed(input.tables)) return { action: "already-renamed" };
  const delta = input.memberDelta ?? 0;
  const orphans = input.orphans ?? 0;
  const phase = input.phase ?? "count";
  if (!input.actual || !Number.isInteger(delta) || delta < 0 || orphans !== 0) return { action: "mismatch" };
  if (input.actual.events !== input.expected.events || input.actual.daily !== input.expected.daily) return { action: "mismatch" };
  const allowed = input.expected.members + delta;
  if (phase === "rename") {
    if ((input.guardOk ?? 0) !== 1 || input.actual.members !== allowed) return { action: "mismatch" };
    return { action: "rename" };
  }
  if (input.actual.members !== input.expected.members && input.actual.members !== allowed) return { action: "mismatch" };
  return { action: "rename" };
}

export function parseSwapExpect(sql: string): { counts: SwapCounts; stamp: string } | null {
  const line = sql.split("\n").find((item) => item.startsWith("-- swap-expect "));
  if (!line) return null;
  try {
    const parsed = JSON.parse(line.slice("-- swap-expect ".length)) as Partial<SwapCounts & { stamp?: unknown }>;
    if (typeof parsed.stamp !== "string" || parsed.stamp.length === 0) return null;
    if (!countOk(parsed.events) || !countOk(parsed.members) || !countOk(parsed.daily)) return null;
    return {
      stamp: parsed.stamp,
      counts: { events: parsed.events, members: parsed.members, daily: parsed.daily },
    };
  } catch {
    return null;
  }
}

export function swapCountsMatch(actual: SwapCounts, expected: SwapCounts): boolean {
  return actual.events === expected.events && actual.members === expected.members && actual.daily === expected.daily;
}

/** Same predicates as the CHECK in the count file. The delta and guard tables are created by the reset. */
export function swapCountQuery(stamp: string): string {
  const quoted = quote(stamp);
  return `SELECT
  (SELECT COUNT(*) FROM fire_events_load WHERE updated_at = ${quoted}) AS events,
  (SELECT COUNT(*) FROM event_detections_load m
     JOIN fire_events_load e ON e.id = m.event_id AND e.updated_at = ${quoted}) AS members,
  (SELECT COUNT(*) FROM event_daily_stats_load d
     JOIN fire_events_load e ON e.id = d.event_id AND e.updated_at = ${quoted}) AS daily,
  (SELECT COUNT(*) FROM event_detections_load m
     WHERE NOT EXISTS (SELECT 1 FROM fire_events_load e WHERE e.id = m.event_id)) AS orphans,
  (SELECT COUNT(*) FROM event_swap_member_delta) AS member_delta,
  (SELECT COUNT(*) FROM event_swap_count_guard) AS guard_ok`;
}

export function swapTableQuery(): string {
  return "SELECT name FROM sqlite_master WHERE type = 'table'";
}

function resetSql(): string {
  return `DROP TABLE IF EXISTS event_daily_stats_load;
DROP TABLE IF EXISTS event_detections_load;
DROP TABLE IF EXISTS fire_events_load;
DROP TABLE IF EXISTS event_daily_stats_old;
DROP TABLE IF EXISTS event_detections_old;
DROP TABLE IF EXISTS fire_events_old;
DROP TABLE IF EXISTS event_swap_count_guard;
DROP TABLE IF EXISTS event_swap_member_delta;
CREATE TABLE event_swap_count_guard (ok INTEGER NOT NULL CHECK (ok = 1));
CREATE TABLE event_swap_member_delta (detection_id TEXT PRIMARY KEY);
`;
}

function foldEventsSql(stamp: string, range: StringRange): string {
  return `INSERT OR IGNORE INTO fire_events_load (${EVENT_COLUMNS})
SELECT ${EVENT_COLUMNS}
FROM fire_events
WHERE updated_at != ${stamp}
  AND id NOT IN (SELECT id FROM fire_events_load)
  AND ${rangeSql("id", range)};
`;
}

function foldMembersSql(stamp: string, range: StringRange): string {
  return `INSERT OR IGNORE INTO event_detections_load (event_id, detection_id)
SELECT ed.event_id, ed.detection_id
FROM event_detections ed
JOIN fire_events live ON live.id = ed.event_id
WHERE live.updated_at != ${stamp}
  AND ${rangeSql("ed.detection_id", range)}
  AND EXISTS (
    SELECT 1 FROM fire_events_load loaded
    WHERE loaded.id = ed.event_id AND loaded.updated_at != ${stamp}
  )
  AND NOT EXISTS (
    SELECT 1 FROM event_detections_load staged
    WHERE staged.detection_id = ed.detection_id
  );
`;
}

function pruneSql(stamp: string): string {
  const emptied = `SELECT e.id FROM fire_events_load e
  WHERE e.updated_at != ${stamp}
    AND NOT EXISTS (SELECT 1 FROM event_detections_load m WHERE m.event_id = e.id)
    AND EXISTS (SELECT 1 FROM event_detections live WHERE live.event_id = e.id)`;
  return `DELETE FROM event_daily_stats_load WHERE event_id IN (${emptied});
DELETE FROM fire_events_load WHERE id IN (${emptied});
`;
}

function foldDailySql(stamp: string, range: DayRange): string {
  const start = quote(range.start);
  const end = quote(range.end);
  const overlapping = `SELECT e.id FROM fire_events_load e
    WHERE e.updated_at != ${stamp}
      AND EXISTS (
        SELECT 1 FROM event_detections live
        JOIN event_detections_load staged
          ON staged.detection_id = live.detection_id AND staged.event_id != e.id
        WHERE live.event_id = e.id
      )`;
  return `INSERT OR IGNORE INTO event_daily_stats_load (event_id, day, detection_count, max_frp, sum_frp, est_area_ha)
SELECT s.event_id, s.day, s.detection_count, s.max_frp, s.sum_frp, s.est_area_ha
FROM event_daily_stats s
JOIN fire_events_load e ON e.id = s.event_id
WHERE e.updated_at != ${stamp}
  AND s.day >= ${start} AND s.day < ${end};
DELETE FROM event_daily_stats_load
WHERE day >= ${start} AND day < ${end}
  AND event_id IN (${overlapping});
INSERT INTO event_daily_stats_load (event_id, day, detection_count, max_frp, sum_frp, est_area_ha)
SELECT ed.event_id,
       substr(d.acq_datetime_utc, 1, 10),
       COUNT(*),
       MAX(d.frp),
       COALESCE(SUM(d.frp), 0),
       SUM(CASE WHEN UPPER(d.instrument) = 'MODIS' THEN 100.0 ELSE 14.0625 END)
FROM event_detections_load ed
JOIN fire_events_load e ON e.id = ed.event_id AND e.updated_at != ${stamp}
JOIN detections d ON d.id = ed.detection_id
WHERE d.acq_datetime_utc >= ${start} AND d.acq_datetime_utc < ${end}
  AND e.id IN (${overlapping})
GROUP BY ed.event_id, substr(d.acq_datetime_utc, 1, 10);
`;
}

const EVENT_COLUMNS = `id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
  detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at`;

function catchUpEventsSql(stamp: string): string {
  return `INSERT OR IGNORE INTO fire_events_load (${EVENT_COLUMNS})
SELECT ${EVENT_COLUMNS}
FROM fire_events
WHERE updated_at != ${stamp}
  AND id NOT IN (SELECT id FROM fire_events_load)
  AND (
    NOT EXISTS (SELECT 1 FROM event_detections live WHERE live.event_id = fire_events.id)
    OR EXISTS (
      SELECT 1 FROM event_detections live
      WHERE live.event_id = fire_events.id
        AND NOT EXISTS (
          SELECT 1 FROM event_detections_load staged WHERE staged.detection_id = live.detection_id
        )
    )
  );
`;
}

function catchUpMembersSql(stamp: string): string {
  return `INSERT OR IGNORE INTO event_detections_load (event_id, detection_id)
SELECT ed.event_id, ed.detection_id
FROM fire_events live
JOIN event_detections ed ON ed.event_id = live.id
WHERE live.updated_at != ${stamp}
  AND EXISTS (
    SELECT 1 FROM fire_events_load loaded
    WHERE loaded.id = live.id AND loaded.updated_at != ${stamp}
  )
  AND NOT EXISTS (
    SELECT 1 FROM event_detections_load staged
    WHERE staged.detection_id = ed.detection_id
  );
`;
}

function catchUpDailySql(stamp: string): string {
  return `INSERT OR IGNORE INTO event_daily_stats_load (event_id, day, detection_count, max_frp, sum_frp, est_area_ha)
SELECT s.event_id, s.day, s.detection_count, s.max_frp, s.sum_frp, s.est_area_ha
FROM event_daily_stats s
JOIN fire_events_load e ON e.id = s.event_id AND e.updated_at != ${stamp}
WHERE NOT EXISTS (SELECT 1 FROM event_daily_stats_load d WHERE d.event_id = e.id)
  AND NOT EXISTS (
    SELECT 1 FROM event_detections live
    JOIN event_detections_load staged
      ON staged.detection_id = live.detection_id AND staged.event_id != e.id
    WHERE live.event_id = e.id
  );
`;
}

function collisionDeltaSql(stamp: string): string {
  return `CREATE TABLE IF NOT EXISTS event_swap_member_delta (detection_id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO event_swap_member_delta (detection_id)
SELECT ed.detection_id
FROM fire_events live
JOIN event_detections ed ON ed.event_id = live.id
JOIN fire_events_load loaded ON loaded.id = live.id AND loaded.updated_at = ${stamp}
WHERE live.updated_at != ${stamp}
  AND NOT EXISTS (
    SELECT 1 FROM event_detections_load staged WHERE staged.detection_id = ed.detection_id
  );
INSERT OR IGNORE INTO event_detections_load (event_id, detection_id)
SELECT loaded.id, extra.detection_id
FROM event_swap_member_delta extra
JOIN event_detections ed ON ed.detection_id = extra.detection_id
JOIN fire_events_load loaded ON loaded.id = ed.event_id AND loaded.updated_at = ${stamp};
`;
}

function countSql(stamp: string, counts: SwapCounts): string {
  return `${catchUpEventsSql(stamp)}
${catchUpMembersSql(stamp)}
${catchUpDailySql(stamp)}
${collisionDeltaSql(stamp)}
CREATE TABLE IF NOT EXISTS event_swap_count_guard (ok INTEGER NOT NULL CHECK (ok = 1));
DELETE FROM event_swap_count_guard;
INSERT INTO event_swap_count_guard (ok)
SELECT CASE
  WHEN (SELECT COUNT(*) FROM fire_events_load WHERE updated_at = ${stamp}) = ${counts.events}
   AND (SELECT COUNT(*) FROM event_detections_load m
        JOIN fire_events_load e ON e.id = m.event_id AND e.updated_at = ${stamp})
       = ${counts.members} + (SELECT COUNT(*) FROM event_swap_member_delta)
   AND (SELECT COUNT(*) FROM event_daily_stats_load d
        JOIN fire_events_load e ON e.id = d.event_id AND e.updated_at = ${stamp})
       = ${counts.daily}
   AND (SELECT COUNT(*) FROM event_detections_load m
        WHERE NOT EXISTS (SELECT 1 FROM fire_events_load e WHERE e.id = m.event_id)) = 0
   AND (SELECT COUNT(*) FROM event_swap_member_delta extra
        WHERE NOT EXISTS (
          SELECT 1 FROM event_detections_load m
          JOIN fire_events_load e ON e.id = m.event_id AND e.updated_at = ${stamp}
          WHERE m.detection_id = extra.detection_id
        )) = 0
  THEN 1 ELSE 0 END;
`;
}

function renameSql(): string {
  return `ALTER TABLE fire_events RENAME TO fire_events_old;
ALTER TABLE fire_events_load RENAME TO fire_events;
ALTER TABLE event_detections RENAME TO event_detections_old;
ALTER TABLE event_detections_load RENAME TO event_detections;
ALTER TABLE event_daily_stats RENAME TO event_daily_stats_old;
ALTER TABLE event_daily_stats_load RENAME TO event_daily_stats;
`;
}

function expectComment(counts: SwapCounts, stamp: string): string {
  return `-- swap-expect ${JSON.stringify({ events: counts.events, members: counts.members, daily: counts.daily, stamp })}\n`;
}

function countOk(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function dropSql(): string {
  return `DELETE FROM event_detail WHERE event_id NOT IN (SELECT id FROM fire_events);
DROP TABLE IF EXISTS fire_events_old;
DROP TABLE IF EXISTS event_detections_old;
DROP TABLE IF EXISTS event_daily_stats_old;
DROP TABLE IF EXISTS event_swap_count_guard;
DROP TABLE IF EXISTS event_swap_member_delta;
${clearProvinceCoverageSql()}`;
}

function file(purpose: string, body: string): string {
  return `-- ${purpose}\n-- One wrangler d1 execute call. Do not paste these steps back into one file.\n${body.endsWith("\n") ? body : `${body}\n`}`;
}

function rangeSql(column: string, range: StringRange): string {
  const parts: string[] = [];
  if (range.start != null) parts.push(`${column} >= ${quote(range.start)}`);
  if (range.end != null) parts.push(`${column} < ${quote(range.end)}`);
  return parts.length > 0 ? parts.join(" AND ") : "1";
}

function quote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function pad(index: number): string {
  return String(index + 1).padStart(2, "0");
}
