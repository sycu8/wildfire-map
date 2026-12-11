"""Restore a D1 SQL export into a NEW local file, then audit without changing production."""
import argparse
import json
import sqlite3
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--sql", required=True)
parser.add_argument("--db", required=True)
parser.add_argument("--out", required=True)
args = parser.parse_args()
target = Path(args.db)
if target.exists():
    raise SystemExit("Refusing to overwrite an existing database")
db = sqlite3.connect(target)
db.execute("PRAGMA journal_mode=OFF")  # disposable local restore only
db.execute("PRAGMA synchronous=OFF")
db.execute("BEGIN")
statement = ""
count = 0
try:
    with open(args.sql, encoding="utf-8") as stream:
        for line in stream:
            statement += line
            if sqlite3.complete_statement(statement):
                db.execute(statement)
                statement = ""
                count += 1
                if count % 100000 == 0:
                    print(json.dumps({"restored_statements": count}), flush=True)
    if statement.strip():
        raise ValueError("Incomplete SQL statement at end of backup")
    db.commit()
    integrity = db.execute("PRAGMA quick_check").fetchone()[0]
    foreign_keys = db.execute("PRAGMA foreign_key_check").fetchmany(10)
    db.row_factory = sqlite3.Row
    def query(sql):
        return [dict(row) for row in db.execute(sql)]
    report = {
        "integrity": integrity,
        "foreign_key_errors_sample": [list(row) for row in foreign_keys],
        "tables": query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"),
        "totals": query("SELECT COUNT(*) observations, MIN(acq_datetime_utc) first_observation, MAX(acq_datetime_utc) last_observation, SUM(landcover_class IS NULL) missing_landcover FROM detections"),
        "source_months": query("SELECT source, substr(acq_datetime_utc,1,7) month, COUNT(*) observations, COUNT(DISTINCT substr(acq_datetime_utc,1,10)) observed_days, SUM(landcover_class IS NULL) missing_landcover FROM detections GROUP BY source,month ORDER BY month,source"),
        "filter_reasons": query("SELECT COALESCE(filter_reason,'retained') reason, COUNT(*) observations, SUM(landcover_class IN (10,95)) forest FROM detections GROUP BY filter_reason ORDER BY observations DESC"),
        "coverage_records": query("SELECT job,source,status,started_at,detail FROM pipeline_runs WHERE job='backfill' AND source='coverage' ORDER BY id DESC LIMIT 1"),
        "caveat": "Observation counts and observed days are not evidence of successful zero-detection fetches or continuous coverage. Filter counts are not accuracy estimates.",
    }
    Path(args.out).write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"integrity": integrity, "foreign_key_errors": len(foreign_keys), "totals": report["totals"], "report": args.out}), flush=True)
finally:
    db.close()
