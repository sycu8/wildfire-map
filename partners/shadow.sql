-- Only for the separate ft-shadow database. Aggregate counts, no source IDs.
CREATE TABLE IF NOT EXISTS campaign (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1), start_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS samples (
  kind TEXT NOT NULL CHECK (kind IN ('live','daily')),
  slot INTEGER NOT NULL, sampled_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','review','partial','mismatch','failure')),
  report TEXT NOT NULL CHECK (json_valid(report)),
  PRIMARY KEY(kind,slot)
) WITHOUT ROWID;
