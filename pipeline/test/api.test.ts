import { describe, expect, it } from "vitest";
import { provinceCodeAt } from "../src/admin/provinces.ts";
import { FIRE_COLUMNS } from "../src/api/handler.ts";
import { handleRequest, type ResponseCache } from "../src/api/http.ts";
import { parseBBox, parseFireQuery, parseLimit } from "../src/api/validate.ts";
import { bundledProvinceIndex } from "../src/boundaries/bundled.ts";
import type { DataFreshness, FirePoint, FireRead, PipelineRunRow, ProvinceCount } from "../src/store/read.ts";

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
  ];

  async queryFires(args: {
    start: string;
    end: string;
    bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number } | null;
    limit: number;
  }): Promise<FirePoint[]> {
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
      .slice(0, args.limit);
  }

  async counts(): Promise<ProvinceCount[]> {
    return [
      { province_code: "48", count: 2 },
      { province_code: null, count: 1 },
      { province_code: "99", count: 4 },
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
      backfill: { from: "2024-03-01", to: "2024-03-01" },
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

function deps(cache?: ResponseCache) {
  return {
    api: new MemoryRead(points),
    now: new Date("2026-10-18T00:00:00.000Z"),
    openMeteo: "false",
    cache: cache ?? null,
  };
}

describe("fire query validation", () => {
  it("rejects a bad date, an inverted range, a span over a year, and a bad bbox", () => {
    expect(parseFireQuery(new URLSearchParams("from=2024-13-01&to=2024-01-02")).ok).toBe(false);
    expect(parseFireQuery(new URLSearchParams("from=2024-02-01&to=2024-01-01"))).toMatchObject({
      ok: false,
      error: { error: "invalid_range", param: "from" },
    });
    expect(parseFireQuery(new URLSearchParams("from=2024-01-01&to=2025-01-03"))).toMatchObject({
      ok: false,
      error: { error: "invalid_range" },
    });
    expect(parseBBox("108,16,107,17")).toMatchObject({ ok: false, error: { error: "invalid_bbox" } });
    expect(parseLimit("0")).toMatchObject({ ok: false });
    expect(parseLimit("20001")).toMatchObject({ ok: false });
  });
});

describe("read API", () => {
  it("returns columnar fires and caches the JSON", async () => {
    const cache = new MapCache();
    const first = await handleRequest(
      new Request("https://chayrung.orangecloud.vn/api/fires?from=2024-01-01&to=2024-12-31&bbox=107,15,109,17"),
      deps(cache),
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toBe("public, max-age=300");
    const body = (await first.json()) as { cols: string[]; rows: unknown[][] };
    expect(body.cols).toEqual([...FIRE_COLUMNS]);
    expect(body.rows).toEqual([[16, 108, 10, "n", "N", "2024-03-01T00:00:00Z", "48"]]);
    const second = await handleRequest(
      new Request("https://chayrung.orangecloud.vn/api/fires?from=2024-01-01&to=2024-12-31&bbox=107,15,109,17"),
      deps(cache),
    );
    expect(await second.json()).toEqual(body);
    expect(cache.puts).toBe(1);
  });

  it("returns FIRMS and province attribution and rejects another origin", async () => {
    const cross = await handleRequest(
      new Request("https://chayrung.orangecloud.vn/api/meta", { headers: { Origin: "https://evil.example" } }),
      deps(),
    );
    expect(cross.status).toBe(403);
    const same = await handleRequest(
      new Request("https://chayrung.orangecloud.vn/api/meta", {
        headers: { Origin: "https://chayrung.orangecloud.vn" },
      }),
      deps(),
    );
    expect(same.headers.get("Access-Control-Allow-Origin")).toBe("https://chayrung.orangecloud.vn");
    const meta = (await same.json()) as {
      open_meteo_enabled: boolean;
      attribution: string[];
      sources: { id: string; name: string; attribution: string }[];
      freshness: {
        latest_detection_utc: string | null;
        backfill: { from: string; to: string } | null;
        crons: { job: string; finished_at: string; status: string }[];
      };
    };
    expect(meta.open_meteo_enabled).toBe(false);
    expect(meta.freshness.latest_detection_utc).toBe("2024-03-01T00:00:00Z");
    expect(meta.freshness.backfill).toEqual({ from: "2024-03-01", to: "2024-03-01" });
    expect(meta.freshness.crons).toEqual([
      { job: "firms", finished_at: "2026-10-18T00:05:00.000Z", status: "ok" },
    ]);
    expect(meta.sources.map((source) => source.id)).not.toContain("open-meteo");
    const firms = meta.sources.find((source) => source.id === "nasa-firms");
    const provinces = meta.sources.find((source) => source.id === "osm-provinces");
    expect(firms?.name).toBe("NASA FIRMS");
    expect(firms?.attribution).toContain("FIRMS");
    expect(firms?.attribution).toContain("LANCE");
    expect(provinces?.attribution).toContain("OpenStreetMap");
    expect(provinces?.attribution).toContain("odbl");
    expect(meta.attribution.some((line) => line.includes("FIRMS"))).toBe(true);
    expect(meta.attribution.some((line) => line.includes("OpenStreetMap"))).toBe(true);
  });

  it("counts the 34 catalog provinces and folds unknown codes into unassigned", async () => {
    const response = await handleRequest(
      new Request("https://chayrung.orangecloud.vn/api/stats?from=2024-01-01&to=2024-12-31"),
      deps(),
    );
    const body = (await response.json()) as {
      total: number;
      unassigned: number;
      provinces: { province_code: string; code: string; count: number; in_scope: boolean }[];
    };
    expect(body.provinces).toHaveLength(34);
    expect(body.unassigned).toBe(5);
    expect(body.total).toBe(7);
    expect(body.provinces.find((province) => province.code === "48")).toMatchObject({ count: 2, in_scope: true });
    expect(body.provinces.find((province) => province.province_code === "01")).toMatchObject({ count: 0, in_scope: false });
  });

  it("serves the pipeline province GeoJSON with in_scope", async () => {
    expect(provinceCodeAt(bundledProvinceIndex, 112.34, 16.83)).toBe("48");
    expect(provinceCodeAt(bundledProvinceIndex, 111.92, 8.64)).toBe("56");
    const response = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/provinces"), deps());
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600");
    const body = (await response.json()) as {
      type: string;
      attribution: string;
      licence: string;
      vn_wildfire: { hoang_sa_relation: number; licence: string };
      features: { properties: { code: string; name_vi: string; in_scope: boolean } }[];
    };
    expect(body.type).toBe("FeatureCollection");
    expect(body.licence).toBe("ODbL-1.0");
    expect(body.attribution).toContain("OpenStreetMap");
    expect(body.vn_wildfire.hoang_sa_relation).toBe(2417005);
    expect(body.vn_wildfire.licence).toBe("ODbL-1.0");
    expect(body.features).toHaveLength(34);
    const daNang = body.features.find((feature) => feature.properties.code === "48");
    expect(daNang?.properties.name_vi).toBe("Đà Nẵng");
    expect(daNang?.properties.in_scope).toBe(true);
    expect(body.features.find((feature) => feature.properties.code === "01")?.properties.in_scope).toBe(false);
  });
});

class MapCache implements ResponseCache {
  puts = 0;
  private readonly values = new Map<string, Response>();

  async match(request: Request): Promise<Response | undefined> {
    const hit = this.values.get(request.url);
    return hit ? hit.clone() : undefined;
  }

  async put(request: Request, response: Response): Promise<void> {
    this.puts++;
    this.values.set(request.url, response.clone());
  }
}
