import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { latE4, lonE4 } from "../src/ids.ts";
import { runSpreadRefresh } from "../src/jobs/spread.ts";
import { D1FireRead, EMPTY_FRESHNESS, type FireRead } from "../src/store/read.ts";
import type { ObjectStore } from "../src/store/types.ts";
import { gfsCycle, gfsFilterUrl, gfsIndex, parseGfsAscii, parseGfsSubset, windFromUv } from "../src/weather/gfs.ts";
import { headRateKmh, modelIndex, spreadShape, windToDeg } from "../src/weather/spread.ts";
import { recentFirePoints } from "../src/weather/points.ts";
import { readSpreadCache, selectActiveCells, spreadApiBody, SPREAD_FAIL_TTL_MS, SPREAD_TTL_MS, writeSpreadCache } from "../src/weather/spread-cache.ts";
import { fixturePath, readFixture } from "./helpers.ts";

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
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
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
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("x-spread-mode")).toBeNull();
    expect(await response.json()).toMatchObject({ mode: "simulation", fresh: false, cells: [] });
  });

  it("does not store a simulated spread reply", async () => {
    const put = vi.fn(async () => {});
    const match = vi.fn(async () => undefined);
    const response = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/spread"), {
      api: emptyRead,
      objects: new MemoryObjects(),
      cache: { match, put },
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(put).not.toHaveBeenCalled();
    expect(match).toHaveBeenCalled();
  });

  it("stores a live spread reply for five minutes", async () => {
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
    const put = vi.fn(async () => {});
    const response = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/spread"), {
      api: emptyRead,
      now,
      objects,
      cache: { async match() { return undefined; }, put },
    });
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(put).toHaveBeenCalledTimes(1);
  });
});

describe("NOAA GFS text", () => {
  it("builds a Vietnam GRIB filter url and reads one grid point", () => {
    const cycle = gfsCycle(new Date("2026-10-19T12:00:00.000Z"));
    expect(cycle).toEqual({ date: "20261019", hour: "06" });
    expect(gfsIndex(16, 108)).toEqual({ lat: 424, lon: 432 });
    const url = gfsFilterUrl({ date: cycle.date, hour: cycle.hour });
    expect(url).toContain("https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl?");
    expect(url).toContain("file=gfs.t06z.pgrb2.0p25.f006");
    expect(url).toContain("dir=%2Fgfs.20261019%2F06%2Fatmos");
    expect(url).toContain("toplat=23.5");
    expect(url).toContain("bottomlat=6.5");
    expect(url).toContain("leftlon=102");
    expect(url).toContain("rightlon=117.5");
    expect(url).not.toContain("dods");
    expect(url).not.toContain("open-meteo");
    const sample = parseGfsAscii(readFixture("test/fixtures/gfs/point.ascii"));
    expect(sample?.tempC).toBeCloseTo(30, 5);
    expect(sample?.rhPct).toBe(55);
    expect(windFromUv(5, 0).windFromDeg).toBeCloseTo(270);
    expect(sample?.windKmh).toBeCloseTo(18, 5);
    const grid = parseGfsSubset(readFileSync(fixturePath("test/fixtures/gfs/point.grib2")));
    const point = grid?.sample(16, 108);
    expect(point?.tempC).toBeCloseTo(22.03, 1);
    expect(point?.rhPct).toBeCloseTo(97.7, 1);
    expect(point?.windKmh).toBeGreaterThan(0);
    expect(grid?.sample(10, 105)).toBeNull();
  });

  it("rejects an empty GFS grid", () => {
    expect(parseGfsSubset(new Uint8Array())).toBeNull();
    expect(parseGfsSubset(new TextEncoder().encode("OpenDAP format has been retired"))).toBeNull();
    const header = new Uint8Array(16);
    header.set([71, 82, 73, 66]);
    expect(parseGfsSubset(header)).toBeNull();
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

  it("gives cropland and no-class points no cell and no shape", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at
      ) VALUES (?, 'N', 'VIIRS', '2024-04-01T00:00:00Z', ?, ?, ?, ?, 5, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', ?, '2026-01-01T00:00:00Z')`,
    );
    const put = (id: string, lat: number, lon: number, landcover: number | null) => {
      insert.run(id, lat, lon, latE4(lat), lonE4(lon), landcover);
    };
    const forest = [
      { lat: 16.1, lon: 108.1 },
      { lat: 9.9, lon: 105.1 },
    ];
    const banned = [
      { lat: 14.1, lon: 106.4, landcover: 40 },
      { lat: 12.3, lon: 109.2, landcover: null },
      { lat: 18.1, lon: 106.6, landcover: 80 },
      { lat: 11.4, lon: 107.4, landcover: 60 },
      { lat: 20.2, lon: 104.2, landcover: 30 },
      { lat: 21.6, lon: 105.6, landcover: 50 },
    ];
    put("trees", forest[0].lat, forest[0].lon, 10);
    put("mangrove", forest[1].lat, forest[1].lon, 95);
    for (const point of banned) put(`${point.landcover ?? "none"}`, point.lat, point.lon, point.landcover);
    // 1 null of 20 is exactly 5%, so cropland and a null class stay off the spread.
    for (let i = 0; i < 12; i++) {
      const lat = forest[0].lat + (i + 1) * 0.0001;
      put(`zpad-${i}`, lat, forest[0].lon, 10);
    }
    const points = await recentFirePoints(new D1FireRead(asD1(db)), new Date("2024-04-02T12:00:00Z"));
    expect(points).toEqual(forest);
    const cells = selectActiveCells(points);
    expect(cells.map((cell) => cell.id).sort()).toEqual(["c10.00_105.00", "c16.00_108.00"]);
    const weather = { tempC: 30, rhPct: 40, windKmh: 18, windFromDeg: 90 };
    const shapes = points.map((point) => spreadShape(point, weather, 6));
    expect(shapes).toHaveLength(2);
    for (const place of banned) {
      expect(points.some((point) => point.lat === place.lat && point.lon === place.lon)).toBe(false);
      expect(cells.some((cell) => cell.lat === Math.round(place.lat * 4) / 4 && cell.lon === Math.round(place.lon * 4) / 4)).toBe(false);
      expect(shapes.some((shape) => Math.hypot(shape.head[0] - place.lon, shape.head[1] - place.lat) < 0.2)).toBe(false);
    }
  });
});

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

describe("spread refresh", () => {
  it("writes the cache from the fixture and skips a second fetch while it is fresh", async () => {
    const objects = new MemoryObjects();
    const now = new Date("2026-10-19T12:00:00.000Z");
    const grib = readFileSync(fixturePath("test/fixtures/gfs/point.grib2"));
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(grib, { status: 200 }));
    const points = [
      { lat: 16.02, lon: 108.1 },
      { lat: 16.03, lon: 108.11 },
    ];
    const first = await runSpreadRefresh({ objects, fetch: fetchMock, now, points });
    expect(first.cells).toBe(1);
    expect(first.skipped).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const stored = await readSpreadCache(objects, now);
    expect(stored?.cells[0]).toMatchObject({ id: "c16.00_108.00", temp_c: 22, rh_pct: 98 });
    expect(stored?.cells[0]?.wind_kmh).toBeGreaterThan(0);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("filter_gfs_0p25.pl");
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

  it("does not cache an empty GFS grid as a live forecast", async () => {
    const objects = new MemoryObjects();
    const now = new Date("2026-10-19T12:00:00.000Z");
    const fetchMock = vi.fn(async () => new Response(new Uint8Array(), { status: 200 }));
    const result = await runSpreadRefresh({
      objects,
      fetch: fetchMock,
      now,
      points: [{ lat: 16.02, lon: 108.1 }],
    });
    expect(result).toMatchObject({ cells: 0, reason: "upstream_empty" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const stored = objects.map.get("weather/spread/latest.json") as { cells: unknown[]; fetched_at: string; expires_at: string; source: string };
    expect(stored.source).toBe("noaa_gfs");
    expect(stored.cells).toEqual([]);
    expect(Date.parse(stored.expires_at) - Date.parse(stored.fetched_at)).toBe(SPREAD_FAIL_TTL_MS);
  });
});
