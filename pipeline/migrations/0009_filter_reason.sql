-- Audit columns for the public forest filter.
-- Numbered 0009. 0006_daily_stats_day.sql is #14, 0007_province_notices.sql
-- is #21, and 0008_province_daily_stats.sql is #27. Main stops at 0005_heat_index.sql.
-- Additive only: two nullable columns and indexes. No drops, no table rewrite.
-- Public reads search the time index twice: `filter_reason IS NULL`, then
-- `filter_reason = ''`. An OR of those two scans the index. A known province
-- is required. A request does not scan detections to decide which cells are
-- year-round. A null reason with no province is not public: the read hides it
-- until the fill script stores outside_vn. An empty reason counts as public.
-- filter_reason is outside_vn, non_vegetation, cropland, built_up, not_forest,
-- persistent, or duplicate. A null landcover_class is unknown and stays public
-- when the province is known (filter_reason NULL, label heat). There is no
-- no_landcover reason.
-- persistent is year-round heat inside a rolling 12-month window (at least 8
-- distinct months, not concentrated in February–April). Repeat seasons across
-- years are not persistent. Ingest writes both columns for the rows it inserts.
-- The full history pass is scripts/fill-filter-reason.ts, not the firms cron.
-- label is heat, likely_fire, or agricultural_burning on a public row.
--
-- Re-run after a partial failure: SQLite has no ADD COLUMN IF NOT EXISTS.
-- CREATE INDEX below is IF NOT EXISTS. scripts/apply-guarded-migration.ts
-- skips an ADD COLUMN whose name is already on the table, then creates any
-- index that is still missing. Applying this file twice that way succeeds.
-- TA applies this file after QA PASS. Do not apply it from a pull request.

ALTER TABLE detections ADD COLUMN filter_reason TEXT;
ALTER TABLE detections ADD COLUMN label TEXT;

CREATE INDEX IF NOT EXISTS idx_detections_filter_reason ON detections (filter_reason);
CREATE INDEX IF NOT EXISTS idx_detections_filter_reason_time ON detections (filter_reason, acq_datetime_utc);
