-- The default forest view can stop at the first page in timestamp order.
CREATE INDEX IF NOT EXISTS forest_time_page ON detections(filter_reason, acq_datetime_utc DESC, id DESC)
WHERE landcover_class IN (10, 95) AND province IS NOT NULL AND (near_built_up IS NULL OR near_built_up = 0);
CREATE INDEX IF NOT EXISTS missing_cover_time ON detections(acq_datetime_utc) WHERE landcover_class IS NULL;
CREATE INDEX IF NOT EXISTS run_last_success ON pipeline_runs(job, status, finished_at DESC, id DESC);
