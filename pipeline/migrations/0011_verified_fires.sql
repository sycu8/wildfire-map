-- 0011. Additive. ALTER cannot be re-run.
-- `wrangler d1 migrations apply` runs this file once and stores the name in
-- d1_migrations. `wrangler d1 execute --file` does not. When near_built_up
-- is already present, record the name instead of executing this file again.
-- Do not apply this file from a pull request.
--
-- near_built_up is 1 when WorldCover class 50, or an OpenStreetMap town,
-- sits within the urban buffer. news_matches stores one mainstream article
-- that confirms one fire cluster. Public reads require match_score >= 0.75
-- once this table exists. Unverified rows stay in detections.

ALTER TABLE detections ADD COLUMN near_built_up INTEGER;

CREATE TABLE news_matches (
  id TEXT PRIMARY KEY,
  detection_id TEXT,
  event_id TEXT,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  published_at TEXT,
  match_score REAL NOT NULL,
  place_name TEXT,
  province_code TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (url, event_id)
);

CREATE INDEX idx_news_matches_event ON news_matches (event_id, match_score);
