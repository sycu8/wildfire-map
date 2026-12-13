ALTER TABLE subscriptions ADD COLUMN commune TEXT;
ALTER TABLE notification_outbox ADD COLUMN commune TEXT;
CREATE INDEX outbox_unmapped ON notification_outbox(created_at) WHERE commune IS NULL;
CREATE TABLE push_devices (
 token_hash TEXT PRIMARY KEY REFERENCES subscriber_sessions(token_hash) ON DELETE CASCADE,
 endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, opted_at TEXT NOT NULL
);
CREATE TABLE push_attempts (
 subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL REFERENCES notification_outbox(id),
 attempts INTEGER NOT NULL, retry_at TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(subscription_id,event_id)
);
CREATE TABLE cleanup_state (name TEXT PRIMARY KEY,cursor TEXT);
CREATE INDEX IF NOT EXISTS report_original ON report_media(original_key);
CREATE INDEX IF NOT EXISTS report_clean ON report_media(clean_key);
CREATE INDEX session_expiry ON subscriber_sessions(expires_at);
CREATE INDEX report_queue ON reports(province_code,state,created_at);
