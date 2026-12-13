-- A community suggestion is never an incident decision.
ALTER TABLE reports ADD COLUMN observation_id TEXT REFERENCES detections(id);
ALTER TABLE reports ADD COLUMN reported_type TEXT NOT NULL DEFAULT 'unknown'
 CHECK(reported_type IN ('forest','crop','clearing','waste','building','industrial','other','unknown'));
CREATE INDEX reports_observation ON reports(observation_id) WHERE observation_id IS NOT NULL;
