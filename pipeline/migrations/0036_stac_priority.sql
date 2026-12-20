-- Walk highest priority events first and stop after eight missing images.
CREATE INDEX IF NOT EXISTS stac_priority ON fire_events(detection_count DESC, start DESC, id);
