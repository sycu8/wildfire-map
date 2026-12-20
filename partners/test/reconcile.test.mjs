import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { compareObservations, reconcileWeek } from "../reconcile.mjs";

const time = "2025-12-15T00:15:00Z", end = Date.parse("2025-12-17T17:00:00Z");
const point = { time, lat: 21.39, lon: 103.22, province: "11" };
const first = { ...point, id: "private-id" };

test("the national total can conceal a provincial reassignment", () => {
  const p = { ...point, key: 1, province: "14", match: first.id, firmsProvince: "11" };
  const report = compareObservations([first], [p], end);
  assert.equal(report.summary.legacy, 1);
  assert.equal(report.summary.candidate, 1);
  assert.deepEqual(report.transfers, { "14/11": 1 });
  assert.equal(report.summary.unexplained, 0);
  assert.equal(report.provinces.length, 34);
  assert.doesNotMatch(JSON.stringify(report), /private-id|21\.39|103\.22|2025-12-15/);
  // Missing metadata must not cancel out across provinces.
  assert.ok(compareObservations([first], [{...p, firmsProvince: undefined}], end).summary.unexplained);
});

test("held references, near-built exclusions and invalid locations are distinct", () => {
  const input = [
    { ...point, key: 1, nearBuilt: true, match: first.id, firmsProvince: "11" },
    { ...point, key: 2, nearBuilt: true },
    { ...point, key: 3 },
    { ...point, key: 4, lat: 41 },
  ];
  const { summary } = compareObservations([first], input, end);
  assert.equal(summary.heldRefs, 3);
  assert.equal(summary.nearBuilt, 1);
  assert.equal(summary.ambiguous, 1);
  assert.equal(summary.quality, 1);
  assert.equal(summary.candidate, 1);
  assert.equal(summary.unexplained, 0);
  assert.throws(() => compareObservations([{...first, province: "00"}], [], end));
});

test("read-only D1 queries use half-open local days and protect raw values", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE detections(id TEXT,lat REAL,lon REAL,province TEXT,acq_datetime_utc TEXT,
    satellite TEXT,landcover_class INTEGER,filter_reason TEXT,near_built_up INTEGER);
    CREATE INDEX idx_detections_landcover ON detections(landcover_class);
    CREATE INDEX detection_forest_window ON detections(filter_reason,landcover_class,acq_datetime_utc,near_built_up,province,id,lon,lat)
      WHERE landcover_class IN (10,95);
    CREATE TABLE pcccr_observations(source_id INTEGER,lat REAL,lon REAL,province TEXT,
      acquired_utc TEXT,satellite TEXT,wgs84 INTEGER,detection_id TEXT,day TEXT);
    INSERT INTO detections VALUES('private-id',21.39,103.22,'11','2025-12-10T17:00:00Z','N20',10,NULL,0),
      ('empty-reason',21.39,103.22,'11','2025-12-11T17:00:00Z','N20',95,'',NULL),
      ('filtered',21.39,103.22,'11','2025-12-11T17:00:00Z','N20',10,'urban_unit',0),
      ('built',21.39,103.22,'11','2025-12-11T17:00:00Z','N20',10,NULL,1),
      ('outside',21.39,103.22,'11','2025-12-17T17:00:00Z','N20',10,NULL,0);
    INSERT INTO pcccr_observations VALUES(1,21.39,103.22,'14','2025-12-10T17:00:00Z','N20',1,'private-id','2025-12-11');
    PRAGMA query_only = ON;`);
  let plan = [];
  const source = {prepare(sql) {
    if (sql.includes("FROM detections WHERE")) {
      plan = db.prepare("EXPLAIN QUERY PLAN " + sql).all().map(row => row.detail);
    }
    const stmt = db.prepare(sql);
    return {bind(...args) {return {all() {
      const params = Object.fromEntries(args.map((v,i) => ["?"+(i+1),v]));
      return {results: sql.includes("?1") ? stmt.all(params) : stmt.all(...args)};
    }}}};
  }};
  const report = await reconcileWeek(source, "2025-12-17");
  assert.equal(plan.filter(x => /detection_forest_window.*acq_datetime_utc>/.test(x)).length, 2);
  assert.equal(report.days.length, 7);
  assert.equal(report.days[0].overlaps, 1);
  assert.equal(report.days[6].candidate, 0);
  assert.equal(report.summary.candidate, 2);
  assert.equal(report.summary.unexplained, 0);
  assert.doesNotMatch(JSON.stringify(report), /private-id|21\.39|103\.22/);
  await assert.rejects(reconcileWeek(source, "2025-02-29"));
  await assert.rejects(reconcileWeek(source, "2999-01-01"));
  db.close();
});
