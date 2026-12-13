-- Keep the original coarse fire_kind for old clients. Machine hints are never decisions.
ALTER TABLE incidents ADD COLUMN incident_type TEXT NOT NULL DEFAULT 'unknown'
 CHECK(incident_type IN ('forest','crop','clearing','waste','building','industrial','other','unknown'));
ALTER TABLE incidents ADD COLUMN suggested_type TEXT NOT NULL DEFAULT 'unknown'
 CHECK(suggested_type IN ('forest','crop','clearing','waste','building','industrial','other','unknown'));
UPDATE incidents SET incident_type=fire_kind WHERE evidence_state='confirmed';
CREATE INDEX incidents_type_public ON incidents(incident_type,is_public,updated_at);
CREATE INDEX IF NOT EXISTS review_event_area ON fire_events(province,end DESC,id);
CREATE INDEX IF NOT EXISTS review_detection_area ON detections(province,acq_datetime_utc DESC);
-- Retain revisions for changes that supersede an earlier alert. Only eligible forest
-- decisions and explicit revocations can be delivered to forest subscribers.
DROP TRIGGER incident_notification;
CREATE TRIGGER incident_notification AFTER UPDATE OF evidence_state,is_public,fire_kind ON incidents
WHEN NEW.is_public=1 AND (OLD.evidence_state != NEW.evidence_state OR OLD.fire_kind != NEW.fire_kind OR OLD.is_public=0)
AND (julianday(NEW.observed_to)>=julianday('now','-7 days')
 OR EXISTS(SELECT 1 FROM notification_outbox WHERE incident_id=NEW.id AND kind='verified'))
BEGIN
 INSERT OR IGNORE INTO notification_outbox
 (id,incident_id,revision,province_code,kind,evidence_state,fire_kind,created_at,available_at)
 VALUES(NEW.id||':'||NEW.version,NEW.id,NEW.version,NEW.province_code,
 CASE WHEN OLD.is_public=1 AND OLD.evidence_state='confirmed' AND OLD.fire_kind='forest'
      AND (NEW.evidence_state!='confirmed' OR NEW.fire_kind!='forest') THEN 'revoked'
      WHEN NEW.evidence_state='confirmed' AND NEW.fire_kind='forest' THEN 'verified' ELSE 'changed' END,
 NEW.evidence_state,NEW.fire_kind,NEW.updated_at,
 CASE WHEN OLD.evidence_state='confirmed' AND OLD.fire_kind='forest' THEN NEW.updated_at
 ELSE strftime('%Y-%m-%dT%H:%M:%fZ',NEW.updated_at,'+15 minutes') END);
END;
