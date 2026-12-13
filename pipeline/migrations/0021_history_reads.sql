-- Keep time range coverage checks off the full detection rows.
CREATE INDEX IF NOT EXISTS detection_time_coverage ON detections(acq_datetime_utc,landcover_class);
-- Cover heat and province totals. Public point lists can reject candidates
-- before reading the rest of the observation from the table.
CREATE INDEX IF NOT EXISTS detection_forest_window
 ON detections(filter_reason,landcover_class,acq_datetime_utc,near_built_up,province,label,id,lon,lat,frp)
 WHERE landcover_class IN (10, 95);
