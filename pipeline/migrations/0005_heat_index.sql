-- Heat bins scan a time window and group rounded lon/lat.
CREATE INDEX IF NOT EXISTS idx_detections_time_xy ON detections (acq_datetime_utc, lon, lat);
