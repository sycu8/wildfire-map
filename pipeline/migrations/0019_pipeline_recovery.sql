CREATE TABLE refresh_tasks (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '',
  cursor INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attempts INTEGER NOT NULL DEFAULT 0, available_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error TEXT
);
CREATE INDEX refresh_ready ON refresh_tasks(available_at,created_at);
CREATE INDEX detection_ingest_time ON detections(ingested_at);
CREATE INDEX detection_filter_cells ON detections(
  CAST(ROUND(lat * 100) AS INTEGER), CAST(ROUND(lon * 100) AS INTEGER), acq_datetime_utc
);
CREATE INDEX fire_export_order ON fire_events(start,id);
