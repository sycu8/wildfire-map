import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { routeApi, cacheSeconds, type ApiDeps } from "../src/api/handler.ts";
import {
  buildDeepDive,
  compass,
  intensityOf,
  nearestEcmwf,
  nearestGfs,
  sceneBox,
  severityOf,
  summarySentence,
  usablePoints,
} from "../src/deepdive/build.ts";
import { DEMO_VERIFIED_FIRE_IDS, fixtureFire, fixtureSource } from "../src/deepdive/fixtures.ts";
import { decodeLine, osmImpact, parseOsmTile, tileKeysAround, type OsmTile, type OsmTiles } from "../src/deepdive/osm.ts";
import { copDemUrl, demGrid, sampleTiles, type GridImage, type OpenTiff } from "../src/deepdive/scene.ts";
import { isVerifiedFireId, type VerifiedFire } from "../src/deepdive/types.ts";
import { openRemoteTiff } from "../src/worldcover/ingest.ts";
import { handleSite, matchSitePath } from "../src/seo/routes.ts";
import { EMPTY_FRESHNESS, type FireRead, type StoredFire } from "../src/store/read.ts";
import type { SpreadCacheFile } from "../src/weather/spread-cache.ts";
import type { NoonGridFile } from "../src/weather/opendata.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const NOW = new Date("2026-10-19T12:00:00Z");

function spreadFile(cells: SpreadCacheFile["cells"]): SpreadCacheFile {
  return {
    source: "noaa_gfs",
    attribution: "NOAA GFS 0.25° forecast",
    fetched_at: "2026-10-19T11:00:00Z",
    expires_at: "2026-10-19T17:00:00Z",
    run: "20261019T06Z",
    cells,
  };
}

const NGHE_AN_CELL = { id: "c19.00_104.75", lat: 19, lon: 104.75, temp_c: 33, rh_pct: 35, wind_kmh: 18, wind_from_deg: 225, model_index: 60 };

/** One synthetic OSM tile around the Nghệ An demo fire (19.08, 104.70). */
function syntheticTile(): OsmTile {
  const square = (lon: number, lat: number, half: number) => {
    const ring = [
      [lon - half, lat - half],
      [lon + half, lat - half],
      [lon + half, lat + half],
      [lon - half, lat + half],
      [lon - half, lat - half],
    ];
    const out: number[] = [];
    let px = 0;
    let py = 0;
    for (const [x, y] of ring) {
      const ix = Math.round(x * 1e4);
      const iy = Math.round(y * 1e4);
      out.push(ix - px, iy - py);
      px = ix;
      py = iy;
    }
    return out;
  };
  return {
    places: [
      [104.715, 19.1, "v", "Bản Trong Lửa"],
      [104.62, 19.02, "h", "Bản Xa"],
      [105.4, 19.9, "v", "Quá Xa"],
    ],
    communes: [["r1", "Xã Châu Khê", [square(104.7, 19.08, 0.05)]]],
    roads: [["T", "QL.7", "Quốc lộ 7", [[1047300, 190500, 0, 1000]]]],
  };
}

function tilesOf(tile: OsmTile | null): OsmTiles {
  return {
    async tile(key) {
      return key === "19_104" ? tile : null;
    },
  };
}

describe("verified fire contract", () => {
  it("accepts URL-safe ids only", () => {
    expect(isVerifiedFireId("demo-nghe-an")).toBe(true);
    expect(isVerifiedFireId("abc_123-XYZ")).toBe(true);
    expect(isVerifiedFireId("a/b")).toBe(false);
    expect(isVerifiedFireId("")).toBe(false);
    expect(isVerifiedFireId("x".repeat(97))).toBe(false);
  });

  it("serves demo fixtures with times relative to now and maps detections back", async () => {
    const source = fixtureSource(() => NOW);
    const fire = await source.get("demo-nghe-an");
    expect(fire?.demo).toBe(true);
    expect(fire?.points.length).toBeGreaterThan(10);
    expect(fire?.articles.every((article) => article.url.startsWith("https://example.org/"))).toBe(true);
    expect(await source.idForDetection("demo-nghe-an-3")).toBe("demo-nghe-an");
    expect(await source.idForDetection("demo-other-3")).toBeNull();
    expect(await source.get("nope")).toBeNull();
  });
});

describe("severity", () => {
  it("is active within 24 h, a smoulder risk at 24–48 h, and quiet after", () => {
    const fire = fixtureFire("demo-nghe-an", NOW) as VerifiedFire;
    const sorted = usablePoints(fire.points);
    expect(severityOf(sorted, NOW).state).toBe("active");
    expect(severityOf(sorted, new Date(NOW.getTime() + 30 * 3_600_000)).state).toBe("smoldering_risk");
    expect(severityOf(sorted, new Date(NOW.getTime() + 60 * 3_600_000)).state).toBe("quiet");
    expect(severityOf(sorted, NOW).estimate).toBe(true);
    const lao = fixtureFire("demo-lao-cai", NOW) as VerifiedFire;
    expect(severityOf(usablePoints(lao.points), NOW).state).toBe("smoldering_risk");
  });

  it("reads intensity from the map legend thresholds and the point count", () => {
    expect(intensityOf(5, 2)).toBe("low");
    expect(intensityOf(8, 2)).toBe("medium");
    expect(intensityOf(20, 2)).toBe("high");
    expect(intensityOf(3, 12)).toBe("medium");
    expect(intensityOf(3, 30)).toBe("high");
    expect(intensityOf(null, 1)).toBe("low");
  });

  it("picks the earliest detection as the origin even when points arrive unsorted", async () => {
    const fire = fixtureFire("demo-nghe-an", NOW) as VerifiedFire;
    const shuffled = { ...fire, points: [...fire.points].reverse() };
    const body = await buildDeepDive(shuffled, { now: NOW, spread: null, osm: null });
    const earliest = [...fire.points].sort((a, b) => Date.parse(a.time_utc) - Date.parse(b.time_utc))[0];
    expect(body?.origin.time_utc).toBe(earliest.time_utc);
    expect(body?.origin.time_utc7).toMatch(/\d{2}:\d{2}/);
  });
});

describe("weather", () => {
  it("uses the nearest GFS cell within 60 km and nothing further", () => {
    const far = { ...NGHE_AN_CELL, id: "far", lat: 21, lon: 106 };
    const picked = nearestGfs(spreadFile([far, NGHE_AN_CELL]), { lat: 19.09, lon: 104.71 });
    expect(picked?.cell_id).toBe("c19.00_104.75");
    expect(picked?.source).toBe("noaa_gfs");
    expect(picked?.wind_to_deg).toBe(45);
    expect(nearestGfs(spreadFile([far]), { lat: 19.09, lon: 104.71 })).toBeNull();
    expect(nearestGfs(null, { lat: 19.09, lon: 104.71 })).toBeNull();
  });

  it("takes ECMWF noon values but never an Open-Meteo grid", () => {
    const cell = { cell_id: "g1", lat: 19, lon: 104.75, date: "2026-10-19", temp_c: 31, rh_pct: 50, wind_kmh: 10, precip_mm: 0 };
    const ecmwf: NoonGridFile = { date: "2026-10-19", timezone: "Asia/Ho_Chi_Minh", source: "ecmwf_ifs", attribution: "ECMWF", cells: [cell] };
    expect(nearestEcmwf(ecmwf, { lat: 19.09, lon: 104.71 })?.source).toBe("ecmwf_ifs");
    expect(nearestEcmwf({ ...ecmwf, source: "open_meteo" }, { lat: 19.09, lon: 104.71 })).toBeNull();
  });
});

describe("projection and impact", () => {
  it("projects downwind from the newest points and lists what lies in the path", async () => {
    const fire = fixtureFire("demo-nghe-an", NOW) as VerifiedFire;
    const body = await buildDeepDive(fire, { now: NOW, spread: spreadFile([NGHE_AN_CELL]), osm: tilesOf(syntheticTile()) });
    expect(body).not.toBeNull();
    const projection = body!.projection!;
    expect(projection.estimate).toBe(true);
    expect(projection.heading_deg).toBe(45);
    expect(projection.head_km).toBeGreaterThan(1);
    expect(projection.area_ha).toBeGreaterThan(10);
    expect(projection.ring.length).toBeGreaterThan(20);
    expect(body!.impact.status).toBe("ok");
    expect(body!.impact.origin_commune).toBe("Xã Châu Khê");
    const inPath = body!.impact.settlements.find((place) => place.name === "Bản Trong Lửa");
    expect(inPath?.in_path).toBe(true);
    expect(body!.impact.settlements.some((place) => place.name === "Quá Xa")).toBe(false);
    expect(body!.impact.roads[0]).toMatchObject({ ref: "QL.7" });
    expect(body!.summary_vi).toMatch(/^Ước tính 24 giờ tới/);
    expect(body!.summary_vi).toContain("đông bắc");
    expect(body!.summary_vi).toContain("Bản Trong Lửa");
    expect(body!.summary_en).toMatch(/^Estimate for the next 24 hours/);
    expect(body!.summary_en).toContain("northeast");
    expect(body!.summary_en).toContain("possibly reaching");
    expect(body!.tech.spread_area_ha).toBe(projection.area_ha);
    expect(body!.weather?.model).toBe("NOAA GFS 0.25°");
  });

  it("says plainly when there is no GFS wind, and does not project", async () => {
    const fire = fixtureFire("demo-nghe-an", NOW) as VerifiedFire;
    const body = await buildDeepDive(fire, { now: NOW, spread: null, osm: tilesOf(syntheticTile()) });
    expect(body?.weather).toBeNull();
    expect(body?.projection).toBeNull();
    expect(body?.summary_vi).toContain("chưa có số liệu gió NOAA GFS");
    expect(body?.summary_en).toContain("no NOAA GFS wind");
    expect(body?.impact.origin_commune).toBe("Xã Châu Khê");
    expect(body?.impact.communes.find((item) => item.contains_origin)?.in_path).toBe(false);
    expect([...body!.impact.communes, ...body!.impact.settlements, ...body!.impact.roads].some((item) => item.in_path)).toBe(false);
  });

  it("does not project a quiet fire, and reports missing OSM tiles", async () => {
    const fire = fixtureFire("demo-nghe-an", NOW) as VerifiedFire;
    const later = new Date(NOW.getTime() + 72 * 3_600_000);
    const body = await buildDeepDive(fire, { now: later, spread: spreadFile([NGHE_AN_CELL]), osm: tilesOf(null) });
    expect(body?.severity.state).toBe("quiet");
    expect(body?.projection).toBeNull();
    expect(body?.impact.status).toBe("unavailable");
    expect(body?.summary_vi).toContain("hơn 48 giờ");
    expect(body?.summary_en).toContain("could not be read");
  });

  it("keeps the scene box between 16 and 20 km", () => {
    const fire = fixtureFire("demo-nghe-an", NOW) as VerifiedFire;
    const { bbox } = sceneBox(usablePoints(fire.points));
    const km = (bbox[3] - bbox[1]) * 110.574;
    expect(km).toBeGreaterThanOrEqual(15.9);
    expect(km).toBeLessThanOrEqual(20.1);
  });

  it("names compass points in both languages", () => {
    expect(compass(0, "vi")).toBe("bắc");
    expect(compass(225, "en")).toBe("southwest");
    expect(compass(359, "en")).toBe("north");
  });

  it("decodes delta lines and picks tiles around a point", () => {
    expect(decodeLine([1047000, 190800, 10, -5])).toEqual([
      [104.7, 19.08],
      [104.701, 19.0795],
    ]);
    expect(tileKeysAround({ lat: 19.98, lon: 104.5 }, 5)).toEqual(["19_104", "20_104"]);
  });

  it("summarises an empty neighbourhood without inventing places", async () => {
    const impact = await osmImpact(tilesOf({ places: [], communes: [], roads: [] }), { lat: 19.08, lon: 104.7 }, null, 5);
    const fire = fixtureFire("demo-nghe-an", NOW) as VerifiedFire;
    const severity = severityOf(usablePoints(fire.points), NOW);
    expect(summarySentence(severity, null, null, impact, "vi")).toContain("OSM không ghi khu dân cư nào");
  });
});

describe("bundled OSM tiles", () => {
  const dir = join(repoRoot, "web/public/osm/v1");
  it("parse, cover the mainland, and stay small", () => {
    const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as { tiles: string[] };
    expect(index.tiles).toContain("19_104");
    expect(index.tiles).toContain("21_105");
    let total = 0;
    for (const name of readdirSync(dir).filter((file) => /^\d+_\d+\.json$/.test(file))) {
      total += readFileSync(join(dir, name)).length;
      expect(parseOsmTile(JSON.parse(readFileSync(join(dir, name), "utf8"))), name).not.toBeNull();
    }
    expect(total).toBeLessThan(5_000_000);
  });

  it("finds the commune of the Nghệ An demo fire", async () => {
    const tile = parseOsmTile(JSON.parse(readFileSync(join(dir, "19_104.json"), "utf8")));
    const impact = await osmImpact(tilesOf(tile), { lat: 19.0802, lon: 104.7 }, null, 7);
    expect(impact.origin_commune).toMatch(/^Xã /);
  });
});

/** A fake COG: level 0 is 3600 px, level 1 1800, level 2 900. Pixel value = row * 10000 + col. */
function fakeTiff(reads: string[]): OpenTiff {
  return async (url) => ({
    async getImageCount() {
      return 3;
    },
    async getImage(index = 0): Promise<GridImage> {
      const size = 3600 / 2 ** index;
      return {
        getWidth: () => size,
        getHeight: () => size,
        async readRasters({ window }) {
          reads.push(`${url}#${index}:${window.join(",")}`);
          const [c0, r0, c1, r1] = window;
          const band = new Float32Array((c1 - c0) * (r1 - r0));
          for (let r = r0; r < r1; r += 1) for (let c = c0; c < c1; c += 1) band[(r - r0) * (c1 - c0) + (c - c0)] = (r % 100) * 10 + (c % 10);
          return [band];
        },
      };
    },
  });
}

describe("scene grids", () => {
  it("names Copernicus DEM tiles by their south-west corner", () => {
    expect(copDemUrl(19.08, 104.7)).toBe(
      "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N19_00_E104_00_DEM/Copernicus_DSM_COG_10_N19_00_E104_00_DEM.tif",
    );
  });

  it("reads one window from the coarsest overview finer than the grid", async () => {
    const reads: string[] = [];
    const out: number[] = [];
    const level = await sampleTiles(
      fakeTiff(reads),
      [
        { index: 0, lat: 19.5, lon: 104.5 },
        { index: 1, lat: 19.4, lon: 104.6 },
      ],
      () => ({ url: "t", west: 104, north: 20, spanDeg: 1 }),
      1 / 850,
      (index, value) => (out[index] = value),
    );
    expect(level).toBe(2);
    expect(reads).toHaveLength(1);
    expect(reads[0]).toBe("t#2:450,450,540,541");
    expect(out[0]).toBe((450 % 100) * 10 + (450 % 10));
  });

  it("splits samples across COG tiles and encodes int16 heights", async () => {
    const reads: string[] = [];
    const grid = await demGrid(fakeTiff(reads), [104.9, 19.9, 105.1, 20.1], 5);
    expect(new Set(reads.map((read) => read.split("#")[0])).size).toBe(4);
    expect(grid.cols).toBe(5);
    const bytes = Uint8Array.from(atob(grid.data), (char) => char.charCodeAt(0));
    expect(bytes.length).toBe(50);
    expect(grid.max).toBeGreaterThanOrEqual(grid.min);
  });
});

function stubRead(fire: Partial<StoredFire> | null): FireRead {
  return {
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
    async getFire() {
      return fire as StoredFire | null;
    },
  };
}

describe("remote COG client", () => {
  it("calls fetch unbound, as the Workers runtime requires", async () => {
    const calls: unknown[] = [];
    // Workers' fetch throws "Illegal invocation" when `this` is anything but the global scope.
    const strictFetch = function (this: unknown, ..._args: unknown[]) {
      calls.push(this);
      if (this !== undefined && this !== globalThis) return Promise.reject(new TypeError("Illegal invocation"));
      return Promise.resolve(new Response(new ArrayBuffer(0), { status: 416 }));
    } as unknown as typeof fetch;
    await openRemoteTiff(copDemUrl(19.08, 104.7), strictFetch).catch(() => undefined);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((value) => value === undefined || value === globalThis)).toBe(true);
  });
});

describe("deep-dive API", () => {
  const objects = {
    async getJson(key: string) {
      return key === "weather/spread/latest.json" ? spreadFile([NGHE_AN_CELL]) : null;
    },
  };
  const deps = (extra: Partial<ApiDeps> = {}): ApiDeps => ({ api: stubRead(null), now: NOW, objects, ...extra });

  it("is a 404 until a verified-fire source is wired", async () => {
    const response = await routeApi(new URL("https://x.test/api/verified-fires/demo-nghe-an"), deps());
    expect(response.status).toBe(404);
  });

  it("returns the deep dive for a fixture fire", async () => {
    const response = await routeApi(new URL("https://x.test/api/verified-fires/demo-nghe-an"), deps({ verified: fixtureSource(() => NOW) }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.id).toBe("demo-nghe-an");
    expect(body.demo).toBe(true);
    expect((body.weather as { source: string }).source).toBe("noaa_gfs");
    expect(JSON.stringify(body)).not.toMatch(/open-meteo/i);
    expect(cacheSeconds("/api/verified-fires/demo-nghe-an")).toBe(300);
    expect(cacheSeconds("/api/verified-fires/demo-nghe-an/scene")).toBe(604_800);
  });

  it("rejects ids that are not URL-safe", async () => {
    const response = await routeApi(new URL("https://x.test/api/verified-fires/a.b"), deps({ verified: fixtureSource(() => NOW) }));
    expect(response.status).toBe(404);
  });

  it("serves scene grids, and a 503 the cache skips when nothing can be read", async () => {
    const ok = await routeApi(
      new URL("https://x.test/api/verified-fires/demo-nghe-an/scene"),
      deps({ verified: fixtureSource(() => NOW), openTiff: fakeTiff([]) }),
    );
    expect(ok.status).toBe(200);
    const grids = (await ok.json()) as { dem: { cols: number } | null; landcover: { cols: number } | null; attribution: string[] };
    expect(grids.dem?.cols).toBe(161);
    expect(grids.landcover?.cols).toBe(128);
    expect(grids.attribution.join(" ")).toContain("Copernicus");
    const failing: OpenTiff = async () => {
      throw new Error("offline");
    };
    const down = await routeApi(
      new URL("https://x.test/api/verified-fires/demo-nghe-an/scene"),
      deps({ verified: fixtureSource(() => NOW), openTiff: failing }),
    );
    expect(down.status).toBe(503);
  });

  it("links a popup detection to its verified fire", async () => {
    const fire: Partial<StoredFire> = {
      id: "demo-nghe-an-2",
      lat: 19.08,
      lon: 104.7,
      acq_datetime_utc: "2026-10-19T10:00:00Z",
      satellite: "N",
      instrument: "VIIRS",
      confidence: "n",
      frp: 12,
      province_code: "40",
      label: "likely_fire",
      news: [],
    };
    const response = await routeApi(new URL("https://x.test/api/fire/demo-nghe-an-2"), deps({ api: stubRead(fire), verified: fixtureSource(() => NOW) }));
    expect(response.status).toBe(200);
    expect(((await response.json()) as { verified_fire_id: string }).verified_fire_id).toBe("demo-nghe-an");
  });
});

describe("/fire/<id> page", () => {
  it("is a page with its own canonical URL and the SPA shell", async () => {
    expect(matchSitePath("/fire/demo-nghe-an")).toEqual({ type: "page", page: { kind: "fire", id: "demo-nghe-an" } });
    expect(matchSitePath("/fire/demo-nghe-an/")).toEqual({ type: "redirect", pathname: "/fire/demo-nghe-an" });
    expect(matchSitePath("/fire/a.b").type).not.toBe("page");
    expect(matchSitePath("/fire/").type).toBe("not_found");
    const assets = {
      async fetch() {
        return new Response('<html><head><link rel="stylesheet" href="/assets/i.css"></head><body><script type="module" src="/assets/i.js"></script></body></html>', {
          headers: { "content-type": "text/html" },
        });
      },
    };
    const response = await handleSite(new Request("https://firetrace.vn/fire/demo-nghe-an"), assets);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('data-hydrate="fire"');
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).toContain("/fire/demo-nghe-an");
    expect(html).toContain('src="/assets/i.js"');
  });

  it("keeps every demo id routable", () => {
    for (const id of DEMO_VERIFIED_FIRE_IDS) expect(matchSitePath(`/fire/${id}`).type).toBe("page");
  });
});
