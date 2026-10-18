-- Public (filtered) totals on event_daily_stats.
-- Numbered 0010. 0009 is filter_reason. 0008_province_daily_stats.sql is #27.
-- 0006 is #14's day index and 0007 is #21 province notices.
-- Five-year /api/stats sums these columns. It does not sum detection_count,
-- which still counts every member, including rows the map hides.
-- The event swap and npm run rebuild:daily-stats write them from detections
-- whose filter_reason is null or empty. fill-filter does not update this table.
-- A day with no public detection stores 0, not NULL. A null
-- public_detection_count is not a fallback to the raw count.
-- Additive. No drops, no table rewrite. These three statements are
-- ALTER TABLE ADD COLUMN. SQLite has no ADD COLUMN IF NOT EXISTS, so there
-- is no idempotent form of them. `wrangler d1 migrations apply` runs this
-- file once and stores `0010_public_daily_stats.sql` in d1_migrations.
-- `wrangler d1 execute --file` does not store that row, and a later apply
-- would try the ALTER again. When the columns are already present, record
-- the name instead of executing this file again. See docs/deploy.md.
-- TA applies this file after QA PASS. Do not apply it from a pull request.

ALTER TABLE event_daily_stats ADD COLUMN public_detection_count INTEGER;
ALTER TABLE event_daily_stats ADD COLUMN public_sum_frp REAL;
ALTER TABLE event_daily_stats ADD COLUMN public_max_frp REAL;
