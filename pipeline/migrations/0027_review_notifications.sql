-- The pending report itself is the durable queue. Never publish a report to subscriber feeds.
CREATE INDEX reports_pending_hotspots ON reports(created_at,province_code)
 WHERE observation_id IS NOT NULL AND state='pending';
CREATE TABLE review_devices (
 id TEXT PRIMARY KEY, email TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE,
 p256dh TEXT NOT NULL, auth TEXT NOT NULL, opted_at TEXT NOT NULL
);
CREATE TABLE review_deliveries (
 device_id TEXT NOT NULL REFERENCES review_devices(id) ON DELETE CASCADE,
 report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
 attempts INTEGER NOT NULL, retry_at TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(device_id,report_id)
);
