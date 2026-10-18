import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import type { DataFreshness, FirePoint, FireRead, HeatBin, PipelineRunRow, ProvinceCount } from "../src/store/read.ts";
import { readFixture } from "./helpers.ts";

const points: FirePoint[] = [
  {
    lat: 16.07,
    lon: 108.22,
    frp: 8,
    confidence: "n",
    satellite: "N",
    acq_datetime_utc: "2024-02-01T02:28:00Z",
    province_code: "48",
  },
  {
    lat: 16.45,
    lon: 111.61,
    frp: 3,
    confidence: "h",
    satellite: "N21",
    acq_datetime_utc: "2024-02-21T07:25:00Z",
    province_code: "hoang-sa",
  },
];

class FixtureRead implements FireRead {
  async queryFires(args: {
    start: string;
    end: string;
    bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number } | null;
    limit: number;
  }) {
    return points
      .filter((point) => point.acq_datetime_utc >= args.start && point.acq_datetime_utc < args.end)
      .filter((point) => {
        if (!args.bbox) return true;
        return point.lon >= args.bbox.minLon && point.lon <= args.bbox.maxLon && point.lat >= args.bbox.minLat && point.lat <= args.bbox.maxLat;
      })
      .sort((a, b) => (a.acq_datetime_utc < b.acq_datetime_utc ? 1 : -1))
      .slice(0, args.limit);
  }

  async queryProvinceFires() {
    return [];
  }

  async countFires() {
    return 17764;
  }

  async heat(): Promise<HeatBin[]> {
    return [
      { lon: 108.25, lat: 16, count: 12, frp_sum: 40.5, frp_max: 13.2 },
      { lon: 111.5, lat: 16.5, count: 2, frp_sum: 3, frp_max: 3 },
    ];
  }

  async counts(): Promise<ProvinceCount[]> {
    return [
      { province_code: "48", count: 2, frp_sum: 12.5, frp_max: 8 },
      { province_code: "hoang-sa", count: 1, frp_sum: 3, frp_max: 3 },
      { province_code: null, count: 1, frp_sum: 1, frp_max: 1 },
    ];
  }

  async lastUpdated() {
    return "2026-10-18T03:00:00.000Z";
  }

  async provincesSince() {
    return ["48", "79"];
  }

  async lastRuns(): Promise<PipelineRunRow[]> {
    return [
      {
        job: "backfill",
        source: "sql/detections_0001.sql",
        started_at: "2026-10-18T01:00:00.000Z",
        finished_at: "2026-10-18T01:01:00.000Z",
        status: "ok",
        detail: "do-not-publish",
      },
      {
        job: "firms",
        source: "FIRMS",
        started_at: "2026-10-18T00:00:00.000Z",
        finished_at: "2026-10-18T00:05:00.000Z",
        status: "ok",
      },
    ];
  }

  async freshness(): Promise<DataFreshness> {
    return {
      latest_detection_utc: "2024-02-21T07:25:00Z",
      backfill: {
        from: "2021-01-01",
        to: "2026-10-18",
        partial: true,
        missing: [{ source: "VIIRS_NOAA21_NRT", date: "2026-10-16", day_range: 3 }],
      },
      crons: [{ job: "firms", finished_at: "2026-10-18T00:05:00.000Z", status: "ok" }],
    };
  }
}

const deps = { api: new FixtureRead(), now: new Date("2026-10-18T00:00:00.000Z"), openMeteo: "false", cache: null };

async function take(path: string): Promise<unknown> {
  const response = await handleRequest(new Request(`https://firetrace.orangecloud.vn${path}`), deps);
  expect(response.status).toBe(200);
  return response.json();
}

describe("API fixtures", () => {
  it("matches the handler for detections, heat, stats, and meta", async () => {
    const detections = await take("/api/detections?from=2024-02-01&to=2024-02-29&bbox=102,6.5,117.5,23.5&limit=5000");
    const heat = await take("/api/heat?from=2024-02-01&to=2024-02-29&bbox=102,6.5,117.5,23.5&cell=0.25");
    const stats = await take("/api/stats?from=2024-02-01&to=2024-02-29");
    const meta = await take("/api/meta");
    expect(JSON.parse(readFixture("test/fixtures/api/detections.json"))).toEqual(detections);
    expect(JSON.parse(readFixture("test/fixtures/api/heat.json"))).toEqual(heat);
    expect(JSON.parse(readFixture("test/fixtures/api/stats.json"))).toEqual(stats);
    expect(JSON.parse(readFixture("test/fixtures/api/meta.json"))).toEqual(meta);
  });
});
