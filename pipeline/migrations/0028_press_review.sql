-- Press leads are private, may have no position and never trigger push.
CREATE TABLE IF NOT EXISTS press_leads (
 id TEXT PRIMARY KEY NOT NULL,
 province_code TEXT NOT NULL, day TEXT NOT NULL, place TEXT NOT NULL,
 note TEXT NOT NULL, detection_id TEXT REFERENCES detections(id),
 priority INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS press_scope ON press_leads(province_code,priority DESC,day DESC);
CREATE TABLE IF NOT EXISTS press_sources (
 lead_id TEXT NOT NULL REFERENCES press_leads(id), url TEXT NOT NULL, title TEXT NOT NULL,
 PRIMARY KEY(lead_id,url)
);
CREATE TABLE IF NOT EXISTS press_decisions (
 lead_id TEXT PRIMARY KEY NOT NULL REFERENCES press_leads(id),
 incident_id TEXT REFERENCES incidents(id), actor TEXT NOT NULL,
 reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
