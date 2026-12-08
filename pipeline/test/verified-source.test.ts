import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { routeApi } from "../src/api/handler.ts";
import { buildDeepDive } from "../src/deepdive/build.ts";
import { D1VerifiedFireSource, VERIFIED_POINT_CAP } from "../src/deepdive/d1.ts";
import { fixturePath } from "./helpers.ts";

function asD1(db: DatabaseSync): D1Database {
  return {
    prepare(sql: string) {
      const query = async (args: unknown[]) => {
        const values: unknown[] = [];
        const rewritten = sql.replace(/\?(\d+)/g, (_match, index: string) => {
          values.push(args[Number(index) - 1]);
          return "?";
        });
        return { results: db.prepare(rewritten).all(...(values as never[])) as Record<string, unknown>[] };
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

const BASE = ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql"];

function seed(withNews = true): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of withNews ? [...BASE, "0011_verified_fires.sql"] : BASE) {
    db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  }
  const insertDetection = db.prepare(
    `INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
      daynight, source, type, province, landcover_class, filter_reason, ingested_at
    ) VALUES (?, 'N20', 'VIIRS', ?, ?, ?, ?, ?, ?, 'n', 'D', 'VIIRS_NOAA20_NRT', 0, ?, ?, ?, '2026-10-19T00:00:00Z')`,
  );
  const addDetection = (id: string, time: string, lat: number, lon: number, frp: number, province: string, cover: number | null, reason: string | null) =>
    insertDetection.run(id, time, lat, lon, Math.round(lat * 1e4), Math.round(lon * 1e4), frp, province, cover, reason);
  const event = db.prepare(
    `INSERT INTO fire_events (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES (?, '2026-10-18T00:00:00Z', '2026-10-19T12:00:00Z', 19.08, 104.7, 104.6, 19, 104.8, 19.2, 3, 30, 60, 10, '40', 1.5, 36, '2026-10-19T12:00:00Z')`,
  );
  const member = db.prepare("INSERT INTO event_detections (event_id, detection_id) VALUES (?, ?)");
  // A forest cluster in Nghệ An: origin first, a dropped duplicate, and a non-forest pixel.
  event.run("evt_0123456789abcdef");
  addDetection("d-origin", "2026-10-18T00:04:56Z", 19.08, 104.7, 11.9, "40", 10, null);
  addDetection("d-mid", "2026-10-18T18:10:00Z", 19.09, 104.71, 22.5, "40", 10, "");
  addDetection("d-late", "2026-10-19T11:34:56Z", 19.1, 104.72, 36.9, "40", null, null);
  addDetection("d-dup", "2026-10-17T23:00:00Z", 19.08, 104.7, 50, "40", 10, "duplicate");
  addDetection("d-crop", "2026-10-17T22:00:00Z", 19.07, 104.69, 5, "40", 40, null);
  for (const id of ["d-origin", "d-mid", "d-late", "d-dup", "d-crop"]) member.run("evt_0123456789abcdef", id);
  // A cluster near a town: the filter dropped every point, so the map does not show it.
  event.run("evt_town");
  addDetection("d-town", "2026-10-19T02:00:00Z", 21.32, 103.92, 9, "14", 50, "urban");
  member.run("evt_town", "d-town");
  // A forest cluster whose best match is below the threshold.
  event.run("evt_weak");
  addDetection("d-weak", "2026-10-19T02:00:00Z", 21.3, 103.9, 9, "14", 10, null);
  member.run("evt_weak", "d-weak");
  if (withNews) {
    const match = db.prepare(
      `INSERT INTO news_matches (
        id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'chau khe', ?, ?)`,
    );
    match.run("m1", "d-mid", "evt_0123456789abcdef", "https://vnexpress.net/chay-rung-nghe-an", "Cháy rừng ở Con Cuông", "VnExpress", "2026-10-19T02:00:00Z", 0.92, "40", "2026-10-19T03:00:00Z");
    match.run("m2", "d-mid", "evt_0123456789abcdef", "http://baonghean.vn/chay-rung", "Kiểm lâm khoanh vùng", "Báo Nghệ An", null, 0.8, "40", "2026-10-19T02:30:00Z");
    match.run("m3", "d-mid", "evt_0123456789abcdef", "javascript:alert(1)", "script", "x", null, 0.99, "40", "2026-10-19T01:00:00Z");
    match.run("m4", "d-town", "evt_town", "https://thanhnien.vn/thi-tran", "Cháy gần thị trấn", "Thanh Niên", null, 0.95, "14", "2026-10-19T03:00:00Z");
    match.run("m5", "d-weak", "evt_weak", "https://tuoitre.vn/chua-chac", "Có thể cháy", "Tuổi Trẻ", null, 0.6, "14", "2026-10-19T03:00:00Z");
  }
  return db;
}

describe("D1 verified-fire source", () => {
  it("reads a verified cluster by event id, keeping kept points and http(s) articles", async () => {
    const source = new D1VerifiedFireSource(asD1(seed()));
    const fire = await source.get("evt_0123456789abcdef");
    expect(fire).not.toBeNull();
    expect(fire!.province_code).toBe("40");
    expect(fire!.points.map((point) => point.detection_id)).toEqual(["d-origin", "d-mid"]);
    expect(fire!.points[0]).toMatchObject({ lat: 19.08, lon: 104.7, time_utc: "2026-10-18T00:04:56Z", frp: 11.9, satellite: "N20" });
    expect(fire!.articles.map((article) => article.url)).toEqual(["https://vnexpress.net/chay-rung-nghe-an", "http://baonghean.vn/chay-rung"]);
    expect(fire!.articles[0]).toMatchObject({ title: "Cháy rừng ở Con Cuông", source: "VnExpress" });
    expect(fire!.verified_at).toBe("2026-10-19T02:30:00Z");
    expect(fire!.demo).toBeUndefined();
  });

  it("hides clusters the map hides, weak matches, unknown ids and bad ids", async () => {
    const source = new D1VerifiedFireSource(asD1(seed()));
    expect(await source.get("evt_town")).toBeNull();
    expect(await source.get("evt_weak")).toBeNull();
    expect(await source.get("evt_missing")).toBeNull();
    expect(await source.get("evt_0123'--")).toBeNull();
  });

  it("maps a member detection to its event id for the popup link", async () => {
    const source = new D1VerifiedFireSource(asD1(seed()));
    expect(await source.idForDetection("d-mid")).toBe("evt_0123456789abcdef");
    expect(await source.idForDetection("d-late")).toBeNull();
    expect(await source.idForDetection("d-town")).toBeNull();
    expect(await source.idForDetection("d-weak")).toBeNull();
    expect(await source.idForDetection("d-nope")).toBeNull();
  });

  it("serves nothing before migration 0011, and an empty table serves nothing", async () => {
    const before = new D1VerifiedFireSource(asD1(seed(false)));
    expect(await before.get("evt_0123456789abcdef")).toBeNull();
    expect(await before.idForDetection("d-mid")).toBeNull();
    const db = seed();
    db.exec("DELETE FROM news_matches");
    const empty = new D1VerifiedFireSource(asD1(db));
    expect(await empty.get("evt_0123456789abcdef")).toBeNull();
  });

  it("keeps the earliest detection when a cluster is over the point cap", async () => {
    const db = seed();
    const detection = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, filter_reason, ingested_at
      ) VALUES (?, 'N20', 'VIIRS', ?, 19.1, 104.72, 191000, 1047200, 5, 'n', 'D', 'VIIRS_NOAA20_NRT', 0, '40', 10, NULL, '2026-10-19T00:00:00Z')`,
    );
    const member = db.prepare("INSERT INTO event_detections (event_id, detection_id) VALUES ('evt_0123456789abcdef', ?)");
    for (let i = 0; i < VERIFIED_POINT_CAP; i += 1) {
      const id = `d-bulk-${String(i).padStart(4, "0")}`;
      detection.run(id, new Date(Date.parse("2026-10-19T00:00:00Z") + i * 1000).toISOString());
      member.run(id);
    }
    const fire = await new D1VerifiedFireSource(asD1(db)).get("evt_0123456789abcdef");
    expect(fire!.points.length).toBe(VERIFIED_POINT_CAP + 1);
    expect(fire!.points[0].detection_id).toBe("d-origin");
  });

  it("backs the deep-dive API and degrades without a GFS cache", async () => {
    const source = new D1VerifiedFireSource(asD1(seed()));
    const now = new Date("2026-10-19T14:00:00Z");
    const body = await buildDeepDive((await source.get("evt_0123456789abcdef"))!, { now, spread: null, osm: null });
    expect(body?.origin).toMatchObject({ lat: 19.08, lon: 104.7, time_utc: "2026-10-18T00:04:56Z" });
    expect(body?.severity.state).toBe("active");
    expect(body?.weather).toBeNull();
    expect(body?.projection).toBeNull();
    expect(body?.summary_vi).toContain("chưa có số liệu gió NOAA GFS");
    const api = await routeApi(new URL("https://x.test/api/verified-fires/evt_0123456789abcdef"), { api: null as never, verified: source, now });
    expect(api.status).toBe(200);
    const missing = await routeApi(new URL("https://x.test/api/verified-fires/evt_town"), { api: null as never, verified: source, now });
    expect(missing.status).toBe(404);
  });
});
