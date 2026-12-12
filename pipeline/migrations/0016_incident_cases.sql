-- Additive case records. Satellite regroup/backfill must never rewrite these tables.
CREATE TABLE incidents (
 id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, province_code TEXT NOT NULL,
 lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90), lon REAL NOT NULL CHECK(lon BETWEEN -180 AND 180),
 observed_from TEXT NOT NULL, observed_to TEXT NOT NULL,
 evidence_state TEXT NOT NULL DEFAULT 'suspected' CHECK(evidence_state IN ('suspected','confirmed','not_fire','insufficient')),
 fire_kind TEXT NOT NULL DEFAULT 'unknown' CHECK(fire_kind IN ('forest','other','unknown')),
 work_status TEXT NOT NULL DEFAULT 'unassigned' CHECK(work_status IN ('unassigned','in_progress','closed')),
 assignee_id TEXT, version INTEGER NOT NULL DEFAULT 0, is_public INTEGER NOT NULL DEFAULT 0 CHECK(is_public IN (0,1)),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX incidents_province_updated ON incidents(province_code, updated_at DESC, id DESC);
CREATE INDEX incidents_public_updated ON incidents(is_public, updated_at DESC, id DESC);
CREATE INDEX incidents_state_updated ON incidents(evidence_state, updated_at DESC, id DESC);
CREATE TABLE incident_observations (
 detection_id TEXT PRIMARY KEY NOT NULL REFERENCES detections(id),
 incident_id TEXT NOT NULL REFERENCES incidents(id)
);
CREATE INDEX incident_observations_case ON incident_observations(incident_id);
CREATE TABLE incident_evidence (
 id TEXT PRIMARY KEY NOT NULL, incident_id TEXT NOT NULL REFERENCES incidents(id),
 kind TEXT NOT NULL CHECK(kind IN ('news','field','document','report')),
 title TEXT NOT NULL, url TEXT, observed_at TEXT, added_by TEXT NOT NULL,
 public INTEGER NOT NULL DEFAULT 0 CHECK(public IN (0,1)), created_at TEXT NOT NULL
);
CREATE INDEX incident_evidence_case ON incident_evidence(incident_id);
CREATE TABLE incident_actions (
 id TEXT PRIMARY KEY NOT NULL, incident_id TEXT NOT NULL REFERENCES incidents(id),
 expected_version INTEGER NOT NULL, request_id TEXT NOT NULL, actor_id TEXT NOT NULL,
 unit TEXT NOT NULL, action TEXT NOT NULL, reason TEXT NOT NULL,
 before_json TEXT NOT NULL, after_json TEXT NOT NULL, evidence_json TEXT NOT NULL, payload_hash TEXT NOT NULL,
 public_summary TEXT, created_at TEXT NOT NULL,
 UNIQUE(actor_id, request_id, incident_id)
);
CREATE INDEX incident_actions_case ON incident_actions(incident_id, created_at, id);
CREATE UNIQUE INDEX incident_create_request ON incident_actions(actor_id,request_id) WHERE action='create';
CREATE TRIGGER incident_action_version BEFORE INSERT ON incident_actions
WHEN NEW.expected_version != (SELECT version FROM incidents WHERE id=NEW.incident_id)
BEGIN SELECT RAISE(ABORT, 'incident_conflict'); END;
CREATE TABLE incident_links (
 from_id TEXT NOT NULL REFERENCES incidents(id), to_id TEXT NOT NULL REFERENCES incidents(id),
 relation TEXT NOT NULL CHECK(relation IN ('merged_into','split_from')), created_at TEXT NOT NULL,
 PRIMARY KEY(from_id,to_id,relation), CHECK(from_id != to_id)
);
CREATE TABLE ops_memberships (
 email TEXT NOT NULL, province_code TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('officer','reviewer','admin')),
 unit TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 PRIMARY KEY(email,province_code,role)
);
CREATE TABLE ops_membership_audit (
 id TEXT PRIMARY KEY NOT NULL, actor_id TEXT NOT NULL, subject TEXT NOT NULL,
 province_code TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL, created_at TEXT NOT NULL
);
