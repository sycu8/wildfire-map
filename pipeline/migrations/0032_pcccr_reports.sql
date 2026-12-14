-- Keep the original PCCCR source even when a FIRMS match arrives after submission.
CREATE TABLE IF NOT EXISTS report_pcccr (
  report_id TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES pcccr_observations(source_id)
);
CREATE INDEX IF NOT EXISTS report_pcccr_source ON report_pcccr(source_id);
