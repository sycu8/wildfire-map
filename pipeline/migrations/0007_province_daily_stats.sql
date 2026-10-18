-- Five-year /api/stats groups by the province on the detection.
-- event_daily_stats stays per event. This rollup is one row per province per day.
CREATE TABLE IF NOT EXISTS province_daily_stats (
  province TEXT NOT NULL,
  day TEXT NOT NULL,
  detection_count INTEGER NOT NULL,
  max_frp REAL,
  sum_frp REAL NOT NULL,
  PRIMARY KEY (province, day)
);

CREATE INDEX IF NOT EXISTS idx_province_daily_stats_day ON province_daily_stats (day);
