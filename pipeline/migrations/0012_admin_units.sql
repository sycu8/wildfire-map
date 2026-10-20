-- 0012. Additive. ALTER cannot be re-run.
-- `wrangler d1 migrations apply` runs this file once and stores the name in
-- d1_migrations. `wrangler d1 execute --file` does not. When commune_vi is
-- already present, record the name instead of executing this file again.
-- Do not apply this file from a pull request.
--
-- Post-July 2025 units from OpenStreetMap admin_level=6 (ODbL 1.0):
-- commune_kind is xa, phuong, or dac_khu.
-- district_* is the old huyện, thị xã, thị trấn, or district-level thành phố
-- when an OSM place node with that official name sits inside the commune.
-- The 2026-10-18 Geofabrik extract no longer has district polygons.
-- Names are filled by sql/admin-forest, not by this file.

ALTER TABLE detections ADD COLUMN commune_vi TEXT;
ALTER TABLE detections ADD COLUMN commune_en TEXT;
ALTER TABLE detections ADD COLUMN commune_kind TEXT;
ALTER TABLE detections ADD COLUMN district_vi TEXT;
ALTER TABLE detections ADD COLUMN district_en TEXT;
ALTER TABLE detections ADD COLUMN district_kind TEXT;

CREATE INDEX IF NOT EXISTS idx_detections_commune_kind ON detections (commune_kind);
