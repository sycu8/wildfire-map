-- Official notices shown on /tinh/{slug}.
-- This file is not applied by the change that adds it. Apply it in QA.
CREATE TABLE IF NOT EXISTS province_notices (
  id INTEGER PRIMARY KEY,
  province_slug TEXT NOT NULL,
  title_vi TEXT NOT NULL,
  title_en TEXT NOT NULL,
  body_vi TEXT NOT NULL,
  body_en TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_name TEXT NOT NULL,
  published_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_province_notices_slug_published
  ON province_notices (province_slug, published_at DESC, id DESC);
