-- Province codes from Decision 19/2025/QĐ-TTg, the 34 units in Resolution
-- 202/2025/QH15 (in force 2025-07-01). Apply after 0001_init.sql.
-- detections.province is filled by the backfill import (point-in-polygon).
-- Null means the point is outside every province polygon.
-- fire_events.province already exists; this index is for the map filter.

ALTER TABLE detections ADD COLUMN province TEXT;

CREATE INDEX idx_detections_province ON detections (province);
CREATE INDEX idx_events_province ON fire_events (province);
