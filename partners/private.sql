-- Apply only to the existing ingestion DB. Never bind this database to MCP.
CREATE TABLE IF NOT EXISTS ft_identity(
 ref TEXT PRIMARY KEY, public_id TEXT NOT NULL, seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ft_seen ON ft_identity(seen);
CREATE TABLE IF NOT EXISTS ft_hold(ref TEXT PRIMARY KEY, reason TEXT NOT NULL, seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ft_lock(id INTEGER PRIMARY KEY, owner TEXT, until_ms INTEGER);
CREATE TABLE IF NOT EXISTS ft_run(at_ms INTEGER PRIMARY KEY, finished_ms INTEGER, rows_published INTEGER, held INTEGER);
