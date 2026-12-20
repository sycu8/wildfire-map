import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { landcoverSharePending } from "../src/filter/public.ts";
import { latE4, lonE4 } from "../src/ids.ts";
import { D1FireRead } from "../src/store/read.ts";
import { fixturePath } from "./helpers.ts";

describe("landcover null share", () => {
  it("is pending only above 5 percent", () => {
    expect(landcoverSharePending(0, 0)).toBe(false);
    expect(landcoverSharePending(0, 20)).toBe(false);
    expect(landcoverSharePending(1, 20)).toBe(false);
    expect(landcoverSharePending(5, 100)).toBe(false);
    expect(landcoverSharePending(1, 19)).toBe(true);
    expect(landcoverSharePending(6, 100)).toBe(true);
    expect(landcoverSharePending(10, 10)).toBe(true);
  });
});

describe("public read while landcover is pending", () => {
  it("bounds the total at the exact threshold and ignores gaps outside the indexed window", async () => {
    const db = openDb();
    db.exec("CREATE INDEX missing_cover_time ON detections(acq_datetime_utc) WHERE landcover_class IS NULL");
    const insert = detectionInsert(db);
    const start = "2024-04-01T00:00:00Z", end = "2024-04-02T00:00:00Z";
    const pending = () => new D1FireRead(asD1(db)).landcoverPending(start,end);
    insert.run("outside",end,16,108,1,"48",null,null);
    expect(await pending()).toBe(false);
    for (let i=0;i<18;i++) insert.run("tree-"+i,start,16+i/100,108,1,"48",10,null);
    expect(await pending()).toBe(false);
    insert.run("gap",start,17,108,1,"48",null,null);
    expect(await pending()).toBe(true);
    insert.run("boundary",start,17.1,108,1,"48",10,null);
    expect(await pending()).toBe(false);
    insert.run("extra",start,17.2,108,1,"48",10,null);
    expect(await pending()).toBe(false);
    db.close();
  });

  it("keeps forest-only even when more than 5 percent is unknown", async () => {
    const db = openDb();
    const insert = detectionInsert(db);
    const day = "2024-04-02T00:00:00Z";
    insert.run("trees", day, 16.1, 108.1, 5, "48", 10, null);
    insert.run("unknown", day, 16.2, 108.2, 8, "48", null, null);
    insert.run("field", day, 16.3, 108.3, 6, "48", 40, null);
    insert.run("city", day, 16.31, 108.31, 10, "48", 50, null);
    insert.run("industrial", day, 16.32, 108.32, 10, "48", 10, "industrial");
    insert.run("copy", day, 16.4, 108.4, 9, "48", null, "duplicate");
    insert.run("sea", day, 19.8, 110.3, 4, null, null, null);
    for (let i = 0; i < 15; i++) insert.run(`null-${i}`, day, 15 + i * 0.01, 107, 1, "48", null, null);
    const read = new D1FireRead(asD1(db));
    const window = { start: "2024-04-01T00:00:00Z", end: "2024-04-03T00:00:00Z", bbox: null };
    expect(await read.landcoverPending(window.start, window.end)).toBe(true);
    const ids = (await read.queryFires({ ...window, limit: 50 })).map((point) => point.id ?? "").sort();
    expect(ids).toContain("trees");
    expect(ids).not.toContain("unknown");
    expect(ids).not.toContain("field");
    expect(ids).not.toContain("city");
    expect(ids).not.toContain("industrial");
    expect(ids).not.toContain("copy");
    expect(ids).not.toContain("sea");
    expect(ids.filter((id) => id.startsWith("null-"))).toHaveLength(0);
    expect(await read.countFires(window)).toBe(1);
    const counts = await read.counts(window.start, window.end);
    expect(counts).toEqual([{ province_code: "48", count: 1, frp_sum: 5, frp_max: 5 }]);
    expect(await read.getFire("unknown")).toBeNull();
    expect(await read.getFire("field")).toBeNull();
    expect(await read.getFire("copy")).toBeNull();
    expect(await read.getFire("sea")).toBeNull();
    const heat = await read.heat({ ...window, cell: 1 });
    expect(heat.reduce((sum, bin) => sum + bin.count, 0)).toBe(1);

    const detections = await handleRequest(
      new Request("https://chayrung.vn/api/detections?from=2024-04-01&to=2024-04-02"),
      { api: read },
    );
    const fires = await handleRequest(
      new Request("https://chayrung.vn/api/fires?from=2024-04-01&to=2024-04-02"),
      { api: read },
    );
    const stats = await handleRequest(
      new Request("https://chayrung.vn/api/stats?from=2024-04-01&to=2024-04-02"),
      { api: read },
    );
    const heatResponse = await handleRequest(
      new Request("https://chayrung.vn/api/heat?from=2024-04-01&to=2024-04-02"),
      { api: read },
    );
    expect(detections.status).toBe(200);
    const detectionBody = (await detections.json()) as { total: number; landcoverPending: boolean };
    const fireBody = (await fires.json()) as { total: number; landcoverPending: boolean };
    const statsBody = (await stats.json()) as { total: number; landcoverPending: boolean; totals_from: string };
    const heatBody = (await heatResponse.json()) as { landcoverPending: boolean; bins: { count: number }[] };
    expect(detectionBody.landcoverPending).toBe(true);
    expect(detectionBody.total).toBe(1);
    expect(fireBody).toMatchObject({ landcoverPending: true, total: 1 });
    expect(statsBody).toMatchObject({ landcoverPending: true, total: 1, totals_from: "detections" });
    expect(heatBody.landcoverPending).toBe(true);
    expect(heatBody.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(1);

    const labeled = "2024-05-02T00:00:00Z";
    for (let i = 0; i < 19; i++) insert.run(`forest-${i}`, labeled, 16.5, 108.5 + i * 0.01, 2, "48", 10, null);
    insert.run("may-null", labeled, 16.6, 109.2, 3, "48", null, null);
    const may = { start: "2024-05-01T00:00:00Z", end: "2024-05-03T00:00:00Z", bbox: null };
    expect(await read.landcoverPending(may.start, may.end)).toBe(false);
    expect((await read.queryFires({ ...may, limit: 30 })).map((point) => point.id ?? "")).not.toContain("may-null");
    expect(await read.countFires(may)).toBe(19);
    const mayApi = await handleRequest(
      new Request("https://chayrung.vn/api/detections?from=2024-05-01&to=2024-05-02"),
      { api: read },
    );
    expect(await mayApi.json()).toMatchObject({ landcoverPending: false, total: 19 });
  });

  it("counts a long pending window from detections instead of an empty daily rollup", async () => {
    const db = openDb();
    db.exec(readFileSync(fixturePath("migrations/0008_province_daily_stats.sql"), "utf8"));
    db.exec(
      `INSERT INTO province_daily_coverage (id, start_day, end_day) VALUES (1, '2020-01-01', '2027-01-01');
       INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp)
       VALUES ('48', '2024-06-01', 1, 1, 1);`,
    );
    const insert = detectionInsert(db);
    for (let i = 0; i < 10; i++) {
      insert.run(`old-${i}`, "2024-06-01T00:00:00Z", 16.1, 108 + i * 0.01, 4, "48", null, null);
    }
    const read = new D1FireRead(asD1(db));
    const start = "2021-01-01T00:00:00Z";
    const end = "2026-01-01T00:00:00Z";
    expect(await read.landcoverPending(start, end)).toBe(true);
    expect(await read.totalsFrom(start, end)).toBe("detections");
    expect(await read.counts(start, end)).toEqual([]);

    for (let i = 0; i < 190; i++) {
      insert.run(`filled-${i}`, "2024-06-02T00:00:00Z", 17, 100 + i * 0.01, 1, "48", 10, null);
    }
    const filled = new D1FireRead(asD1(db));
    expect(await filled.landcoverPending(start, end)).toBe(false);
    expect(await filled.totalsFrom(start, end)).toBe("daily");
    expect(await filled.counts(start, end)).toEqual([{ province_code: "48", count: 1, frp_sum: 1, frp_max: 1 }]);
  });
});

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0009_filter_reason.sql"]) {
    db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  }
  return db;
}

function detectionInsert(db: DatabaseSync): {
  run: (
    id: string,
    time: string,
    lat: number,
    lon: number,
    frp: number,
    province: string | null,
    landcover: number | null,
    reason: string | null,
  ) => void;
} {
  const statement = db.prepare(
    `INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
      daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
    ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, ?, ?, ?, 'n', 'D', 'VIIRS_SNPP_SP', 0, ?, ?, '2026-01-01T00:00:00Z', ?, 'heat')`,
  );
  return {
    run: (id, time, lat, lon, frp, province, landcover, reason) => {
      statement.run(id, time, lat, lon, latE4(lat), lonE4(lon), frp, province, landcover, reason);
    },
  };
}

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
