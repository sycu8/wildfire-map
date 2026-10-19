import { describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { runSpreadRefresh } from "../src/jobs/spread.ts";
import { EMPTY_FRESHNESS, type FireRead } from "../src/store/read.ts";
import type { ObjectStore } from "../src/store/types.ts";
import { gfsAsciiUrl, gfsCycle, gfsIndex, parseGfsAscii, windFromUv } from "../src/weather/gfs.ts";
import { headRateKmh, modelIndex, spreadShape, windToDeg } from "../src/weather/spread.ts";
import { recentFirePoints } from "../src/weather/points.ts";
import { readSpreadCache, selectActiveCells, spreadApiBody, SPREAD_TTL_MS, writeSpreadCache } from "../src/weather/spread-cache.ts";
import { readFixture } from "./helpers.ts";

const emptyRead: FireRead = {
  async queryFires() {
    return [];
  },
  async queryProvinceFires() {
    return [];
  },
  async countFires() {
    return 0;
  },
  async heat() {
    return [];
  },
  async counts() {
    return [];
  },
  async lastUpdated() {
    return null;
  },
  async provincesSince() {
    return [];
  },
  async lastRuns() {
    return [];
  },
  async freshness() {
    return EMPTY_FRESHNESS;
  },
};

class MemoryObjects implements ObjectStore {
  readonly map = new Map<string, unknown>();
  puts = 0;

  async putJson(key: string, value: unknown): Promise<void> {
    this.puts += 1;
    this.map.set(key, value);
  }

  async getJson(key: string): Promise<unknown> {
    return this.map.get(key) ?? null;
  }
}

describe("spread model", () => {
  it("sends the head downwind and grows with time", () => {
    const sample = { tempC: 32, rhPct: 40, windKmh: 20, windFromDeg: 0 };
    expect(windToDeg(0)).toBe(180);
    const six = spreadShape({ lon: 108, lat: 16 }, sample, 6);
    const day = spreadShape({ lon: 108, lat: 16 }, sample, 24);
    expect(six.headingDeg).toBe(180);
    expect(six.head[1]).toBeLessThan(16);
    expect(day.headKm).toBeGreaterThan(six.headKm * 3);
    expect(six.ring[0]).toEqual(six.ring[six.ring.length - 1]);
    expect(six.flankKm).toBeLessThan(six.headKm);
  });

  it("stretches toward the west when the wind comes from the east", () => {
    const shape = spreadShape({ lon: 108, lat: 16 }, { tempC: 30, rhPct: 50, windKmh: 18, windFromDeg: 90 }, 12);
    expect(shape.headingDeg).toBe(270);
    expect(shape.head[0]).toBeLessThan(108);
  });

  it("raises the model index when the air is hotter, drier, and windier", () => {
    const calm = { tempC: 18, rhPct: 90, windKmh: 4, windFromDeg: 0 };
    const harsh = { tempC: 36, rhPct: 25, windKmh: 32, windFromDeg: 0 };
    expect(modelIndex(calm)).toBeGreaterThanOrEqual(0);
    expect(modelIndex(harsh)).toBeLessThanOrEqual(100);
    expect(modelIndex(harsh)).toBeGreaterThan(modelIndex(calm));
    expect(headRateKmh(harsh)).toBeGreaterThan(headRateKmh(calm));
  });

  it("never names the public field fwi", () => {
    const body = spreadApiBody(null);
    expect(JSON.stringify(body)).not.toMatch(/fwi/i);
    expect(body.mode).toBe("simulation");
  });
});

describe("spread cache", () => {
  it("drops an expired object and keeps a fresh one", async () => {
    const objects = new MemoryObjects();
    const now = new Date("2026-10-19T00:00:00.000Z");
    await writeSpreadCache(objects, {
      source: "noaa_gfs",
      attribution: "NOAA GFS",
      fetched_at: now.toISOString(),
      expires_at: new Date(now.getTime() + SPREAD_TTL_MS).toISOString(),
      run: "20261018T18Z",
      cells: [
        {
          id: "c16.00_108.00",
          lat: 16,
          lon: 108,
          temp_c: 30,
          rh_pct: 50,
          wind_kmh: 18,
          wind_from_deg: 40,
          model_index: 48,
        },
      ],
    });
    expect((await readSpreadCache(objects, now))?.cells).toHaveLength(1);
    expect(await readSpreadCache(objects, new Date(now.getTime() + SPREAD_TTL_MS + 1))).toBeNull();
  });

  it("keeps the busiest cells inside Vietnam and caps the list", () => {
    const points = [
      { lat: 16.02, lon: 108.1 },
      { lat: 16.04, lon: 108.12 },
      { lat: 10.8, lon: 106.7 },
      { lat: 1, lon: 1 },
    ];
    const cells = selectActiveCells(points, 1);
    expect(cells).toEqual([{ id: "c16.00_108.00", lat: 16, lon: 108, count: 2 }]);
  });

  it("serves the cache and does not call the upstream", async () => {
    const objects = new MemoryObjects();
    const now = new Date("2026-10-19T03:00:00.000Z");
    await writeSpreadCache(objects, {
      source: "noaa_gfs",
      attribution: "NOAA GFS test",
      fetched_at: now.toISOString(),
      expires_at: new Date(now.getTime() + 60_000).toISOString(),
      run: "20261018T18Z",
      cells: [
        {
          id: "c16.00_108.00",
          lat: 16,
          lon: 108,
          temp_c: 31,
          rh_pct: 60,
          wind_kmh: 12,
          wind_from_deg: 45,
          model_index: 40,
        },
      ],
    });
    const fetchMock = vi.fn();
    const response = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/spread"), {
      api: emptyRead,
      now,
      objects,
      cache: null,
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ mode: "cache", fresh: true, source: "noaa_gfs" });
    expect(JSON.stringify(body)).not.toMatch(/fwi/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a labelled simulation when the cache is empty", async () => {
    const response = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/spread"), {
      api: emptyRead,
      objects: new MemoryObjects(),
      cache: null,
    });
    expect(await response.json()).toMatchObject({ mode: "simulation", fresh: false, cells: [] });
  });
});

describe("NOAA GFS text", () => {
  it("builds a single-point ASCII url and parses u and v", () => {
    const cycle = gfsCycle(new Date("2026-10-19T12:00:00.000Z"));
    expect(cycle).toEqual({ date: "20261019", hour: "06" });
    expect(gfsIndex(16, 108)).toEqual({ lat: 424, lon: 432 });
    const url = gfsAsciiUrl({ date: cycle.date, hour: cycle.hour, lat: 16, lon: 108 });
    expect(url).toContain("https://nomads.ncep.noaa.gov/dods/gfs_0p25/gfs20261019/gfs_0p25_06z.ascii?");
    expect(url).toContain("tmp2m[6:6][424:424][432:432]");
    expect(url).not.toContain("open-meteo");
    const sample = parseGfsAscii(readFixture("test/fixtures/gfs/point.ascii"));
    expect(sample?.tempC).toBeCloseTo(30, 5);
    expect(sample?.rhPct).toBe(55);
    expect(windFromUv(5, 0).windFromDeg).toBeCloseTo(270);
    expect(sample?.windKmh).toBeCloseTo(18, 5);
  });
});

describe("spread points", () => {
  it("uses the map's public fire read and does not add a land-cover rule", async () => {
    const seen: Parameters<FireRead["queryFires"]>[0][] = [];
    const read: FireRead = {
      ...emptyRead,
      async queryFires(args) {
        seen.push(args);
        return [
          {
            lat: 16,
            lon: 108,
            frp: 12,
            confidence: "nominal",
            satellite: "VIIRS",
            acq_datetime_utc: "2026-10-19T00:00:00.000Z",
            province_code: "DN",
          },
        ];
      },
    };
    const now = new Date("2026-10-19T12:00:00.000Z");
    await expect(recentFirePoints(read, now)).resolves.toEqual([{ lat: 16, lon: 108 }]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.bbox).toBeNull();
    expect(seen[0]?.limit).toBe(400);
    expect(Date.parse(seen[0]?.end ?? "") - Date.parse(seen[0]?.start ?? "")).toBe(48 * 3_600_000);
  });
});

describe("spread refresh", () => {
  it("writes the cache from the fixture and skips a second fetch while it is fresh", async () => {
    const objects = new MemoryObjects();
    const now = new Date("2026-10-19T12:00:00.000Z");
    const ascii = readFixture("test/fixtures/gfs/point.ascii");
    const fetchMock = vi.fn(async () => new Response(ascii, { status: 200 }));
    const points = [
      { lat: 16.02, lon: 108.1 },
      { lat: 16.03, lon: 108.11 },
    ];
    const first = await runSpreadRefresh({ objects, fetch: fetchMock, now, points });
    expect(first.cells).toBe(1);
    expect(first.skipped).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const stored = await readSpreadCache(objects, now);
    expect(stored?.cells[0]).toMatchObject({ id: "c16.00_108.00", wind_from_deg: 270 });
    expect(JSON.stringify(stored)).not.toMatch(/fwi/i);
    const second = await runSpreadRefresh({ objects, fetch: fetchMock, now, points });
    expect(second.skipped).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not call the upstream when no fire cell is inside Vietnam", async () => {
    const objects = new MemoryObjects();
    const fetchMock = vi.fn();
    const result = await runSpreadRefresh({
      objects,
      fetch: fetchMock,
      now: new Date("2026-10-19T12:00:00.000Z"),
      points: [{ lat: 1, lon: 1 }],
    });
    expect(result.cells).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
