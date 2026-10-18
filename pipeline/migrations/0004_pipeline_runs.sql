-- Cron outcomes for GET /api/meta. Apply after 0003_province.sql.
-- The Worker records one row per FIRMS or FWI invocation. It does not
-- store the FIRMS map key.

CREATE TABLE pipeline_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job TEXT NOT NULL,
  source TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT
);

CREATE INDEX idx_pipeline_runs_source ON pipeline_runs (source, finished_at);
