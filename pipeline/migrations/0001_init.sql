-- Vietnam wildfire pipeline schema (D1 / SQLite).
--
-- detections: one FIRMS active-fire row, deduped on satellite + time + lat/lon
--   rounded to 1e-4 degrees (lat_e4, lon_e4). The primary key is that same key.
-- fire_events: space-time clusters (1.5 km / 36 h, single-linkage, minPts 1).
-- event_detections: membership.
-- event_daily_stats: per-event UTC-day rollups for the timeline charts.
-- event_detail: weather, forest, admin names, Sentinel-2 keys. Province and
--   district on this table stay null. The province code lives on fire_events
--   and detections (migration 0003).
-- news_links: URL plus a short summary only. This pipeline does not fill it.
-- fwi_cell_state: one row per grid cell, the codes carried into the next day.
-- fwi_daily: each computed local noon (ERA5 history or forecast). Full grids
--   are also written to R2; this table is the queryable copy.

CREATE TABLE detections (
  id TEXT PRIMARY KEY,
  satellite TEXT NOT NULL,
  instrument TEXT NOT NULL,
  acq_datetime_utc TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  lat_e4 INTEGER NOT NULL,
  lon_e4 INTEGER NOT NULL,
  frp REAL,
  confidence TEXT NOT NULL,
  brightness REAL,
  daynight TEXT NOT NULL CHECK (daynight IN ('D', 'N')),
  source TEXT NOT NULL,
  type INTEGER,
  scan REAL,
  track REAL,
  version TEXT,
  brightness_2 REAL,
  ingested_at TEXT NOT NULL,
  UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)
);

CREATE INDEX idx_detections_time ON detections (acq_datetime_utc);
CREATE INDEX idx_detections_lat_lon ON detections (lat, lon);
CREATE INDEX idx_detections_source_time ON detections (source, acq_datetime_utc);

CREATE TABLE fire_events (
  id TEXT PRIMARY KEY,
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  centroid_lat REAL NOT NULL,
  centroid_lon REAL NOT NULL,
  bbox_west REAL NOT NULL,
  bbox_south REAL NOT NULL,
  bbox_east REAL NOT NULL,
  bbox_north REAL NOT NULL,
  detection_count INTEGER NOT NULL,
  max_frp REAL,
  sum_frp REAL NOT NULL,
  est_area_ha REAL NOT NULL,
  province TEXT,
  cluster_eps_km REAL NOT NULL,
  cluster_eps_hours REAL NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_events_time ON fire_events (start, end);
CREATE INDEX idx_events_centroid ON fire_events (centroid_lat, centroid_lon);

CREATE TABLE event_detections (
  event_id TEXT NOT NULL,
  detection_id TEXT NOT NULL,
  PRIMARY KEY (event_id, detection_id)
);

CREATE INDEX idx_event_detections_detection ON event_detections (detection_id);

CREATE TABLE event_daily_stats (
  event_id TEXT NOT NULL,
  day TEXT NOT NULL,
  detection_count INTEGER NOT NULL,
  max_frp REAL,
  sum_frp REAL NOT NULL,
  est_area_ha REAL NOT NULL,
  PRIMARY KEY (event_id, day)
);

CREATE TABLE event_detail (
  event_id TEXT PRIMARY KEY,
  weather_json TEXT,
  forest_type TEXT,
  province TEXT,
  district TEXT,
  imagery_before_key TEXT,
  imagery_after_key TEXT,
  stac_json TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE news_links (
  id TEXT PRIMARY KEY,
  event_id TEXT,
  url TEXT NOT NULL,
  summary TEXT NOT NULL CHECK (length(summary) <= 500),
  source_name TEXT,
  published_at TEXT
);

CREATE TABLE fwi_cell_state (
  cell_id TEXT PRIMARY KEY,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  day TEXT NOT NULL,
  temp_c REAL,
  rh_pct REAL,
  wind_kmh REAL,
  precip_mm REAL,
  ffmc REAL NOT NULL,
  dmc REAL NOT NULL,
  dc REAL NOT NULL,
  isi REAL NOT NULL,
  bui REAL NOT NULL,
  fwi REAL NOT NULL,
  class TEXT NOT NULL CHECK (class IN ('low', 'moderate', 'high', 'very_high', 'extreme')),
  updated_at TEXT NOT NULL
);

CREATE TABLE fwi_daily (
  cell_id TEXT NOT NULL,
  day TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  temp_c REAL,
  rh_pct REAL,
  wind_kmh REAL,
  precip_mm REAL,
  ffmc REAL NOT NULL,
  dmc REAL NOT NULL,
  dc REAL NOT NULL,
  isi REAL NOT NULL,
  bui REAL NOT NULL,
  fwi REAL NOT NULL,
  class TEXT NOT NULL CHECK (class IN ('low', 'moderate', 'high', 'very_high', 'extreme')),
  kind TEXT NOT NULL CHECK (kind IN ('era5', 'forecast')),
  PRIMARY KEY (cell_id, day, kind)
);

CREATE INDEX idx_fwi_daily_day ON fwi_daily (day, kind);
