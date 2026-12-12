CREATE TABLE reports (
 id TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL UNIQUE, receipt_hash TEXT NOT NULL,
 payload_hash TEXT NOT NULL, province_code TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
 observed_at TEXT NOT NULL, description TEXT NOT NULL, public_description TEXT,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','withdrawn')),
 incident_id TEXT REFERENCES incidents(id), version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE INDEX reports_scope_state ON reports(province_code,state,created_at DESC);
CREATE TABLE report_media (
 id TEXT PRIMARY KEY NOT NULL, report_id TEXT NOT NULL REFERENCES reports(id),
 original_key TEXT NOT NULL, clean_key TEXT NOT NULL, sha256 TEXT NOT NULL,
 width INTEGER NOT NULL, height INTEGER NOT NULL
);
CREATE INDEX report_media_report ON report_media(report_id);
CREATE TABLE report_actions (
 id TEXT PRIMARY KEY NOT NULL, report_id TEXT NOT NULL REFERENCES reports(id),
 expected_version INTEGER NOT NULL, request_id TEXT NOT NULL, actor_id TEXT NOT NULL,
 action TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, payload_hash TEXT NOT NULL, outcome_json TEXT NOT NULL,
 UNIQUE(actor_id,request_id)
);
CREATE TRIGGER report_action_version BEFORE INSERT ON report_actions
WHEN NEW.expected_version != (SELECT version FROM reports WHERE id=NEW.report_id)
BEGIN SELECT RAISE(ABORT,'report_conflict'); END;
CREATE TABLE submission_tokens(token_hash TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE community_rate_limits(key TEXT PRIMARY KEY NOT NULL, n INTEGER NOT NULL, expires_at TEXT NOT NULL);
