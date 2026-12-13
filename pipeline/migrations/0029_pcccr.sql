-- Independent PCCCR observations. No direct insert into FIRMS, incidents, or notifications.
CREATE TABLE IF NOT EXISTS pcccr_observations (
  source_id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  acquired_utc TEXT NOT NULL,
  satellite TEXT NOT NULL,
  province TEXT NOT NULL,
  lat REAL NOT NULL CHECK(lat BETWEEN 7 AND 25),
  lon REAL NOT NULL CHECK(lon BETWEEN 100 AND 112),
  wgs84 INTEGER NOT NULL CHECK(wgs84 IN (0,1)),
  detection_id TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS pcccr_observations_day ON pcccr_observations(day,province);
CREATE INDEX IF NOT EXISTS pcccr_observations_detection ON pcccr_observations(detection_id) WHERE detection_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS pcccr_sync_state (
  job TEXT PRIMARY KEY, checked_at TEXT NOT NULL, result TEXT NOT NULL
);
