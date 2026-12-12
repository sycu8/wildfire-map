CREATE TABLE subscriber_sessions (
 token_hash TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE subscriptions (
 id TEXT PRIMARY KEY NOT NULL, token_hash TEXT NOT NULL REFERENCES subscriber_sessions(token_hash),
 province_code TEXT NOT NULL, include_suspected INTEGER NOT NULL DEFAULT 0,
 active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL,
 UNIQUE(token_hash,province_code)
);
CREATE TABLE notification_outbox (
 id TEXT PRIMARY KEY NOT NULL, incident_id TEXT NOT NULL REFERENCES incidents(id), revision INTEGER NOT NULL,
 province_code TEXT NOT NULL, kind TEXT NOT NULL, evidence_state TEXT NOT NULL, fire_kind TEXT NOT NULL,
 created_at TEXT NOT NULL, available_at TEXT NOT NULL,
 UNIQUE(incident_id,revision)
);
CREATE INDEX notification_outbox_scope ON notification_outbox(province_code,created_at);
CREATE TABLE notification_deliveries (
 subscription_id TEXT NOT NULL REFERENCES subscriptions(id), event_id TEXT NOT NULL REFERENCES notification_outbox(id),
 channel TEXT NOT NULL DEFAULT 'in_app' CHECK(channel='in_app'), delivered_at TEXT NOT NULL,
 PRIMARY KEY(subscription_id,event_id,channel)
);
CREATE TRIGGER incident_notification AFTER UPDATE OF evidence_state,is_public ON incidents
WHEN NEW.is_public=1 AND (OLD.evidence_state != NEW.evidence_state OR OLD.is_public=0)
AND (OLD.evidence_state='confirmed' OR julianday(NEW.observed_to)>=julianday('now','-7 days'))
BEGIN
 INSERT OR IGNORE INTO notification_outbox
 (id,incident_id,revision,province_code,kind,evidence_state,fire_kind,created_at,available_at)
 VALUES(NEW.id||':'||NEW.version,NEW.id,NEW.version,NEW.province_code,
 CASE WHEN OLD.evidence_state='confirmed' AND NEW.evidence_state!='confirmed' THEN 'revoked' WHEN NEW.evidence_state='confirmed' THEN 'verified' ELSE 'changed' END,
 NEW.evidence_state,NEW.fire_kind,NEW.updated_at,
 CASE WHEN OLD.evidence_state='confirmed' AND NEW.evidence_state!='confirmed' THEN NEW.updated_at ELSE strftime('%Y-%m-%dT%H:%M:%fZ',NEW.updated_at,'+15 minutes') END);
END;
