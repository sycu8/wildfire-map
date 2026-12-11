import { describe, expect, it } from "vitest";
import { provinceCodeAt } from "../src/admin/provinces.ts";
import { FIRE_COLUMNS } from "../src/api/handler.ts";
import { handleRequest, type ResponseCache } from "../src/api/http.ts";
import { dateSpanDays, parseBBox, parseFireQuery, parseLimit, parseStatsQuery } from "../src/api/validate.ts";
import { bundledProvinceIndex } from "../src/boundaries/bundled.ts";
import type { DataFreshness, FirePoint, FireRead, HeatBin, PipelineRunRow, ProvinceCount } from "../src/store/read.ts";

class MemoryRead implements FireRead {
  constructor(private readonly points: FirePoint[]) {}
  runs: PipelineRunRow[] = [
    {
      job: "firms",
      source: "FIRMS",
      started_at: "2026-10-18T00:00:00.000Z",
      finished_at: "2026-10-18T00:05:00.000Z",
      status: "ok",
    },
    {
      job: "backfill",
      source: "sql/detections_0001.sql",
      started_at: "2026-10-18T01:00:00.000Z",
      finished_at: "2026-10-18T01:01:00.000Z",
      status: "ok",
      detail: "secret-path",
    },
  ];

  async queryFires(args: {
    start: string;
    end: string;
    bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number } | null;
    limit: number;
  }): Promise<FirePoint[]> {
    return this.matched(args).slice(0, args.limit);
  }

  async queryProvinceFires(args: { province: string; start: string; end: string; limit: number }): Promise<FirePoint[]> {
    return this.points
      .filter((point) => point.province_code === args.province)
      .filter((point) => point.acq_datetime_utc >= args.start && point.acq_datetime_utc < args.end)
      .slice(0, args.limit);
  }

  async countFires(args: {
    start: string;
    end: string;
    bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number } | null;
  }): Promise<number> {
    return this.matched({ ...args, limit: Number.MAX_SAFE_INTEGER }).length;
  }

  async heat(): Promise<HeatBin[]> {
    return [{ lon: 108, lat: 16, count: 1, frp_sum: 10, frp_max: 10 }];
  }

  matched(args: {
    start: string;
    end: string;
    bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number } | null;
    limit: number;
  }): FirePoint[] {
    return this.points
      .filter((point) => point.acq_datetime_utc >= args.start && point.acq_datetime_utc < args.end)
      .filter((point) => {
        if (!args.bbox) return true;
        return (
          point.lon >= args.bbox.minLon &&
          point.lon <= args.bbox.maxLon &&
          point.lat >= args.bbox.minLat &&
          point.lat <= args.bbox.maxLat
        );
      })
      .sort((a, b) => (a.acq_datetime_utc < b.acq_datetime_utc ? 1 : a.acq_datetime_utc > b.acq_datetime_utc ? -1 : 0));
  }

  async counts(): Promise<ProvinceCount[]> {
    return [
      { province_code: "48", count: 2, frp_sum: 12.5, frp_max: 8 },
      { province_code: "hoang-sa", count: 1, frp_sum: 3, frp_max: 3 },
      { province_code: null, count: 1, frp_sum: 1, frp_max: 1 },
      { province_code: "99", count: 4, frp_sum: 4, frp_max: 2 },
    ];
  }

  async lastUpdated(): Promise<string | null> {
    return "2026-10-18T03:00:00.000Z";
  }

  async provincesSince(): Promise<string[]> {
    return ["48", "79"];
  }

  async lastRuns(): Promise<PipelineRunRow[]> {
    return this.runs;
  }

  async freshness(): Promise<DataFreshness> {
    return {
      latest_detection_utc: "2024-03-01T00:00:00Z",
      backfill: { from: "2024-03-01", to: "2024-03-01", partial: false, missing: [] },
      crons: [{ job: "firms", finished_at: "2026-10-18T00:05:00.000Z", status: "ok" }],
    };
  }
}

const points: FirePoint[] = [
  {
    lat: 16,
    lon: 108,
    frp: 10,
    confidence: "n",
    satellite: "N",
    acq_datetime_utc: "2024-03-01T00:00:00Z",
    province_code: "48",
  },
];

function deps(cache?: ResponseCache, api: FireRead = new MemoryRead(points)) {
  return {
    api,
    now: new Date("2026-10-18T00:00:00.000Z"),
    cache: cache ?? null,
  };
}

class BusyStats extends MemoryRead {
  seen = 0;

  constructor(private readonly failures: number) {
    super([]);
  }

  override async counts(): Promise<ProvinceCount[]> {
    this.seen += 1;
    if (this.seen <= this.failures) throw new Error("d1 busy");
    return [];
  }
}

class BusyMeta extends MemoryRead {
  seen = 0;

  constructor(private readonly failures: number) {
    super([]);
  }

  override async freshness(): Promise<DataFreshness> {
    this.seen += 1;
    if (this.seen <= this.failures) throw new Error("d1 busy");
    return super.freshness();
  }
}

describe("fire query validation", () => {
  it("rejects a bad date, an inverted range, a span over the history limit, and a bad bbox", () => {
    expect(parseFireQuery(new URLSearchParams("from=2024-13-01&to=2024-01-02")).ok).toBe(false);
    expect(parseFireQuery(new URLSearchParams("from=2024-02-01&to=2024-01-01"))).toMatchObject({
      ok: false,
      error: { error: "invalid_range", param: "from" },
    });
    expect(parseFireQuery(new URLSearchParams("from=2024-01-01&to=2031-01-03"))).toMatchObject({
      ok: false,
      error: { error: "invalid_range" },
    });
    expect(parseBBox("108,16,107,17")).toMatchObject({ ok: false, error: { error: "invalid_bbox" } });
    expect(parseLimit("0")).toMatchObject({ ok: false });
    expect(parseLimit("10001")).toMatchObject({ ok: false });
    expect(parseLimit("10000")).toMatchObject({ ok: true, limit: 10000 });
  });

  it("accepts the full calendar history for stats and detections", async () => {
    const long = new URLSearchParams("from=2021-01-01&to=2026-10-18");
    const span = dateSpanDays("2021-01-01", "2026-10-18");
    expect(span).toBeGreaterThan(366);
    expect(span).toBeLessThanOrEqual(2200);
    expect(parseStatsQuery(long).ok).toBe(true);
    expect(parseFireQuery(long).ok).toBe(true);
    expect(parseStatsQuery(new URLSearchParams("from=2021-01-01&to=2027-01-11")).ok).toBe(false);
    const response = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/stats?from=2021-01-01&to=2026-10-18"),
      deps(),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    const detections = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/detections?from=2021-01-01&to=2026-10-18"),
      deps(),
    );
    expect(detections.status).toBe(200);
    expect(await detections.json()).toHaveProperty("rows");
  });

  it("retries a detection read once and returns uncached 503 when both attempts fail", async () => {
    const api = new MemoryRead(points);
    const original = api.queryFires.bind(api);
    let calls = 0;
    api.queryFires = async (args) => {
      if (++calls === 1) throw new Error("busy");
      return original(args);
    };
    const url = "https://firetrace.orangecloud.vn/api/detections?from=2026-10-01&to=2026-10-18";
    expect((await handleRequest(new Request(url), deps(undefined, api))).status).toBe(200);
    expect(calls).toBe(2);
    api.queryFires = async () => { throw new Error("busy"); };
    const cache = new MapCache();
    const failed = await handleRequest(new Request(url), deps(cache, api));
    expect(failed.status).toBe(503);
    expect(failed.headers.get("Cache-Control")).toBe("no-store");
    expect(failed.headers.get("Retry-After")).toBe("30");
    expect(cache.puts).toBe(0);
  });

  it("retries a stats read once, then returns 503 without caching empty totals", async () => {
    const once = new BusyStats(1);
    const recovered = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/stats?from=2026-10-01&to=2026-10-18"),
      deps(undefined, once),
    );
    expect(recovered.status).toBe(200);
    expect(once.seen).toBe(2);
    expect(recovered.headers.get("Cache-Control")).toBe("public, max-age=300");

    const down = new BusyStats(10);
    const failed = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/stats?from=2026-10-01&to=2026-10-18"),
      deps(undefined, down),
    );
    expect(failed.status).toBe(503);
    expect(down.seen).toBe(2);
    expect(failed.headers.get("Cache-Control")).toBe("no-store");
    expect(failed.headers.get("Retry-After")).toBe("30");
    expect(await failed.json()).toEqual({ error: "stats_unavailable" });
    const cache = new MapCache();
    const again = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/stats?from=2026-10-01&to=2026-10-18"),
      deps(cache, down),
    );
    expect(again.status).toBe(503);
    expect(cache.puts).toBe(0);
    expect(down.seen).toBe(4);
  });

  it("retries a meta read once, then returns 503 with Retry-After and does not cache it", async () => {
    const once = new BusyMeta(1);
    const recovered = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/meta"), deps(undefined, once));
    expect(recovered.status).toBe(200);
    expect(once.seen).toBe(2);
    expect(recovered.headers.get("Cache-Control")).toBe("public, max-age=120");

    const down = new BusyMeta(10);
    const cache = new MapCache();
    const failed = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/meta"), deps(cache, down));
    expect(failed.status).toBe(503);
    expect(down.seen).toBe(2);
    expect(failed.headers.get("Cache-Control")).toBe("no-store");
    expect(failed.headers.get("Retry-After")).toBe("30");
    expect(await failed.json()).toEqual({ error: "meta_unavailable" });
    const again = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/meta"), deps(cache, down));
    expect(again.status).toBe(503);
    expect(cache.puts).toBe(0);
    expect(down.seen).toBe(4);
  });
});

describe("read API", () => {
  it("returns columnar fires and caches the JSON", async () => {
    const cache = new MapCache();
    const first = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/fires?from=2024-01-01&to=2024-12-31&bbox=107,15,109,17"),
      deps(cache),
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toBe("public, max-age=300");
    const body = (await first.json()) as { cols: string[]; rows: unknown[][]; total: number; truncated: boolean; limit: number };
    expect(body.cols).toEqual([...FIRE_COLUMNS]);
    expect(body.rows).toEqual([[16, 108, 10, "n", "N", "2024-03-01T00:00:00Z", "48", "", "heat", 0]]);
    expect(body.total).toBe(1);
    expect(body.truncated).toBe(false);
    expect(body.limit).toBe(5000);
    const second = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/fires?from=2024-01-01&to=2024-12-31&bbox=107,15,109,17"),
      deps(cache),
    );
    expect(await second.json()).toEqual(body);
    expect(cache.puts).toBe(1);
  });

  it("stores each deploy version under its own API cache key", async () => {
    const cache = new MapCache();
    const url = "https://firetrace.orangecloud.vn/api/fires?from=2024-01-01&to=2024-12-31&bbox=107,15,109,17";
    const first = await handleRequest(new Request(url), { ...deps(cache), cacheVersion: "build-a" });
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    const second = await handleRequest(new Request(url), { ...deps(cache), cacheVersion: "build-b" });
    expect(second.status).toBe(200);
    expect(cache.puts).toBe(2);
    const again = await handleRequest(new Request(url), { ...deps(cache), cacheVersion: "build-a" });
    expect(await again.json()).toEqual(firstBody);
    expect(cache.puts).toBe(2);
    const keys = cache.urls();
    expect(keys.some((key) => key.includes("/__cache/build-a/"))).toBe(true);
    expect(keys.some((key) => key.includes("/__cache/build-b/"))).toBe(true);
    expect(keys.every((key) => !key.startsWith("https://firetrace.orangecloud.vn/api/"))).toBe(true);
  });

  it("returns FIRMS and province attribution and rejects another origin", async () => {
    const cross = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/meta", { headers: { Origin: "https://evil.example" } }),
      deps(),
    );
    expect(cross.status).toBe(403);
    const same = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/meta", {
        headers: { Origin: "https://firetrace.orangecloud.vn" },
      }),
      deps(),
    );
    expect(same.headers.get("Access-Control-Allow-Origin")).toBe("https://firetrace.orangecloud.vn");
    const meta = (await same.json()) as {
      attribution: string[];
      sources: { id: string; name: string; attribution: string }[];
      freshness: {
        latest_detection_utc: string | null;
        backfill: { from: string; to: string; partial: boolean; missing: unknown[] } | null;
        crons: { job: string; finished_at: string; status: string }[];
      };
      runs: { source: string }[];
    };
    expect(meta.freshness.latest_detection_utc).toBe("2024-03-01T00:00:00Z");
    expect(meta.freshness.backfill).toEqual({ from: "2024-03-01", to: "2024-03-01", partial: false, missing: [] });
    expect(meta.freshness.crons).toEqual([
      { job: "firms", finished_at: "2026-10-18T00:05:00.000Z", status: "ok" },
    ]);
    const firms = meta.sources.find((source) => source.id === "nasa-firms");
    const provinces = meta.sources.find((source) => source.id === "osm-provinces");
    expect(firms?.name).toBe("NASA FIRMS");
    expect(firms?.attribution).toContain("FIRMS");
    expect(firms?.attribution).toContain("LANCE");
    expect(provinces?.attribution).toContain("OpenStreetMap");
    expect(provinces?.attribution).toContain("odbl");
    expect(provinces?.attribution).toBe(
      "© OpenStreetMap contributors. https://www.openstreetmap.org/copyright https://opendatacommons.org/licenses/odbl/1-0/ https://firetrace.orangecloud.vn/data/provinces.geojson https://firetrace.orangecloud.vn/data/provinces_with_fires.geojson",
    );
    expect(meta.attribution.some((line) => line.includes("FIRMS"))).toBe(true);
    expect(meta.runs).toEqual([expect.objectContaining({ source: "FIRMS", status: "ok", detail: null })]);
    expect(meta.attribution.some((line) => line.includes("OpenStreetMap"))).toBe(true);
  });

  it("counts the 34 catalog provinces and folds unknown codes into unassigned", async () => {
    const response = await handleRequest(
      new Request("https://firetrace.orangecloud.vn/api/stats?from=2024-01-01&to=2024-12-31"),
      deps(),
    );
    const body = (await response.json()) as {
      total: number;
      total_frp: number;
      unassigned: number;
      provinces: {
        id: string;
        province_code: string;
        code: string;
        count: number;
        frp_sum: number;
        frp_max: number | null;
        parent_id: string | null;
        in_scope: boolean;
      }[];
    };
    expect(body.provinces).toHaveLength(36);
    expect(body.unassigned).toBe(5);
    expect(body.total).toBe(8);
    expect(body).toMatchObject({ total_frp: 20.5, unassigned_frp: 5, unassigned_frp_max: 2 });
    expect(body.provinces.find((province) => province.code === "48")).toMatchObject({
      count: 2,
      in_scope: true,
      frp_sum: 12.5,
      frp_max: 8,
      parent_id: null,
    });
    const hoangSa = body.provinces.find((province) => province.code === "hoang-sa");
    expect(hoangSa).toMatchObject({ id: "hoang-sa", parent_id: "48", count: 1, frp_sum: 3, frp_max: 3 });
    expect(body.provinces.find((province) => province.code === "truong-sa")).toMatchObject({ parent_id: "56", count: 0 });
    expect(body.provinces.find((province) => province.province_code === "01")).toMatchObject({ count: 0, in_scope: false });
    expect(body).toMatchObject({ totals_from: "detections" });
  });

  it("serves the pipeline province GeoJSON with in_scope", async () => {
    expect(provinceCodeAt(bundledProvinceIndex, 112.34, 16.83)).toBe("hoang-sa");
    expect(provinceCodeAt(bundledProvinceIndex, 111.92, 8.64)).toBe("truong-sa");
    const response = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/provinces"), deps());
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600");
    const body = (await response.json()) as {
      type: string;
      attribution: string;
      licence: string;
      vn_wildfire: { hoang_sa_relation: number; licence: string };
      features: { properties: { code: string; name_vi: string; in_scope: boolean; id?: string; parent_id?: string; kind?: string } }[];
    };
    expect(body.type).toBe("FeatureCollection");
    expect(body.licence).toBe("ODbL-1.0");
    expect(body.attribution).toContain("OpenStreetMap");
    expect(body.vn_wildfire.hoang_sa_relation).toBe(2417005);
    expect(body.vn_wildfire.licence).toBe("ODbL-1.0");
    expect(body.features).toHaveLength(36);
    const hoangSa = body.features.find((feature) => feature.properties.code === "hoang-sa");
    expect(hoangSa?.properties).toMatchObject({
      id: "hoang-sa",
      parent_id: "48",
      kind: "archipelago",
      name_vi: "Đặc khu Hoàng Sa (TP Đà Nẵng)",
      name_en: "Hoang Sa Special Zone (Da Nang)",
    });
    expect(body.features.find((feature) => feature.properties.code === "truong-sa")?.properties).toMatchObject({
      id: "truong-sa",
      parent_id: "56",
      name_vi: "Đặc khu Trường Sa (tỉnh Khánh Hòa)",
      name_en: "Truong Sa Special Zone (Khanh Hoa)",
    });
    const daNang = body.features.find((feature) => feature.properties.code === "48");
    expect(daNang?.properties.name_vi).toBe("Đà Nẵng");
    expect(daNang?.properties.in_scope).toBe(true);
    expect(body.features.find((feature) => feature.properties.code === "01")?.properties.in_scope).toBe(false);
  });

  it("returns JSON 404 for /api and serves the public boundary files", async () => {
    const missing = await handleRequest(new Request("https://firetrace.orangecloud.vn/api"), deps());
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).toContain("application/json");
    expect(await missing.json()).toEqual({ error: "not_found" });
    const file = await handleRequest(new Request("https://firetrace.orangecloud.vn/data/provinces.geojson"), deps());
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toContain("application/geo+json");
    expect(file.headers.get("Cache-Control")).toBe("public, max-age=86400");
    const text = await file.text();
    expect(text).toContain("ODbL-1.0");
    expect(text).toContain("OpenStreetMap");
    expect(text).toContain("hoang-sa");
    const fires = await handleRequest(new Request("https://firetrace.orangecloud.vn/data/provinces_with_fires.geojson"), deps());
    expect(fires.status).toBe(200);
    const firesText = await fires.text();
    expect(firesText).toContain("truong-sa");
    expect(firesText).toContain('"as_of":"2025-12-31T00:00:00.000Z"');
    expect(firesText).toContain('"counts":"snapshot"');

    let assetFetches = 0;
    const unknown = await handleRequest(new Request("https://firetrace.orangecloud.vn/data/missing.geojson"), {
      ...deps(),
      assets: {
        async fetch() {
          assetFetches += 1;
          return new Response("<html>spa</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
        },
      },
    });
    expect(assetFetches).toBe(0);
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get("content-type")).toContain("application/json");
    expect(unknown.headers.get("content-type")).not.toContain("text/html");
    expect(await unknown.json()).toEqual({ error: "not_found" });

    assetFetches = 0;
    const bare = await handleRequest(new Request("https://firetrace.orangecloud.vn/data"), {
      ...deps(),
      assets: {
        async fetch() {
          assetFetches += 1;
          return new Response("<html>spa</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
        },
      },
    });
    expect(assetFetches).toBe(0);
    expect(bare.status).toBe(404);
    expect(bare.headers.get("content-type")).toContain("application/json");
    expect(await bare.json()).toEqual({ error: "not_found" });
  });
});

class MapCache implements ResponseCache {
  puts = 0;
  private readonly values = new Map<string, Response>();

  urls(): string[] {
    return [...this.values.keys()];
  }

  async match(request: Request): Promise<Response | undefined> {
    const hit = this.values.get(request.url);
    return hit ? hit.clone() : undefined;
  }

  async put(request: Request, response: Response): Promise<void> {
    this.puts++;
    this.values.set(request.url, response.clone());
  }
}
