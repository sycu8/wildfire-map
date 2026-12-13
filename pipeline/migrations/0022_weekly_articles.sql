CREATE TABLE IF NOT EXISTS weekly_articles (
  week TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('writing','failed','draft','published','rejected')),
  attempts INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  lead TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  refs TEXT NOT NULL DEFAULT '[]',
  cover TEXT,
  failure TEXT,
  reviewer TEXT,
  published_at TEXT,
  changed TEXT NOT NULL,
  CHECK (state != 'published' OR (reviewer IS NOT NULL AND published_at IS NOT NULL AND cover IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS weekly_public ON weekly_articles(state,published_at DESC);
CREATE TABLE IF NOT EXISTS weekly_reviews (
  week TEXT NOT NULL, version INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, changed TEXT NOT NULL,
  PRIMARY KEY(week,version)
);
CREATE TRIGGER IF NOT EXISTS weekly_review_history AFTER UPDATE ON weekly_articles
WHEN NEW.version > OLD.version AND NEW.reviewer IS NOT NULL
BEGIN
  INSERT INTO weekly_reviews VALUES(NEW.week,NEW.version,NEW.reviewer,NEW.state,NEW.changed);
END;
