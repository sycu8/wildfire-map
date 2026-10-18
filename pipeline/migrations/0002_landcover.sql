-- ESA WorldCover 10 m labels. Apply after 0001_init.sql.
-- landcover_class is the WorldCover code at the detection (10 tree, 40 cropland, ...).
-- forest_fraction is the share of member detections in class 10 or 95.
-- dominant_landcover is the majority class. cropland_burn is 1 when class 40
-- dominates or is at least half the samples, so the map can separate field burns.
-- Null means the offline WorldCover script has not sampled that row.

ALTER TABLE detections ADD COLUMN landcover_class INTEGER;

ALTER TABLE fire_events ADD COLUMN forest_fraction REAL;
ALTER TABLE fire_events ADD COLUMN dominant_landcover INTEGER;
ALTER TABLE fire_events ADD COLUMN cropland_burn INTEGER;

CREATE INDEX idx_detections_landcover ON detections (landcover_class);
CREATE INDEX idx_events_cropland ON fire_events (cropland_burn);
