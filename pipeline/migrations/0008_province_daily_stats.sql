-- Five-year /api/stats groups by the province on the detection.
-- event_daily_stats stays per event. This rollup is one row per province per day.
-- Numbered 0008. 0007_province_notices.sql belongs to the province-pages change.
CREATE TABLE IF NOT EXISTS province_daily_stats (
  province TEXT NOT NULL,
  day TEXT NOT NULL,
  detection_count INTEGER NOT NULL,
  max_frp REAL,
  sum_frp REAL NOT NULL,
  PRIMARY KEY (province, day)
);

CREATE INDEX IF NOT EXISTS idx_province_daily_stats_day ON province_daily_stats (day);

-- One row, written only by a full rebuild. start_day is inclusive and end_day
-- is exclusive. A cron day fill and a backfill must not insert this row.
-- The long read trusts province_daily_stats only when this row covers the window.
CREATE TABLE IF NOT EXISTS province_daily_coverage (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  start_day TEXT NOT NULL,
  end_day TEXT NOT NULL
);
