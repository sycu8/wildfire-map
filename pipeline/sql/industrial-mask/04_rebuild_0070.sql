-- Correct fire_events.detection_count from winning Vietnam members.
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
    WHERE d.province IS NOT NULL
  ) AS winners
  WHERE winners.rn = 1 AND winners.event_id = fire_events.id
);

-- Mark the province rollup complete for 2021-01-01 inclusive through 2026-10-21 exclusive.
-- Only a full rebuild inserts this row. The cron updates end_day and leaves start_day.
CREATE TABLE IF NOT EXISTS province_daily_coverage (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  start_day TEXT NOT NULL,
  end_day TEXT NOT NULL
);
INSERT OR REPLACE INTO province_daily_coverage (id, start_day, end_day) VALUES (1, '2021-01-01', '2026-10-21');
