-- 0014. Additive. CREATE TABLE IF NOT EXISTS can run again.
-- `wrangler d1 migrations apply` records this file name once.
-- Do not apply this file from a pull request.
--
-- A forest-fire article with a date and a xã, huyện, or tỉnh, and no satellite
-- detection in the match window, is stored here. news_matches stays the link
-- between an article and a detection. Dedup is the article URL.

CREATE TABLE IF NOT EXISTS ground_truth_incidents (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  published_at TEXT,
  commune_vi TEXT,
  district_vi TEXT,
  province_code TEXT,
  place_name TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ground_truth_incidents_published ON ground_truth_incidents (published_at);
