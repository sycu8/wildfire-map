-- 0013. The same index is created in 0001_init.sql. CREATE INDEX IF NOT EXISTS
-- can run again. `wrangler d1 migrations apply` records this file name once.
-- `wrangler d1 execute --file` does not. Do not apply this file from a pull request.
--
-- sql/admin-forest/02_urban_unit.sql looks up news_matches through
-- event_detections.detection_id. The index keeps that lookup off a table scan.

CREATE INDEX IF NOT EXISTS idx_event_detections_detection ON event_detections (detection_id);
