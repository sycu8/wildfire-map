/**
 * Rebuild `event_daily_stats` from detections that have a Vietnam province.
 * A null province stays in `detections` and is left out of the rollup.
 * A detection listed on more than one event counts on the latest `updated_at`
 * (then the greater event id), so a stale pre-backfill row cannot add it again.
 * The footprint uses the same 375 m / 1 km cells as `estAreaHa`. Cosine is a
 * short series so D1 does not need a trig function. GADM is not used.
 */

import { forestSql } from "../filter/public.ts";
import { publicWhere, storedPublicReason, vietnamScopeWhere } from "../store/public-sql.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar day in Vietnam. UTC midnight is still that same morning in UTC+7. */
export function vietnamDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
}

export function assertDay(day: string): string {
  if (!DAY.test(day)) throw new Error(`day must be YYYY-MM-DD, got ${day}`);
  return day;
}

export function addUtcDays(day: string, days: number): string {
  const [year, month, date] = assertDay(day).split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** Exclusive end. `to` may equal `end` on the last batch. */
export function rebuildBatches(
  fromDay: string,
  endDay: string,
  batchDays = 31,
): { from: string; to: string; sql: string }[] {
  const from = assertDay(fromDay);
  const end = assertDay(endDay);
  if (!Number.isInteger(batchDays) || batchDays < 1) throw new Error("batchDays must be a positive integer");
  if (end <= from) return [];
  const batches: { from: string; to: string; sql: string }[] = [];
  let cursor = from;
  while (cursor < end) {
    let to = addUtcDays(cursor, batchDays);
    if (to > end) to = end;
    batches.push({ from: cursor, to, sql: rebuildDailyStatsSql(cursor, to) });
    cursor = to;
  }
  return batches;
}

/**
 * Replace daily stats in `[fromDay, endDay)`. Running it again writes the same rows.
 * It does not delete detections or events.
 * `province_daily_stats` groups by the province on the detection, once each.
 */
export function rebuildDailyStatsSql(fromDay: string, endDay: string): string {
  const from = assertDay(fromDay);
  const to = assertDay(endDay);
  if (to <= from) throw new Error("rebuild window must be non-empty");
  return `-- Rebuild daily stats for ${from} inclusive through ${to} exclusive.
-- Vietnam detections only (province IS NOT NULL). Hoàng Sa and Trường Sa stay.
-- public_* and province_daily_stats count rows whose filter_reason is null or empty and whose landcover_class is 10 or 95.
-- event_daily_stats.detection_count still counts every Vietnam member. Requires 0009 and 0010.
-- public_max_frp is 0 when that day has no public FRP, never NULL.
-- One detection counts on one event. Province totals follow the detection.
-- Detections and events are not deleted.
${PROVINCE_DAILY_TABLE}
DELETE FROM event_daily_stats WHERE day >= '${from}' AND day < '${to}';
${insertVietnamDailyStats(`d.acq_datetime_utc >= '${from}' AND d.acq_datetime_utc < '${to}'`, true)}
DELETE FROM province_daily_stats WHERE day >= '${from}' AND day < '${to}';
INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp)
SELECT d.province,
       substr(d.acq_datetime_utc, 1, 10) AS day,
       COUNT(*) AS detection_count,
       MAX(d.frp) AS max_frp,
       COALESCE(SUM(d.frp), 0) AS sum_frp
FROM detections AS d
WHERE ${publicWhere("d")}
  AND ${storedPublicReason("d")}
  AND ${forestSql("d.landcover_class")}
  AND d.acq_datetime_utc >= '${from}'
  AND d.acq_datetime_utc < '${to}'
GROUP BY d.province, day;
`;
}

const COVERAGE_TABLE = `CREATE TABLE IF NOT EXISTS province_daily_coverage (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  start_day TEXT NOT NULL,
  end_day TEXT NOT NULL
);`;

/**
 * The one marker that says a full rebuild covered `[fromDay, endDay)`.
 * Day batches must not call this. The cron may only advance `end_day`.
 */
export function coverageMarkerSql(fromDay: string, endDay: string): string {
  const from = assertDay(fromDay);
  const to = assertDay(endDay);
  if (to <= from) throw new Error("coverage window must be non-empty");
  return `-- Mark the province rollup complete for ${from} inclusive through ${to} exclusive.
-- Only a full rebuild inserts this row. The cron updates end_day and leaves start_day.
${COVERAGE_TABLE}
INSERT OR REPLACE INTO province_daily_coverage (id, start_day, end_day) VALUES (1, '${from}', '${to}');
`;
}

/**
 * Advance `end_day` over refreshed days that continue the marker without a gap.
 * `end_day` is exclusive. A day before it, or a hole, does not move the row.
 * No marker row means the UPDATE changes nothing. `start_day` is not assigned.
 * Run this in the same transaction as the province day writes.
 */
export function extendCoverageEndSql(days: readonly string[]): string {
  const refreshed = [...new Set(days.filter((day) => DAY.test(day)))].sort();
  if (refreshed.length === 0) return "";
  const have = new Set(refreshed);
  const clauses: string[] = [];
  for (const end of refreshed) {
    let cursor = end;
    while (have.has(cursor)) cursor = addUtcDays(cursor, 1);
    if (cursor === end) continue;
    clauses.push(`WHEN end_day = '${end}' THEN '${cursor}'`);
  }
  if (clauses.length === 0) return "";
  return `-- Move coverage end_day forward over refreshed days that touch the marker.
-- start_day stays. A gap, or no marker row, leaves the table unchanged.
UPDATE province_daily_coverage
SET end_day = CASE ${clauses.join(" ")} ELSE end_day END
WHERE id = 1;
`;
}

/**
 * UTC days a successful cron rewrites for the past when a marker already exists.
 * The range starts the day before the stored exclusive `end_day` and runs
 * through today UTC and through the UTC day that contains the end of the
 * current Vietnam day (17:00Z on that calendar date). Empty days stay in
 * the list so a quiet day still extends. This range does not include the
 * three-hour lead. The caller writes these days, `cronLeadDays`, and
 * `extendCoverageEndSql` in one transaction. This does not insert a marker
 * and does not change `start_day`.
 */
export function cronRefreshDays(storedEnd: string, nowMs: number): string[] {
  const end = assertDay(storedEnd);
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const through = todayUtc > vietnamDay(nowMs) ? todayUtc : vietnamDay(nowMs);
  const from = addUtcDays(end, -1);
  if (from > through) return [];
  const days: string[] = [];
  for (let cursor = from; cursor <= through; cursor = addUtcDays(cursor, 1)) days.push(cursor);
  return days;
}

/** Three hours, the gap between FIRMS cron runs. Coverage has to reach the next one. */
export const COVERAGE_LEAD_MS = 3 * 60 * 60 * 1000;

/**
 * Exclusive UTC day that covers the end of the Vietnam day containing `nowMs`.
 * That day ends at 17:00Z, so the bound is the next UTC date.
 */
export function utcCoverageEnd(nowMs: number): string {
  return addUtcDays(vietnamDay(nowMs), 1);
}

/**
 * Exclusive `end_day` after a successful cron. The current Vietnam day stays
 * covered, and so does the Vietnam day that contains three hours later, so
 * the bound still holds at the next cron slot. `end_day` does not move backward.
 */
export function scheduledCoverageEnd(nowMs: number): string {
  const current = utcCoverageEnd(nowMs);
  const lead = utcCoverageEnd(nowMs + COVERAGE_LEAD_MS);
  return lead > current ? lead : current;
}

/**
 * Inclusive UTC days from the stored exclusive end through the Vietnam day
 * that contains `now + 3h`. Empty days stay in the list. The past-day range
 * is `cronRefreshDays` and is not widened here. Together they let
 * `extendCoverageEndSql` reach `scheduledCoverageEnd` without a gap.
 */
export function cronLeadDays(storedEnd: string, nowMs: number): string[] {
  const end = assertDay(storedEnd);
  const through = addUtcDays(scheduledCoverageEnd(nowMs), -1);
  if (end > through) return [];
  const days: string[] = [];
  for (let cursor = end; cursor <= through; cursor = addUtcDays(cursor, 1)) days.push(cursor);
  return days;
}

/** Backfill changes detections, so the previous full-rebuild marker is no longer true. */
export function clearProvinceCoverageSql(): string {
  return `-- Drop the completeness marker. The long read falls back to detections until the next full rebuild.
${COVERAGE_TABLE}
DELETE FROM province_daily_coverage;
`;
}

/** Detection-count correction plus the completeness marker. Apply after every day batch. */
export function rebuildFinalSql(fromDay: string, endDay: string): string {
  return `${eventDetectionCountSql()}\n${coverageMarkerSql(fromDay, endDay)}`;
}

/**
 * Set `fire_events.detection_count` to the Vietnam detections that event wins.
 * The winner is the latest `updated_at`, then the greater event id.
 * An event with no remaining Vietnam member stores 0. Events are not deleted.
 * Run this once after the day batches, not inside a 31-day window.
 */
export function eventDetectionCountSql(): string {
  return `-- Correct fire_events.detection_count from winning Vietnam members.
-- Does not delete detections or events.
UPDATE fire_events
SET detection_count = (
  SELECT COUNT(*)
  FROM (
    SELECT ed.detection_id AS detection_id,
           ed.event_id AS event_id,
           ROW_NUMBER() OVER (
             PARTITION BY ed.detection_id
             ORDER BY e.updated_at DESC, e.id DESC
           ) AS rn
    FROM event_detections AS ed
    JOIN fire_events AS e ON e.id = ed.event_id
    JOIN detections AS d ON d.id = ed.detection_id
    WHERE ${vietnamScopeWhere("d")}
  ) AS winners
  WHERE winners.rn = 1 AND winners.event_id = fire_events.id
);
`;
}

const PROVINCE_DAILY_TABLE = `CREATE TABLE IF NOT EXISTS province_daily_stats (
  province TEXT NOT NULL,
  day TEXT NOT NULL,
  detection_count INTEGER NOT NULL,
  max_frp REAL,
  sum_frp REAL NOT NULL,
  PRIMARY KEY (province, day)
);
CREATE INDEX IF NOT EXISTS idx_province_daily_stats_day ON province_daily_stats (day);
`;

/**
 * After a backfill takes detections off a cron event, drop that event's old
 * daily stats and write them again from the members it still has.
 * `event_detections_displaced` must still exist.
 */
export function displacedDailyStatsSql(): string {
  return `-- Stale daily stats on a cron event still count detections this load moved.
-- public_* are rewritten from filter_reason. They are 0, not NULL, when none are public.
DELETE FROM event_daily_stats
WHERE event_id IN (SELECT event_id FROM event_detections_displaced);
${insertVietnamDailyStats(`e.id IN (SELECT event_id FROM event_detections_displaced)
      AND e.id IN (SELECT event_id FROM event_detections)`, true)}`;
}

/** Copy staged day rows and fill public_* from the detections this load keeps. */
export function swapDailyStatsSql(): string {
  return `DELETE FROM event_daily_stats WHERE event_id IN (SELECT id FROM fire_events_load);
INSERT INTO event_daily_stats (
  event_id, day, detection_count, max_frp, sum_frp, est_area_ha,
  public_detection_count, public_sum_frp, public_max_frp
)
SELECT l.event_id,
       l.day,
       l.detection_count,
       l.max_frp,
       l.sum_frp,
       l.est_area_ha,
       COALESCE(p.n, 0),
       COALESCE(p.sum_frp, 0),
       COALESCE(p.max_frp, 0)
FROM event_daily_stats_load l
LEFT JOIN (
  SELECT ed.event_id AS event_id,
         substr(d.acq_datetime_utc, 1, 10) AS day,
         COUNT(*) AS n,
         COALESCE(SUM(d.frp), 0) AS sum_frp,
         COALESCE(MAX(d.frp), 0) AS max_frp
  FROM event_detections_load ed
  JOIN detections d ON d.id = ed.detection_id
  WHERE d.province IS NOT NULL
    AND (d.filter_reason IS NULL OR d.filter_reason = '')
    AND ${forestSql("d.landcover_class")}
  GROUP BY ed.event_id, substr(d.acq_datetime_utc, 1, 10)
) p ON p.event_id = l.event_id AND p.day = l.day;`;
}

function insertVietnamDailyStats(extra: string, publicColumns: boolean): string {
  const columns = publicColumns
    ? `event_id, day, detection_count, max_frp, sum_frp, est_area_ha,
  public_detection_count, public_sum_frp, public_max_frp`
    : "event_id, day, detection_count, max_frp, sum_frp, est_area_ha";
  const publicSelect = publicColumns
    ? `,
       COALESCE(SUM(public_n), 0) AS public_detection_count,
       COALESCE(SUM(public_sum), 0) AS public_sum_frp,
       COALESCE(MAX(public_max), 0) AS public_max_frp`
    : "";
  return `INSERT INTO event_daily_stats (
  ${columns}
)
WITH picked AS (
  SELECT detection_id, event_id FROM (
    SELECT ed.detection_id AS detection_id,
           ed.event_id AS event_id,
           ROW_NUMBER() OVER (
             PARTITION BY ed.detection_id
             ORDER BY e.updated_at DESC, e.id DESC
           ) AS rn
    FROM event_detections ed
    JOIN fire_events e ON e.id = ed.event_id
    JOIN detections d ON d.id = ed.detection_id
    WHERE ${vietnamScopeWhere("d")}
      AND ${extra}
  )
  WHERE rn = 1
),
sized AS (
  SELECT p.event_id AS event_id,
         substr(d.acq_datetime_utc, 1, 10) AS day,
         d.frp AS frp,
         d.instrument AS instrument,
         d.lat AS lat,
         d.lon AS lon,
         ${publicColumns ? `((d.filter_reason IS NULL OR d.filter_reason = '') AND ${forestSql("d.landcover_class")}) AS is_public,` : ""}
         CASE WHEN UPPER(d.instrument) = 'MODIS' THEN 1000.0 ELSE 375.0 END AS size_m
  FROM picked p
  JOIN detections d ON d.id = p.detection_id
),
cells AS (
  SELECT event_id,
         day,
         frp,
         ${publicColumns ? "is_public," : ""}
         size_m * size_m / 10000.0 AS ha,
         instrument || ':' || CAST(ROUND(lat / (size_m / 111320.0)) AS INTEGER) || ':' ||
           CAST(ROUND(lon / (
             size_m / (111320.0 * MAX(0.2,
               1
               - (lat * 0.017453292519943295) * (lat * 0.017453292519943295) / 2
               + (lat * 0.017453292519943295) * (lat * 0.017453292519943295)
                 * (lat * 0.017453292519943295) * (lat * 0.017453292519943295) / 24
             ))
           )) AS INTEGER) AS cell
  FROM sized
),
per_cell AS (
  SELECT event_id, day, cell,
         COUNT(*) AS n,
         MAX(frp) AS max_frp,
         COALESCE(SUM(frp), 0) AS sum_frp,
         MAX(ha) AS ha${
           publicColumns
             ? `,
         SUM(CASE WHEN is_public THEN 1 ELSE 0 END) AS public_n,
         COALESCE(SUM(CASE WHEN is_public THEN frp ELSE 0 END), 0) AS public_sum,
         MAX(CASE WHEN is_public THEN frp END) AS public_max`
             : ""
         }
  FROM cells
  GROUP BY event_id, day, cell
)
SELECT event_id,
       day,
       SUM(n) AS detection_count,
       MAX(max_frp) AS max_frp,
       SUM(sum_frp) AS sum_frp,
       SUM(ha) AS est_area_ha${publicSelect}
FROM per_cell
GROUP BY event_id, day;`;
}
