CREATE TABLE field_visits (
 id TEXT PRIMARY KEY,
 incident_id TEXT NOT NULL REFERENCES incidents(id),
 province_code TEXT NOT NULL,
 actor TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90),
 lon REAL NOT NULL CHECK(lon BETWEEN -180 AND 180),
 accuracy REAL NOT NULL CHECK(accuracy>0),
 note TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('in_progress','closed')),
 version INTEGER NOT NULL,
 UNIQUE(incident_id,version)
);
