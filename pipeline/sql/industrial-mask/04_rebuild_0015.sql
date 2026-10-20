-- Rebuild daily stats for 2022-03-11 inclusive through 2022-04-11 exclusive.
-- Vietnam detections only (province IS NOT NULL). Hoàng Sa and Trường Sa stay.
-- public_* and province_daily_stats count rows whose filter_reason is null or empty and whose landcover_class is 10 or 95.
-- event_daily_stats.detection_count still counts every Vietnam member. Requires 0009 and 0010.
-- public_max_frp is 0 when that day has no public FRP, never NULL.
-- One detection counts on one event. Province totals follow the detection.
-- Detections and events are not deleted.
CREATE TABLE IF NOT EXISTS province_daily_stats (
  province TEXT NOT NULL,
  day TEXT NOT NULL,
  detection_count INTEGER NOT NULL,
  max_frp REAL,
  sum_frp REAL NOT NULL,
  PRIMARY KEY (province, day)
);
CREATE INDEX IF NOT EXISTS idx_province_daily_stats_day ON province_daily_stats (day);

DELETE FROM event_daily_stats WHERE day >= '2022-03-11' AND day < '2022-04-11';
INSERT INTO event_daily_stats (
  event_id, day, detection_count, max_frp, sum_frp, est_area_ha,
  public_detection_count, public_sum_frp, public_max_frp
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
      AND d.acq_datetime_utc >= '2022-03-11' AND d.acq_datetime_utc < '2022-04-11'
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
         ((d.filter_reason IS NULL OR d.filter_reason = '') AND d.landcover_class IN (10, 95)) AS is_public,
         CASE WHEN UPPER(d.instrument) = 'MODIS' THEN 1000.0 ELSE 375.0 END AS size_m
  FROM picked p
  JOIN detections d ON d.id = p.detection_id
),
cells AS (
  SELECT event_id,
         day,
         frp,
         is_public,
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
         MAX(ha) AS ha,
         SUM(CASE WHEN is_public THEN 1 ELSE 0 END) AS public_n,
         COALESCE(SUM(CASE WHEN is_public THEN frp ELSE 0 END), 0) AS public_sum,
         MAX(CASE WHEN is_public THEN frp END) AS public_max
  FROM cells
  GROUP BY event_id, day, cell
)
SELECT event_id,
       day,
       SUM(n) AS detection_count,
       MAX(max_frp) AS max_frp,
       SUM(sum_frp) AS sum_frp,
       SUM(ha) AS est_area_ha,
       COALESCE(SUM(public_n), 0) AS public_detection_count,
       COALESCE(SUM(public_sum), 0) AS public_sum_frp,
       COALESCE(MAX(public_max), 0) AS public_max_frp
FROM per_cell
GROUP BY event_id, day;
DELETE FROM province_daily_stats WHERE day >= '2022-03-11' AND day < '2022-04-11';
INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp)
SELECT d.province,
       substr(d.acq_datetime_utc, 1, 10) AS day,
       COUNT(*) AS detection_count,
       MAX(d.frp) AS max_frp,
       COALESCE(SUM(d.frp), 0) AS sum_frp
FROM detections AS d
WHERE d.province IS NOT NULL
  AND (d.filter_reason IS NULL OR d.filter_reason = '')
  AND d.landcover_class IN (10, 95)
  AND d.acq_datetime_utc >= '2022-03-11'
  AND d.acq_datetime_utc < '2022-04-11'
GROUP BY d.province, day;
