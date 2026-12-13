-- Advisory data only. No incident mutations or notification triggers.
CREATE TABLE IF NOT EXISTS press_audits(
 lead_id TEXT PRIMARY KEY REFERENCES press_leads(id),
 checked_sources INTEGER NOT NULL, hosts INTEGER NOT NULL, flags TEXT NOT NULL,
 score INTEGER NOT NULL, checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS incident_impacts(
 incident_id TEXT PRIMARY KEY REFERENCES incidents(id),
 area_ha REAL NOT NULL CHECK(area_ha>=0 AND area_ha<=35000000),
 evidence_id TEXT NOT NULL REFERENCES incident_evidence(id)
);
CREATE TABLE IF NOT EXISTS usage_daily(
 day TEXT NOT NULL, event TEXT NOT NULL, n INTEGER NOT NULL,
 PRIMARY KEY(day,event)
);
CREATE INDEX IF NOT EXISTS reports_review_link ON reports(observation_id,province_code,state);
