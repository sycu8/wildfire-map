-- A source review is separate from the ranger's evidence_state.
CREATE TABLE press_followups (
 lead_id TEXT PRIMARY KEY NOT NULL REFERENCES press_leads(id),
 batch_id TEXT NOT NULL, seq INTEGER NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN ('approved','recheck')),
 incident_id TEXT UNIQUE REFERENCES incidents(id),
 start_day TEXT NOT NULL, locality TEXT NOT NULL,
 findings TEXT NOT NULL, next_step TEXT NOT NULL,
 original_detection_id TEXT, candidate_id TEXT REFERENCES detections(id),
 actor TEXT NOT NULL, created_at TEXT NOT NULL,
 CHECK ((decision='approved')=(incident_id IS NOT NULL)),
 UNIQUE(batch_id,seq)
);
