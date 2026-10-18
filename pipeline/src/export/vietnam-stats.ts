/**
 * Rebuild `event_daily_stats` from detections that have a Vietnam province.
 * A null province stays in `detections` and is left out of the rollup.
 * A detection listed on more than one event counts on the latest `updated_at`
 * (then the greater event id), so a stale pre-backfill row cannot add it again.
 * The footprint uses the same 375 m / 1 km cells as `estAreaHa`. Cosine is a
 * short series so D1 does not need a trig function. GADM is not used.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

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
 */
export function rebuildDailyStatsSql(fromDay: string, endDay: string): string {
  const from = assertDay(fromDay);
  const to = assertDay(endDay);
  if (to <= from) throw new Error("rebuild window must be non-empty");
  return `-- Rebuild event_daily_stats for ${from} inclusive through ${to} exclusive.
-- Vietnam detections only (province IS NOT NULL). Hoàng Sa and Trường Sa stay.
-- public_* counts those same rows whose filter_reason is null or empty. Requires 0009 and 0010.
-- public_max_frp is 0 when that day has no public FRP, never NULL.
-- One detection counts on one event. Detections are not deleted.
DELETE FROM event_daily_stats WHERE day >= '${from}' AND day < '${to}';
${insertVietnamDailyStats(`d.acq_datetime_utc >= '${from}' AND d.acq_datetime_utc < '${to}'`, true)}
`;
}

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
    WHERE d.province IS NOT NULL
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
         ${publicColumns ? "(d.filter_reason IS NULL OR d.filter_reason = '') AS is_public," : ""}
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
