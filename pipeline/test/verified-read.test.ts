import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { D1FireRead } from "../src/store/read.ts";
import { fixturePath } from "./helpers.ts";

function asD1(db: DatabaseSync, onRows?: (sql: string, count: number) => void): D1Database {
  return {
    prepare(sql: string) {
      const query = async (args: unknown[]) => {
        const values: unknown[] = [];
        const rewritten = sql.replace(/\?(\d+)/g, (_match, index: string) => {
          values.push(args[Number(index) - 1]);
          return "?";
        });
        const results = db.prepare(rewritten).all(...(values as never[])) as Record<string, unknown>[];
        onRows?.(sql, results.length);
        return { results };
      };
      return {
        bind(...args: unknown[]) {
          return { all: () => query(args) };
        },
        all: () => query([]),
      };
    },
  } as unknown as D1Database;
}

function seed(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0008_province_daily_stats.sql", "0009_filter_reason.sql", "0011_verified_fires.sql"]) {
    db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  }
  const insert = db.prepare(
    `INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
      daynight, source, type, province, landcover_class, filter_reason, ingested_at
    ) VALUES (?, 'N', 'VIIRS', '2026-10-10T02:00:00Z', ?, ?, ?, ?, 8, 'n', 'D', 'VIIRS_SNPP_NRT', 0, '14', 10, ?, '2026-10-10T03:00:00Z')`,
  );
  insert.run("yes", 21.3, 103.9, 213000, 1039000, null);
  insert.run("no", 21.31, 103.91, 213100, 1039100, null);
  db.exec("UPDATE detections SET label = 'likely_fire' WHERE id = 'no'");
  insert.run("town", 21.32, 103.92, 213200, 1039200, "urban");
  insert.run("edge", 21.34, 103.94, 213400, 1039400, null);
  db.exec("UPDATE detections SET near_built_up = 1 WHERE id = 'edge'");
  const event = db.prepare(
    `INSERT INTO fire_events (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES (?, '2026-10-10T00:00:00Z', '2026-10-10T06:00:00Z', 21.3, 103.9, 103, 21, 104, 22, 1, 8, 8, 1, '14', 1.5, 36, '2026-10-10T03:00:00Z')`,
  );
  event.run("e-yes");
  event.run("e-no");
  event.run("e-town");
  db.exec(`INSERT INTO event_detections (event_id, detection_id) VALUES ('e-yes', 'yes'), ('e-no', 'no'), ('e-town', 'town')`);
  const match = db.prepare(
    `INSERT INTO news_matches (
      id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at
    ) VALUES (?, ?, ?, ?, ?, 'VnExpress', '2026-10-10T03:00:00Z', ?, 'muong la', '14', '2026-10-10T04:00:00Z')`,
  );
  match.run("m-yes", "yes", "e-yes", "https://vnexpress.net/chay-rung-son-la", "Cháy rừng tại huyện Mường La", 0.91);
  match.run("m-http", "yes", "e-yes", "http://tuoitre.vn/chay-rung", "Cháy rừng qua http", 0.8);
  match.run("m-js", "yes", "e-yes", "javascript:alert(1)", "script", 0.99);
  match.run("m-data", "yes", "e-yes", "data:text/html,hi", "data", 0.99);
  match.run("m-no", "no", "e-no", "https://tuoitre.vn/chua-du", "Cháy rừng tại Sơn La", 0.5);
  match.run("m-town", "town", "e-town", "https://thanhnien.vn/thi-tran", "Cháy rừng gần thị trấn", 0.95);
  insert.run("js-only", 21.33, 103.93, 213300, 1039300, null);
  event.run("e-js");
  db.exec(`INSERT INTO event_detections (event_id, detection_id) VALUES ('e-js', 'js-only')`);
  match.run("m-js-only", "js-only", "e-js", "javascript:alert(2)", "script only", 0.99);
  return db;
}

describe("verified public read", () => {
  it("maps original coordinates with the same IDs and scope as public detections", async () => {
    const db = seed();
    const args = {start:"2026-10-01T00:00:00Z",end:"2026-10-11T00:00:00Z",bbox:null,limit:100};
    for (const selected of [false, true]) {
      const read = new D1FireRead(asD1(db),selected);
      const rows = await read.mapPoints(args);
      const expected = (await read.queryFires(args)).map(p => [p.lon,p.lat,p.frp,p.id,p.province_code]);
      expect(rows?.sort()).toEqual(expected.sort());
      expect(rows).toContainEqual([103.9,21.3,8,"yes","14"]);
      expect(await read.mapPoints({...args,bbox:{minLat:12,maxLat:16,minLon:108,maxLon:109}})).toEqual([]);
    }
  });
  it("replaces linked observations with public cases only in suspected mode", async () => {
    const db = seed();
    db.exec(readFileSync(fixturePath("migrations/0016_incident_cases.sql"), "utf8"));
    db.exec(`INSERT INTO incidents(id,title,province_code,lat,lon,observed_from,observed_to,evidence_state,fire_kind,is_public,created_at,updated_at)
      VALUES ('c','Example','14',21,104,'2026-10-10','2026-10-10','confirmed','forest',1,'2026-10-10','2026-10-10');
      INSERT INTO incident_observations VALUES ('yes','c');`);
    const range = {start:"2026-10-01T00:00:00Z",end:"2026-10-11T00:00:00Z",bbox:null,limit:10};
    const read = new D1FireRead(asD1(db),true);
    expect((await read.queryFires(range)).map(p => p.id)).toEqual(["no"]);
    expect(await read.countFires(range)).toBe(1);
    expect(await read.getFire("yes")).toBeNull();
    expect(await read.verifiedFires(range)).toEqual([]);
    expect((await read.counts(range.start,range.end))[0].count).toBe(1);
    expect((await new D1FireRead(asD1(db)).queryFires(range)).some(p=>p.id==="yes")).toBe(true);
    db.exec("UPDATE incidents SET is_public=0");
    expect(await read.countFires(range)).toBe(2);
  });
  it("shares schema and land-cover scans across concurrent history reads", async () => {
    const queries: string[] = [];
    const read = new D1FireRead(asD1(seed(), sql => { queries.push(sql); }));
    const scope = {start: "2026-10-01T00:00:00Z", end: "2026-10-11T00:00:00Z", bbox: null};
    await Promise.all([
      read.queryFires({...scope, limit: 1}), read.countFires(scope),
      read.verifiedFires(scope), read.landcoverPending(scope.start, scope.end),
    ]);
    expect(queries.filter(sql => sql.startsWith("PRAGMA table_info"))).toHaveLength(1);
    expect(queries.filter(sql => sql.includes("AS missing"))).toHaveLength(1);
    expect(queries.filter(sql => sql.includes("FROM sqlite_master"))).toHaveLength(1);
  });
  it("limits rows inside SQL while retaining the exact filtered total", async () => {
    const transferred: number[] = [];
    const read = new D1FireRead(asD1(seed(), (sql, count) => {
      if (sql.startsWith("SELECT * FROM (")) transferred.push(count);
    }));
    const scope = {start: "2026-10-01T00:00:00Z", end: "2026-10-11T00:00:00Z", bbox: null};
    expect((await read.queryFires({...scope, limit: 1})).map(row => row.id)).toEqual(["yes"]);
    expect(transferred).toEqual([1]);
    expect(await read.countFires(scope)).toBe(3);
    expect((await read.queryFires({...scope, limit: 10}))).toHaveLength(3);
    expect((await read.counts(scope.start, scope.end))[0]?.count).toBe(3);
  });
  it("shows corroborated news and high-confidence satellite fires", async () => {
    const read = new D1FireRead(asD1(seed()), true);
    const fires = await read.queryFires({
      start: "2026-10-01T00:00:00Z",
      end: "2026-10-11T00:00:00Z",
      bbox: null,
      limit: 20,
    });
    expect(fires.map((fire) => fire.id)).toEqual(["yes", "no"]);
    expect(fires[0]?.verified).toBe(true);
    expect(await read.countFires({ start: "2026-10-01T00:00:00Z", end: "2026-10-11T00:00:00Z", bbox: null })).toBe(2);
    const counts = await read.counts("2026-10-01T00:00:00Z", "2026-10-11T00:00:00Z");
    expect(counts).toEqual([{ province_code: "14", count: 2, frp_sum: 16, frp_max: 8 }]);
    expect(await read.totalsFrom("2021-01-01T00:00:00Z", "2026-10-11T00:00:00Z")).toBe("detections");
    const shown = await read.getFire("yes");
    expect(shown?.news.map((item) => item.url)).toEqual([
      "https://vnexpress.net/chay-rung-son-la",
      "http://tuoitre.vn/chay-rung",
    ]);
    expect(shown?.news.some((item) => item.url.startsWith("javascript:") || item.url.startsWith("data:"))).toBe(false);
    const unmatched = await read.getFire("no");
    expect(unmatched?.id).toBe("no");
    expect(unmatched?.news).toEqual([]);
    expect(await read.getFire("town")).toBeNull();
    expect(await read.getFire("edge")).toBeNull();
    const province = await read.queryProvinceFires({
      province: "14",
      start: "2026-10-01T00:00:00Z",
      end: "2026-10-11T00:00:00Z",
      limit: 20,
    });
    expect(province).toHaveLength(2);
  });

  it("distinguishes source acquisition from publicly displayed points", async () => {
    const db = seed();
    db.exec("UPDATE detections SET acq_datetime_utc = '2026-10-12T02:00:00Z' WHERE id = 'edge'");
    const freshness = await new D1FireRead(asD1(db)).freshness();
    expect(freshness.latest_detection_utc).toBe("2026-10-10T02:00:00Z");
    expect(freshness.latest_source_detection_utc).toBe("2026-10-12T02:00:00Z");
  });

  it("applies the same confidence gate to history", async () => {
    const read = new D1FireRead(asD1(seed()), true);
    const start = "2026-08-01T00:00:00Z";
    const end = "2026-10-11T00:00:00Z";
    const fires = await read.queryFires({ start, end, bbox: null, limit: 20 });
    expect(fires.map((fire) => fire.id)).toEqual(["yes", "no"]);
    expect(fires.find((fire) => fire.id === "yes")?.verified).toBe(true);
    expect(fires.find((fire) => fire.id === "no")?.verified).toBe(false);
    expect(await read.countFires({ start, end, bbox: null })).toBe(2);
    const counts = await read.counts(start, end);
    expect(counts).toEqual([{ province_code: "14", count: 2, frp_sum: 16, frp_max: 8 }]);
    expect((await read.verifiedFires({ start, end, bbox: null })).map((fire) => fire.id)).toEqual(["yes"]);
    expect(await read.provincesSince("2021-01-01T00:00:00Z")).toEqual(["14"]);
    expect((await read.freshness()).latest_detection_utc).toBe("2026-10-10T02:00:00Z");
    const unmatched = await read.getFire("no");
    expect(unmatched?.id).toBe("no");
    expect(unmatched?.news).toEqual([]);
    expect(await read.getFire("edge")).toBeNull();
    const hotspots = await read.queryProvinceFires({ province: "14", start, end, limit: 20 });
    expect(hotspots).toHaveLength(2);
  });
});
