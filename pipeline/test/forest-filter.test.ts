import { readFileSync } from "node:fs";
import { applyGuardedSql, sqlStatements } from "../src/migrate/guard.ts";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { detectionId, latE4, lonE4 } from "../src/ids.ts";
import {
  classifyDetections,
  confidenceOk,
  displayCoordinate,
  dropReason,
  formatUtcPlus7,
  insideVietnam,
  persistentIds,
  type ClassifiedInput,
} from "../src/filter/public.ts";
import { gibsPair, gibsThumbnail } from "../src/filter/imagery.ts";
import { THACH_DOI, susceptibilityFor } from "../src/filter/sonla.ts";
import { storeFilterReasons } from "../src/filter/persist.ts";
import { parsePowerBody, powerUrl } from "../src/filter/power.ts";
import { bundledProvinceIndex } from "../src/boundaries/bundled.ts";
import { FILTER_RECOMPUTE_SINCE } from "../src/jobs/firms.ts";
import { D1FireStore } from "../src/store/d1.ts";
import { D1FireRead, indexedPublicReadSql } from "../src/store/read.ts";
import { fixturePath } from "./helpers.ts";

function isoDay(start: string, offsetDays: number): string {
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function monthRow(prefix: string, year: number, month: number, day: number): ClassifiedInput {
  return row({
    id: `${prefix}-${year}-${month}-${day}`,
    lat: 21.5,
    lon: 104.2,
    province_code: "14",
    landcover_class: 10,
    acq_datetime_utc: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00Z`,
  });
}

function row(partial: Partial<ClassifiedInput> & Pick<ClassifiedInput, "lat" | "lon" | "acq_datetime_utc">): ClassifiedInput {
  const satellite = partial.satellite ?? "N";
  const time = partial.acq_datetime_utc;
  return {
    id: partial.id ?? detectionId(satellite, time, partial.lat, partial.lon),
    lat: partial.lat,
    lon: partial.lon,
    frp: partial.frp ?? 5,
    confidence: partial.confidence ?? "n",
    satellite,
    instrument: partial.instrument ?? "VIIRS",
    acq_datetime_utc: time,
    province_code: partial.province_code,
    landcover_class: partial.landcover_class,
    type: partial.type,
  };
}

describe("forest filter rules", () => {
  it("drops China and Hainan with outside_vn and keeps a point inside the OSM land boundary", () => {
    expect(insideVietnam(108.22, 16.07, bundledProvinceIndex)).toBe(true);
    expect(insideVietnam(110.35, 19.83, bundledProvinceIndex)).toBe(false);
    expect(insideVietnam(107.84, 23.39, bundledProvinceIndex)).toBe(false);
    const hainan = row({ lat: 19.83, lon: 110.35, acq_datetime_utc: "2024-03-01T00:00:00Z", landcover_class: 10 });
    const china = row({ lat: 23.39, lon: 107.84, acq_datetime_utc: "2024-03-01T01:00:00Z", province_code: null, landcover_class: 10 });
    const forest = row({
      lat: 21.5,
      lon: 104.2,
      acq_datetime_utc: "2024-03-01T02:00:00Z",
      province_code: "48",
      landcover_class: 10,
    });
    const result = classifyDetections([hainan, china, forest], false, bundledProvinceIndex);
    expect(result.summary.counts.outside_vn).toBe(2);
    expect(result.summary.counts.public).toBe(1);
    expect(result.publicPoints[0]?.province_code).toBe("48");
    expect(result.dropped.map((item) => item.reason)).toEqual(["outside_vn", "outside_vn"]);
    expect(JSON.stringify(result.summary)).not.toContain("19.83");
  });

  it("drops cropland, built-up, and other known classes", () => {
    const base = { lat: 16.07, lon: 108.22, province_code: "48", acq_datetime_utc: "2024-04-01T00:00:00Z" };
    expect(dropReason(row({ ...base, landcover_class: 40 }), new Set())).toBe("cropland");
    expect(dropReason(row({ ...base, province_code: "14", landcover_class: 40 }), new Set())).toBe("cropland");
    expect(dropReason(row({ ...base, landcover_class: 50 }), new Set())).toBe("built_up");
    expect(dropReason(row({ ...base, landcover_class: 30 }), new Set())).toBe("not_forest");
    expect(dropReason(row({ ...base, landcover_class: 80 }), new Set())).toBe("not_forest");
    expect(dropReason(row({ ...base, landcover_class: null }), new Set())).toBe("not_forest");
    expect(dropReason(row({ ...base, landcover_class: undefined }), new Set())).toBeNull();
    expect(dropReason(row({ ...base, landcover_class: 95 }), new Set())).toBe("near_built_up");
    expect(dropReason(row({ ...base, landcover_class: 10 }), new Set())).toBe("near_built_up");
    const remote = { ...base, lat: 21.5, lon: 104.2 };
    expect(dropReason(row({ ...remote, landcover_class: 95 }), new Set())).toBeNull();
    expect(dropReason(row({ ...remote, landcover_class: 10 }), new Set())).toBeNull();
  });

  it("drops FIRMS type other than vegetation, and keeps a missing type on forest", () => {
    const base = { lat: 21.5, lon: 104.2, province_code: "14", landcover_class: 10, acq_datetime_utc: "2024-04-02T00:00:00Z" };
    expect(dropReason(row({ ...base, type: 2 }), new Set())).toBe("non_vegetation");
    expect(dropReason(row({ ...base, type: 1 }), new Set())).toBe("non_vegetation");
    expect(dropReason(row({ ...base, type: 3 }), new Set())).toBe("non_vegetation");
    expect(dropReason(row({ ...base, type: 0 }), new Set())).toBeNull();
    expect(dropReason(row({ ...base, type: null }), new Set())).toBeNull();
    const outside = row({ lat: 19.8, lon: 109.2, province_code: null, landcover_class: 40, type: 2, acq_datetime_utc: "2024-04-02T00:00:00Z" });
    expect(dropReason(outside, new Set())).toBe("outside_vn");
  });

  it("hides year-round industrial heat and keeps seasonal burning", () => {
    const yearRound = Array.from({ length: 12 }, (_, month) =>
      Array.from({ length: 2 }, (_, day) =>
        row({
          id: `mill-${month + 1}-${day + 1}`,
          lat: 16.07,
          lon: 108.22,
          province_code: "48",
          landcover_class: 10,
          acq_datetime_utc: `2024-${String(month + 1).padStart(2, "0")}-${String(day + 1).padStart(2, "0")}T00:00:00Z`,
          confidence: "h",
        }),
      ),
    ).flat();
    const ids = persistentIds(yearRound);
    expect(ids.size).toBe(yearRound.length);
    expect(dropReason(yearRound[0], ids)).toBe("persistent");
    expect(classifyDetections(yearRound).summary.counts.persistent).toBe(24);
    expect(classifyDetections(yearRound).summary.counts.public).toBe(0);

    const short = Array.from({ length: 8 }, (_, index) =>
      row({
        lat: 21.5,
        lon: 104.2,
        province_code: "14",
        landcover_class: 10,
        acq_datetime_utc: `${isoDay("2024-01-01", index * 5)}T00:00:00Z`,
      }),
    );
    expect(persistentIds(short).size).toBe(0);
    expect(classifyDetections(short).summary.counts.public).toBe(8);

    const seasons = [2023, 2024, 2025].flatMap((year) =>
      [2, 3, 4].flatMap((month) =>
        Array.from({ length: 5 }, (_, day) =>
          row({
            id: `season-${year}-${month}-${day}`,
            lat: 21.5,
            lon: 104.2,
            province_code: "14",
            landcover_class: 10,
            acq_datetime_utc: `${year}-${String(month).padStart(2, "0")}-${String(day + 1).padStart(2, "0")}T00:00:00Z`,
          }),
        ),
      ),
    );
    expect(persistentIds(seasons).size).toBe(0);
    const seasonal = classifyDetections(seasons);
    expect(seasonal.summary.counts.persistent).toBe(0);
    expect(seasonal.summary.counts.public).toBeGreaterThan(0);

    const concentrated = [
      ...Array.from({ length: 20 }, (_, day) => monthRow("burn", 2024, 2, day + 1)),
      ...Array.from({ length: 20 }, (_, day) => monthRow("burn", 2024, 3, day + 1)),
      ...Array.from({ length: 20 }, (_, day) => monthRow("burn", 2024, 4, day + 1)),
      monthRow("burn", 2024, 1, 1),
      monthRow("burn", 2024, 5, 1),
      monthRow("burn", 2024, 6, 1),
      monthRow("burn", 2024, 7, 1),
      monthRow("burn", 2024, 8, 1),
    ];
    expect(persistentIds(concentrated).size).toBe(0);

    const unknown = row({
      id: "bare-cell",
      lat: 16.07,
      lon: 108.22,
      province_code: "48",
      landcover_class: null,
      acq_datetime_utc: "2024-06-01T00:00:00Z",
    });
    expect(dropReason(unknown, persistentIds(yearRound))).toBe("not_forest");
  });

  it("does not chain a fire front into one dot", () => {
    const step = 0.0077;
    const front = [0, 1, 2, 3].map((index) =>
      row({
        id: `front-${index}`,
        lat: 21.5 + index * step,
        lon: 104.2,
        province_code: "48",
        landcover_class: 10,
        satellite: index % 2 === 0 ? "N" : "N20",
        acq_datetime_utc: `2024-03-01T0${index}:00:00Z`,
        confidence: "h",
      }),
    );
    const result = classifyDetections(front);
    expect(result.summary.counts.public).toBe(2);
    expect(result.publicPoints.map((point) => point.id).sort()).toEqual(["front-0", "front-2"]);
  });

  it("hides a null landcover class as not_forest", () => {
    const unknown = row({
      id: "unknown",
      lat: 16.07,
      lon: 108.22,
      province_code: "48",
      landcover_class: null,
      satellite: "N",
      confidence: "h",
      acq_datetime_utc: "2024-04-01T00:00:00Z",
    });
    const again = row({
      id: "unknown-again",
      lat: 16.074,
      lon: 108.224,
      province_code: "48",
      landcover_class: null,
      satellite: "N20",
      confidence: "n",
      acq_datetime_utc: "2024-04-01T06:00:00Z",
    });
    const grass = row({
      id: "grass",
      lat: 15.2,
      lon: 108.4,
      province_code: "48",
      landcover_class: 30,
      acq_datetime_utc: "2024-04-02T00:00:00Z",
    });
    const result = classifyDetections([unknown, again, grass]);
    expect(result.summary.counts).not.toHaveProperty("no_landcover");
    expect(result.summary.counts.not_forest).toBe(3);
    expect(result.summary.counts.public).toBe(0);
    expect(result.summary.counts.duplicate).toBe(0);
    expect(result.publicPoints).toEqual([]);
  });

  it("labels a corroborated forest detection as likely fire and a lone one as heat", () => {
    const first = row({
      lat: 21.5,
      lon: 104.2,
      province_code: "14",
      landcover_class: 10,
      satellite: "N",
      confidence: "n",
      acq_datetime_utc: "2024-03-01T00:00:00Z",
      frp: 4,
    });
    const second = row({
      lat: 21.505,
      lon: 104.204,
      province_code: "48",
      landcover_class: 10,
      satellite: "N20",
      confidence: "h",
      acq_datetime_utc: "2024-03-01T06:00:00Z",
      frp: 12,
    });
    const third = row({
      lat: 21.504,
      lon: 104.203,
      province_code: "48",
      landcover_class: 95,
      satellite: "Terra",
      instrument: "MODIS",
      confidence: "80",
      acq_datetime_utc: "2024-03-01T03:00:00Z",
      frp: 9,
    });
    const alone = row({
      lat: 21.52,
      lon: 104.22,
      province_code: "48",
      landcover_class: 10,
      satellite: "N",
      confidence: "h",
      acq_datetime_utc: "2024-05-01T00:00:00Z",
    });
    const low = [
      row({
        lat: 15.1,
        lon: 108.4,
        province_code: "48",
        landcover_class: 10,
        satellite: "N",
        confidence: "l",
        acq_datetime_utc: "2024-06-01T00:00:00Z",
      }),
      row({
        lat: 15.101,
        lon: 108.401,
        province_code: "48",
        landcover_class: 10,
        satellite: "A",
        instrument: "MODIS",
        confidence: "10",
        acq_datetime_utc: "2024-06-01T04:00:00Z",
      }),
    ];
    expect(confidenceOk("l")).toBe(false);
    expect(confidenceOk("10")).toBe(false);
    expect(confidenceOk("n")).toBe(true);
    expect(confidenceOk("30")).toBe(true);
    const corroborated = classifyDetections([first, second, third, alone, ...low]);
    expect(corroborated.summary.counts.public).toBe(3);
    expect(corroborated.summary.counts.duplicate).toBe(3);
    const likely = corroborated.publicPoints.find((point) => point.label === "likely_fire");
    expect(likely?.satellite).toBe("N20");
    expect(likely?.id).toBe(second.id);
    expect(corroborated.publicPoints.filter((point) => point.label === "heat")).toHaveLength(2);
    expect(formatUtcPlus7("2024-03-01T00:00:00Z")).toBe("2024-03-01T07:00:00+07:00");
    expect(formatUtcPlus7("2024-03-01T17:30:00Z")).toBe("2024-03-02T00:30:00+07:00");
    expect(displayCoordinate(16.07129)).toBe(16.0713);
    expect(displayCoordinate(108.22004)).toBe(108.22);
  });

  it("hides Sơn La cropland and leaves forest unscored", () => {
    const field = row({
      lat: 21.3,
      lon: 103.9,
      province_code: "14",
      landcover_class: 40,
      satellite: "N",
      confidence: "h",
      acq_datetime_utc: "2024-03-02T00:00:00Z",
    });
    const again = row({
      lat: 21.305,
      lon: 103.905,
      province_code: "14",
      landcover_class: 40,
      satellite: "N20",
      confidence: "n",
      acq_datetime_utc: "2024-03-02T04:00:00Z",
    });
    const forest = row({
      lat: 21.5,
      lon: 104.2,
      province_code: "14",
      landcover_class: 10,
      confidence: "h",
      acq_datetime_utc: "2024-03-02T00:00:00Z",
    });
    const elsewhere = row({
      lat: 16.2,
      lon: 108.0,
      province_code: "48",
      landcover_class: 40,
      acq_datetime_utc: "2024-03-02T00:00:00Z",
    });
    const result = classifyDetections([field, again, forest, elsewhere]);
    expect(result.summary.counts.cropland).toBe(3);
    expect(result.summary.counts.public).toBe(1);
    expect(result.publicPoints.find((point) => point.label === "agricultural_burning")).toBeUndefined();
    expect(result.publicPoints.map((point) => point.id)).toEqual([forest.id]);
    expect(result.publicPoints.find((point) => point.id === forest.id)?.label).toBe("heat");
    expect(susceptibilityFor("14", 10)?.type_vi).toBeNull();
    expect(susceptibilityFor("14", 40)?.type_vi).toBe("nương rẫy");
    expect(susceptibilityFor("14", 40)).not.toHaveProperty("score");
    expect(susceptibilityFor("48", 40)).toBeNull();
    expect(JSON.stringify(result.summary)).not.toContain("21.3");
  });
});

describe("imagery and weather helpers", () => {
  it("builds a GIBS thumbnail and prefers a stored Sentinel link", () => {
    const url = gibsThumbnail(16.07, 108.22, "2024-03-02");
    expect(url.startsWith("https://gibs.earthdata.nasa.gov/")).toBe(true);
    expect(url).toContain("VIIRS_SNPP_CorrectedReflectance_TrueColor");
    expect(url).toContain("TIME=2024-03-02");
    expect(url.toLowerCase()).not.toContain("google");
    expect(url.toLowerCase()).not.toContain("esri");
    expect(url.toLowerCase()).not.toContain("bing");
    const pair = gibsPair(16, 108, "2024-03-02T00:00:00Z");
    expect(pair.before.date).toBe("2024-03-01");
    expect(pair.after.date).toBe("2024-03-03");
    expect(pair.before.source).toBe("gibs");
    const today = new Date("2026-10-18T12:00:00Z");
    const live = gibsPair(16, 108, "2026-10-18T00:00:00Z", today);
    expect(live.before.date).toBe("2026-10-17");
    expect(live.after.date).toBe("2026-10-17");
  });

  it("reads a NASA POWER day and ignores the missing-value fill", () => {
    const url = powerUrl(16.07, 108.22, "2024-03-01");
    expect(url.startsWith("https://power.larc.nasa.gov/")).toBe(true);
    expect(url).not.toContain("open-meteo");
    const parsed = parsePowerBody(
      { properties: { parameter: { T2M: { "20240301": 28.14 }, RH2M: { "20240301": -999 }, WS10M: { "20240301": 2 }, PRECTOTCORR: { "20240301": 0 } } } },
      "2024-03-01",
    );
    expect(parsed).toMatchObject({ source: "NASA POWER", temp_c: 28.1, rh_pct: null, wind_ms: 2, precip_mm: 0 });
    expect(parsePowerBody({ properties: { parameter: { T2M: { "20240301": -999 } } } }, "2024-03-01")).toBeNull();
  });
});

function asD1(db: DatabaseSync, sqlLog?: string[]): D1Database {
  return {
    prepare(sql: string) {
      sqlLog?.push(sql);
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

describe("public D1 filter", () => {
  it("hides a null landcover row and an explicit non-forest class", async () => {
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
    insert.run("unknown", 16.4, 107.6, latE4(16.4), lonE4(107.6), null);
    insert.run("grass", 16.8, 107.9, latE4(16.8), lonE4(107.9), 30);
    insert.run("trees", 21.5, 104.2, latE4(21.5), lonE4(104.2), 10);
    // 1 null of 20 is exactly 5%, so the forest rule still hides null and grass.
    for (let i = 0; i < 17; i++) {
      const lat = 21.5 + (i + 1) * 0.0001;
      insert.run(`zpad-${String(i).padStart(2, "0")}`, lat, 104.2, latE4(lat), lonE4(104.2), 10);
    }
    const read = new D1FireRead(asD1(db));
    const window = { start: "2024-04-01T00:00:00Z", end: "2024-04-02T00:00:00Z", bbox: null };
    const points = await read.queryFires({ ...window, limit: 20 });
    expect(points.map((point) => point.id).sort()).toEqual(["trees"]);
    expect(await read.countFires(window)).toBe(1);
    expect(await read.getFire("grass")).toBeNull();
    expect(await read.getFire("unknown")).toBeNull();
    const response = await handleRequest(new Request("https://chayrung.vn/api/fire/unknown"), { api: read });
    expect(response.status).toBe(404);
    const trees = await handleRequest(new Request("https://chayrung.vn/api/fire/trees"), { api: read });
    expect(trees.status).toBe(200);
    const body = (await trees.json()) as { label: string; label_vi: string; label_en: string; landcover_class: number };
    expect(body.label).toBe("heat");
    expect(body.label_en).toBe("hotspot in forest");
    expect(body.label_vi).toBe("điểm nhiệt trong vùng rừng");
    expect(body.landcover_class).toBe(10);
    const summary = await read.filterSummary();
    expect(summary.counts).not.toHaveProperty("no_landcover");
    expect(summary.counts.not_forest).toBe(2);
    expect(summary.counts.public).toBe(1);
  });

  it("hides outside, cropland, and persistent rows from counts and serves one fire", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at
      ) VALUES (?, ?, 'VIIRS', ?, ?, ?, ?, ?, ?, ?, 'D', 'VIIRS_SNPP_SP', 0, ?, ?, '2026-01-01T00:00:00Z')`,
    );
    const put = (
      id: string,
      satellite: string,
      time: string,
      lat: number,
      lon: number,
      frp: number,
      confidence: string,
      province: string | null,
      landcover: number,
    ) => insert.run(id, satellite, time, lat, lon, latE4(lat), lonE4(lon), frp, confidence, province, landcover);
    put("forest", "N", "2024-03-01T00:00:00Z", 21.5, 104.2, 10, "h", "48", 10);
    put("again", "N20", "2024-03-01T05:00:00Z", 21.505, 104.204, 8, "n", "48", 10);
    put("field", "N", "2024-03-01T00:00:00Z", 16.2, 108.0, 4, "n", "48", 40);
    put("swidden", "N", "2024-03-02T00:00:00Z", 21.3, 103.9, 6, "h", "14", 40);
    put("swidden-again", "N20", "2024-03-02T04:00:00Z", 21.305, 103.905, 7, "n", "14", 40);
    put("sonla-forest", "N", "2024-03-03T00:00:00Z", 21.48, 104.18, 5, "h", "14", 10);
    put("hainan", "N", "2024-03-01T00:00:00Z", 19.83, 110.35, 9, "n", null, 10);
    for (let day = 0; day < 8; day++) {
      const date = isoDay("2024-01-04", day * 5);
      put(`mill-${day + 1}`, "N", `${date}T00:00:00Z`, 21.5, 104.2, 3, "h", "48", 10);
    }
    const read = new D1FireRead(asD1(db));
    const points = await read.queryFires({ start: "2024-01-01T00:00:00Z", end: "2024-04-01T00:00:00Z", bbox: null, limit: 100 });
    expect(points.map((point) => point.id)).not.toContain("swidden");
    expect(points.map((point) => point.id)).toContain("forest");
    expect(points.map((point) => point.id)).toContain("sonla-forest");
    expect(points.filter((point) => (point.id ?? "").startsWith("mill-"))).toHaveLength(8);
    expect(points.find((point) => point.label === "agricultural_burning")).toBeUndefined();
    expect(points.find((point) => point.id === "forest")?.label).toBe("likely_fire");
    expect(await read.countFires({ start: "2024-01-01T00:00:00Z", end: "2024-04-01T00:00:00Z", bbox: null })).toBe(10);
    const summary = await read.filterSummary();
    expect(summary.counts.outside_vn).toBe(1);
    expect(summary.counts.cropland).toBe(3);
    expect(summary.counts.persistent).toBe(0);
    expect(summary.counts.duplicate).toBe(1);
    expect(summary.counts.public).toBe(10);
    expect(JSON.stringify(summary)).not.toContain("110.35");
    const fire = await read.getFire("again");
    expect(fire?.id).toBe("forest");
    expect(fire?.label).toBe("likely_fire");
    expect(await read.getFire("hainan")).toBeNull();
    expect(await read.getFire("missing")).toBeNull();

    const response = await handleRequest(new Request("https://chayrung.vn/api/fire/forest"), {
      api: read,
      weatherFetch: async () =>
        new Response(
          JSON.stringify({
            properties: { parameter: { T2M: { "20240301": 29 }, RH2M: { "20240301": 70 }, WS10M: { "20240301": 1.5 }, PRECTOTCORR: { "20240301": 0 } } },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      label_vi: string;
      label_en: string;
      time_utc7: string;
      weather: { source: string; temp_c: number };
      imagery: { before: { source: string; date: string; url: string }; after: { source: string } };
      burned_area_ha: null;
      news: unknown[];
      district: null;
      forest_susceptibility: null;
      historical_record: null;
    };
    expect(body.label_vi).toBe("điểm nhiệt trong vùng rừng");
    expect(body.label_en).toBe("hotspot in forest");
    expect(body.forest_susceptibility).toBeNull();
    expect(body.historical_record).toBeNull();
    expect(body.time_utc7).toBe("2024-03-01T07:00:00+07:00");
    expect(body.weather.source).toBe("NASA POWER");
    expect(body.weather.temp_c).toBe(29);
    expect(body.imagery.before.source).toBe("gibs");
    expect(body.imagery.before.date).toBe("2024-02-29");
    expect(body.imagery.before.url).toContain("gibs.earthdata.nasa.gov");
    expect(body.imagery.after.source).toBe("gibs");
    expect(body.burned_area_ha).toBeNull();
    expect(body.news).toEqual([]);
    expect(body.district).toBeNull();
    const swiddenResponse = await handleRequest(new Request("https://chayrung.vn/api/fire/swidden-again"), {
      api: read,
    });
    expect(swiddenResponse.status).toBe(404);
    const sonlaResponse = await handleRequest(new Request("https://chayrung.vn/api/fire/sonla-forest"), {
      api: read,
    });
    expect(sonlaResponse.status).toBe(200);
    const swidden = (await sonlaResponse.json()) as {
      id: string;
      label: string;
      label_vi: string;
      label_en: string;
      forest_susceptibility: { type_vi: string | null; doi: string; scale: { vi: string; en: string }[] };
      historical_record: { vi: string; en: string; authors: string; doi: string };
    };
    expect(swidden.id).toBe("sonla-forest");
    expect(swidden.label).toBe("heat");
    expect(swidden.label_vi).toBe("điểm nhiệt trong vùng rừng");
    expect(swidden.label_en).toBe("hotspot in forest");
    expect(swidden.forest_susceptibility).not.toHaveProperty("score");
    expect(swidden.forest_susceptibility.type_vi).toBeNull();
    expect(swidden.forest_susceptibility.doi).toBe(THACH_DOI);
    expect(swidden.forest_susceptibility.scale.map((rung) => rung.vi)).toEqual([
      "rừng lá rộng thường xanh giàu (IIIa)",
      "nương rẫy",
      "tre, nứa, Loi, rừng phục hồi (NR), rừng trồng thông hoặc keo (RT)",
    ]);
    expect(swidden.forest_susceptibility.scale.every((rung) => !("score" in rung))).toBe(true);
    expect(swidden.historical_record).toEqual({
      vi: "Không phải điểm trên bản đồ. Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017) mô tả mức dễ cháy và ghi nhận lịch sử cháy ở Sơn La.",
      en: "Not map points. Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017) describe fire susceptibility and a historical record for Sơn La.",
      authors: "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh",
      doi: THACH_DOI,
    });
    const paperCounts = /327|1005\.9|1,005\.9|1\.005,9|Table 5|Bảng 5|Bắc Yên|Thuận Châu|Sốp Cộp/;
    expect(JSON.stringify(swidden.historical_record)).not.toMatch(paperCounts);
    expect(JSON.stringify(swidden.forest_susceptibility)).not.toMatch(paperCounts);
    expect(JSON.stringify(swidden.historical_record)).not.toMatch(/"lat"|"lon"/);
    const metaResponse = await handleRequest(new Request("https://chayrung.vn/api/meta"), { api: read });
    expect(metaResponse.status).toBe(200);
    const meta = await metaResponse.json();
    expect(JSON.stringify(meta)).not.toMatch(paperCounts);
    const hidden = await handleRequest(new Request("https://chayrung.vn/api/fire/hainan"), { api: read });
    expect(hidden.status).toBe(404);
    const missing = await handleRequest(new Request("https://chayrung.vn/api/nope"), { api: read });
    expect(missing.status).toBe(404);
  });

  it("uses a stored Sentinel pick and falls back to GIBS for the missing side", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at
      ) VALUES ('one', 'N', 'VIIRS', '2024-03-01T00:00:00Z', 16.07, 108.22, ${latE4(16.07)}, ${lonE4(108.22)}, 4, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', 10, '2026-01-01T00:00:00Z')`,
    ).run();
    db.prepare(
      `INSERT INTO fire_events (
        id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
        detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
      ) VALUES ('evt1', '2024-03-01T00:00:00Z', '2024-03-01T00:00:00Z', 16.07, 108.22, 108, 16, 108.1, 16.1, 1, 4, 4, 1, '48', 1.5, 36, '2026-01-01T00:00:00Z')`,
    ).run();
    db.prepare("INSERT INTO event_detections (event_id, detection_id) VALUES ('evt1', 'one')").run();
    const stac = {
      event_id: "evt1",
      before: {
        id: "s2-before",
        datetime: "2024-02-10T03:00:00Z",
        cloud_cover: 5,
        bbox: [108, 16, 108.2, 16.2],
        platform: "sentinel-2a",
        visual_href: null,
        swir_href: null,
        thumbnail_href: "https://example.com/before.jpg",
      },
      after: null,
      bbox: [108, 16, 108.2, 16.2],
      before_window: ["2024-02-01", "2024-03-01"],
      after_window: ["2024-03-02", "2024-03-31"],
      cloud_cover_max: 30,
    };
    db.prepare(
      `INSERT INTO event_detail (event_id, stac_json, district, updated_at) VALUES ('evt1', ?, 'Hòa Vang', '2026-01-01T00:00:00Z')`,
    ).run(JSON.stringify(stac));
    db.prepare(
      `INSERT INTO news_links (id, event_id, url, summary, source_name, published_at) VALUES ('n1', 'evt1', 'https://kiemlam.org.vn/example', 'Báo cáo ngắn', 'Kiểm lâm', '2024-03-02T00:00:00Z')`,
    ).run();
    const read = new D1FireRead(asD1(db));
    const response = await handleRequest(new Request("https://chayrung.vn/api/fire/one"), {
      api: read,
      objects: { async getJson() { return null; } },
    });
    const body = (await response.json()) as {
      district: string;
      imagery: { before: { source: string; url: string }; after: { source: string; url: string } };
      news: { url: string }[];
      weather: null;
      burned_area_ha: null;
    };
    expect(body.district).toBe("Hòa Vang");
    expect(body.imagery.before).toMatchObject({ source: "sentinel-2", url: "https://example.com/before.jpg" });
    expect(body.imagery.after.source).toBe("gibs");
    expect(body.imagery.after.url).toContain("gibs.earthdata.nasa.gov");
    expect(body.news).toEqual([
      expect.objectContaining({ url: "https://kiemlam.org.vn/example" }),
    ]);
    expect(body.weather).toBeNull();
    expect(body.burned_area_ha).toBeNull();
  });

  it("stores outside_vn when the audit columns exist and skips the write when they do not", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at
      ) VALUES (?, 'N', 'VIIRS', '2024-03-01T00:00:00Z', ?, ?, ?, ?, 4, 'n', 'D', 'VIIRS_SNPP_SP', 0, ?, 10, '2026-01-01T00:00:00Z')`,
    );
    insert.run("inside", 21.5, 104.2, latE4(21.5), lonE4(104.2), "14");
    insert.run("hainan", 19.83, 110.35, latE4(19.83), lonE4(110.35), null);
    const rows = [
      row({ id: "inside", lat: 21.5, lon: 104.2, province_code: "14", landcover_class: 10, acq_datetime_utc: "2024-03-01T00:00:00Z" }),
      row({ id: "hainan", lat: 19.83, lon: 110.35, province_code: null, landcover_class: 10, acq_datetime_utc: "2024-03-01T00:00:00Z" }),
    ];
    const runner = {
      async all(sql: string) {
        return db.prepare(sql).all() as Record<string, unknown>[];
      },
      async run(sql: string, args: unknown[]) {
        db.prepare(sql).run(...(args as never[]));
      },
    };
    expect(await storeFilterReasons(runner, rows)).toEqual({ stored: false, updated: 0 });
    db.exec(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
    expect(await storeFilterReasons(runner, rows)).toEqual({ stored: true, updated: 2 });
    const stored = db.prepare("SELECT id, filter_reason, label FROM detections ORDER BY id").all() as {
      id: string;
      filter_reason: string | null;
      label: string | null;
    }[];
    expect(stored).toEqual([
      { id: "hainan", filter_reason: "outside_vn", label: null },
      { id: "inside", filter_reason: null, label: "heat" },
    ]);
  });

  it("reads filter_reason from the index and aggregates the requested range in one scan", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, ?, ?, 5, 'n', 'D', 'VIIRS_SNPP_SP', 0, ?, ?, '2026-01-01T00:00:00Z', ?, ?)`,
    );
    const put = (
      id: string,
      time: string,
      lat: number,
      lon: number,
      province: string | null,
      landcover: number | null,
      reason: string | null,
      label: string | null,
    ) => insert.run(id, time, lat, lon, latE4(lat), lonE4(lon), province, landcover, reason, label);
    put("heat", "2024-03-02T00:00:00Z", 16.4, 107.6, "48", null, null, "heat");
    put("trees", "2024-03-03T00:00:00Z", 16.5, 107.7, "48", 10, null, "heat");
    put("mill", "2024-03-04T00:00:00Z", 16.6, 107.8, "48", 10, "persistent", null);
    put("china", "2024-01-02T00:00:00Z", 23.4, 107.8, null, 10, "outside_vn", null);
    put("gap", "2024-03-05T00:00:00Z", 23.2, 113.1, null, 10, null, null);
    // 1 null of 20 in March is exactly 5%, so the indexed read still requires forest.
    for (let i = 0; i < 16; i++) {
      put(`zpad-${i}`, "2024-03-02T00:00:00Z", 10 + i * 0.01, 106, "48", 10, "cropland", null);
    }
    const sqlLog: string[] = [];
    const read = new D1FireRead(asD1(db, sqlLog));
    let scans = 0;
    const original = read.queryFires.bind(read);
    read.queryFires = async (args) => {
      scans += 1;
      return original(args);
    };
    const response = await handleRequest(
      new Request("https://chayrung.vn/api/detections?from=2024-03-01&to=2024-03-31&limit=1"),
      { api: read },
    );
    expect(scans).toBe(1);
    const publicSql = sqlLog.filter(
      (sql) => sql.includes("FROM detections") && sql.includes("acq_datetime_utc") && sql.includes("UNION ALL"),
    );
    expect(publicSql.length).toBeGreaterThan(0);
    expect(publicSql.every((sql) => sql.includes("filter_reason IS NULL"))).toBe(true);
    expect(publicSql.every((sql) => sql.includes("UNION ALL") && sql.includes("filter_reason = ''"))).toBe(true);
    expect(publicSql.every((sql) => sql.includes("landcover_class IN (10, 95)"))).toBe(true);
    expect(publicSql.some((sql) => /filter_reason IS NULL OR/i.test(sql))).toBe(false);
    const body = (await response.json()) as { total: number; rows: unknown[]; truncated: boolean };
    expect(body.total).toBe(1);
    expect(body.rows).toHaveLength(1);
    expect(body.truncated).toBe(false);
    expect(await read.getFire("mill")).toBeNull();
    expect(await read.getFire("china")).toBeNull();
    expect(await read.getFire("gap")).toBeNull();
    expect(await read.getFire("heat")).toBeNull();
    const ranged = await read.filterSummary("2024-03-01T00:00:00Z", "2024-04-01T00:00:00Z");
    expect(ranged.truncated).toBe(false);
    expect(ranged.counts.outside_vn).toBe(1);
    expect(ranged.counts.persistent).toBe(1);
    expect(ranged.counts.not_forest).toBe(1);
    expect(ranged.counts.public).toBe(1);
    expect(ranged.counts.kept).toBe(1);
    const all = await read.filterSummary();
    expect(all.counts.outside_vn).toBe(2);
    expect(all.counts.not_forest).toBe(1);
    expect(all.counts.public).toBe(1);
    const summary = await handleRequest(
      new Request("https://chayrung.vn/api/filter-summary?from=2024-03-01&to=2024-03-31"),
      { api: read },
    );
    const summaryBody = (await summary.json()) as { counts: { outside_vn: number; public: number }; truncated: boolean };
    expect(summaryBody.counts.outside_vn).toBe(1);
    expect(summaryBody.counts.public).toBe(1);
    expect(summaryBody.truncated).toBe(false);
  });

  it("plans a public read on idx_detections_filter_reason_time", () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES ('one', 'N', 'VIIRS', '2024-03-02T00:00:00Z', 16.4, 107.6, ?, ?, 5, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', 10, '2026-01-01T00:00:00Z', NULL, 'heat')`,
    ).run(latE4(16.4), lonE4(107.6));
    db.exec("ANALYZE");
    const select =
      "id, lat, lon, frp, confidence, satellite, instrument, acq_datetime_utc, province AS province_code, landcover_class, type, label";
    const plan = db
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT * FROM (${indexedPublicReadSql(
           select,
           "acq_datetime_utc >= '2024-03-01T00:00:00Z' AND acq_datetime_utc < '2024-04-01T00:00:00Z' AND province IS NOT NULL",
         )}) ORDER BY acq_datetime_utc DESC, id DESC`,
      )
      .all() as { detail: string }[];
    const detail = plan.map((row) => row.detail).join("\n");
    expect(detail).toContain("USING INDEX idx_detections_filter_reason_time");
    expect(detail).not.toMatch(/SCAN detections/);
  });

  it("leaves a non-forest reason out of stats and province hotspots", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, province, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', '2024-03-02T00:00:00Z', ?, ?, ?, ?, ?, 'n', 'D', 'VIIRS_SNPP_SP', '48', '2026-01-01T00:00:00Z', ?, ?)`,
    );
    insert.run("trees", 16.4, 107.6, latE4(16.4), lonE4(107.6), 5, null, "heat");
    insert.run("field", 16.5, 107.7, latE4(16.5), lonE4(107.7), 9, "cropland", null);
    const read = new D1FireRead(asD1(db));
    expect(await read.counts("2024-03-01T00:00:00Z", "2024-03-03T00:00:00Z")).toEqual([
      { province_code: "48", count: 1, frp_sum: 5, frp_max: 5 },
    ]);
    const fires = await read.queryProvinceFires({
      province: "48",
      start: "2024-03-01T00:00:00Z",
      end: "2024-03-03T00:00:00Z",
      limit: 20,
    });
    expect(fires.map((point) => point.frp)).toEqual([5]);
  });

  it("hides a null class and Sơn La cropland when filter_reason is still empty", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', '2024-03-02T00:00:00Z', ?, ?, ?, ?, ?, 'n', 'D', 'VIIRS_SNPP_SP', 0, ?, ?, '2026-01-01T00:00:00Z', NULL, ?)`,
    );
    insert.run("trees", 16.4, 107.6, latE4(16.4), lonE4(107.6), 5, "48", 10, "heat");
    insert.run("unknown", 16.5, 107.7, latE4(16.5), lonE4(107.7), 8, "48", null, "heat");
    insert.run("swidden", 21.3, 103.9, latE4(21.3), lonE4(103.9), 6, "14", 40, "agricultural_burning");
    const pad = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', '2024-03-02T00:00:00Z', ?, ?, ?, ?, 1, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', 10, '2026-01-01T00:00:00Z', 'duplicate', NULL)`,
    );
    for (let i = 0; i < 17; i++) {
      const lat = 10 + i * 0.01;
      pad.run(`zpad-${i}`, lat, 106, latE4(lat), lonE4(106));
    }
    const read = new D1FireRead(asD1(db));
    const window = { start: "2024-03-01T00:00:00Z", end: "2024-03-03T00:00:00Z", bbox: null };
    expect((await read.queryFires({ ...window, limit: 20 })).map((point) => point.id)).toEqual(["trees"]);
    expect(await read.countFires(window)).toBe(1);
    expect(await read.getFire("unknown")).toBeNull();
    expect(await read.getFire("swidden")).toBeNull();
    db.prepare("UPDATE detections SET label = 'agricultural_burning' WHERE id = 'trees'").run();
    const stale = await handleRequest(new Request("https://chayrung.vn/api/fire/trees"), { api: read });
    expect(stale.status).toBe(200);
    const staleBody = (await stale.json()) as { label: string; label_vi: string; label_en: string };
    expect(staleBody.label).toBe("heat");
    expect(staleBody.label_vi).toBe("điểm nhiệt trong vùng rừng");
    expect(staleBody.label_en).toBe("hotspot in forest");
    expect(JSON.stringify(staleBody)).not.toContain("agricultural_burning");
    expect(JSON.stringify(staleBody)).not.toContain("Đốt nương rẫy");
    expect(await read.counts(window.start, window.end)).toEqual([
      { province_code: "48", count: 1, frp_sum: 5, frp_max: 5 },
    ]);
    const fires = await read.queryProvinceFires({ province: "14", start: window.start, end: window.end, limit: 20 });
    expect(fires).toEqual([]);
    const summary = await read.filterSummary();
    expect(summary.counts.public).toBe(1);
    expect(summary.counts.not_forest).toBe(1);
    expect(summary.counts.cropland).toBe(1);
    expect(summary.counts).not.toHaveProperty("no_landcover");
  });
});

describe("five-year filter recompute", () => {
  it("classifies 2021–2025 in month batches and leaves seasonal burning public", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, ?, ?, 4, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', ?, '2026-01-01T00:00:00Z', NULL, NULL)`,
    );
    const put = (id: string, time: string, lat: number, lon: number, landcover: number | null) =>
      insert.run(id, time, lat, lon, latE4(lat), lonE4(lon), landcover);
    for (const year of [2022, 2023, 2024, 2025]) {
      for (const month of [2, 3, 4]) {
        put(`season-${year}-${month}`, `${year}-${String(month).padStart(2, "0")}-15T00:00:00Z`, 22.4, 103.8, 10);
      }
    }
    for (let month = 1; month <= 12; month++) {
      put(`yr-${month}`, `2024-${String(month).padStart(2, "0")}-15T00:00:00Z`, 16.5, 107.5, 10);
    }
    put("yr-null", "2024-06-01T00:00:00Z", 16.5, 107.5, null);
    put("early", "2021-06-15T00:00:00Z", 16.2, 107.2, 10);
    put("late", "2025-11-15T00:00:00Z", 16.3, 107.3, 10);
    for (let i = 0; i < 60; i++) {
      const lat = 10 + i * 0.01;
      const lon = 106 + (i % 10) * 0.01;
      put(`bulk-${i}`, "2023-03-20T00:00:00Z", lat, lon, 10);
    }
    const sqlLog: string[] = [];
    const batches: number[] = [];
    const store = new D1FireStore(storeD1(db, sqlLog, batches));
    expect(FILTER_RECOMPUTE_SINCE.startsWith("2021-01-01")).toBe(true);
    const updated = await store.recomputePublicFilter(FILTER_RECOMPUTE_SINCE);
    expect(updated).toBeGreaterThan(60);
    const pageReads = sqlLog.filter((sql) => sql.includes("SELECT id, lat, lon"));
    expect(pageReads.length).toBeGreaterThan(1);
    expect(pageReads.every((sql) => sql.includes("acq_datetime_utc >= ?1") && sql.includes("acq_datetime_utc < ?2"))).toBe(true);
    expect(Math.max(...batches)).toBe(50);
    expect(batches.some((size) => size > 0 && size < 50)).toBe(true);

    const reasons = db.prepare("SELECT id, filter_reason FROM detections").all() as { id: string; filter_reason: string | null }[];
    const reason = new Map(reasons.map((row) => [row.id, row.filter_reason]));
    for (const [id, value] of reason) {
      if (id.startsWith("season-") || id === "early" || id === "late" || id.startsWith("bulk-")) {
        expect(value, id).not.toBe("persistent");
      }
    }
    for (let month = 1; month <= 12; month++) expect(reason.get(`yr-${month}`)).toBe("persistent");
    expect(reason.get("yr-null")).toBe("not_forest");

    const before = db.prepare("SELECT id, filter_reason, label FROM detections ORDER BY id").all();
    await store.recomputePublicFilter(FILTER_RECOMPUTE_SINCE);
    const after = db.prepare("SELECT id, filter_reason, label FROM detections ORDER BY id").all();
    expect(after).toEqual(before);
  });

  it("does not rewrite history when the cron ingests nothing or only a new cell-day", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, ?, ?, 4, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', 10, ?, NULL, NULL)`,
    );
    const put = (id: string, time: string, lat: number, lon: number, ingestedAt: string) =>
      insert.run(id, time, lat, lon, latE4(lat), lonE4(lon), ingestedAt);
    for (let i = 0; i < 40; i++) {
      put(`old-${i}`, `2022-06-${String((i % 27) + 1).padStart(2, "0")}T00:00:00Z`, 21.2, 105.4 + i * 0.05, "2022-06-01T00:00:00Z");
    }
    for (let month = 1; month <= 7; month++) {
      put(`win-${month}`, `2026-${String(month).padStart(2, "0")}-15T00:00:00Z`, 16.2, 107.2, "2026-01-01T00:00:00Z");
    }
    const now = "2026-10-18T00:00:00.000Z";
    put("fresh", "2026-08-15T00:00:00Z", 16.2, 107.2, now);
    const sqlLog: string[] = [];
    const store = new D1FireStore(storeD1(db, sqlLog, []));
    const idle = await store.recomputeIngestedFilter("2099-01-01T00:00:00.000Z", now);
    expect(idle).toBe(0);
    expect(sqlLog.some((sql) => sql.startsWith("UPDATE"))).toBe(false);

    const updated = await store.recomputeIngestedFilter(now, now);
    const bridge = sqlLog.find(sql => sql.includes("INDEXED BY idx_detections_time") && sql.includes("lat >="));
    expect(bridge).toBeDefined();
    const plan = db.prepare("EXPLAIN QUERY PLAN " + bridge).all() as Array<{detail:string}>;
    expect(plan.map(row => row.detail).join(" ")).toMatch(/SEARCH detections USING INDEX idx_detections_time .*acq_datetime_utc/);
    expect(updated).toBeGreaterThan(0);
    expect(updated).toBeLessThan(20);
    const reasons = db.prepare("SELECT id, filter_reason FROM detections").all() as { id: string; filter_reason: string | null }[];
    const reason = new Map(reasons.map((row) => [row.id, row.filter_reason]));
    for (let i = 0; i < 40; i++) expect(reason.get(`old-${i}`), `old-${i}`).toBeNull();
    for (let month = 1; month <= 7; month++) expect(reason.get(`win-${month}`)).toBe("persistent");
    expect(reason.get("fresh")).toBe("persistent");

    const again = await store.recomputeIngestedFilter(now, now);
    expect(again).toBe(0);
  });

  it("fills one month and writes nothing the second time", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, ingested_at, filter_reason, label
      ) VALUES ('m', 'N', 'VIIRS', '2024-03-02T00:00:00Z', 16.4, 107.6, ?, ?, 5, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', '2026-01-01T00:00:00Z', NULL, NULL)`,
    ).run(latE4(16.4), lonE4(107.6));
    const store = new D1FireStore(storeD1(db, [], []));
    expect(await store.recomputePublicFilterMonth("2024-03-01T00:00:00.000Z")).toBe(1);
    expect(await store.recomputePublicFilterMonth("2024-03-01T00:00:00.000Z")).toBe(0);
    const row = db.prepare("SELECT filter_reason, label FROM detections WHERE id = 'm'").get() as {
      filter_reason: string | null;
      label: string | null;
    };
    expect(row.filter_reason).toBe("not_forest");
    expect(row.label).toBeNull();
  });

  it("classifies the first and last instant of a month in that month", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, ?, ?, 5, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', '2026-01-01T00:00:00Z', NULL, NULL)`,
    );
    const put = (id: string, time: string, lat: number, lon: number) =>
      insert.run(id, time, lat, lon, latE4(lat), lonE4(lon));
    put("start", "2024-03-01T00:00:00Z", 16.4, 107.6);
    put("start-ms", "2024-03-01T00:00:00.000Z", 15.2, 108.4);
    put("end", "2024-03-31T23:59:00Z", 16.4, 107.6);
    put("next", "2024-04-01T00:00:00Z", 21.03, 105.85);
    put("next-ms", "2024-04-01T00:00:00.000Z", 20.2, 105.1);
    const store = new D1FireStore(storeD1(db, [], []));
    expect(await store.recomputePublicFilterMonth("2024-03-01T00:00:00.000Z")).toBe(3);
    expect(await store.recomputePublicFilterMonth("2024-04-01T00:00:00.000Z")).toBe(2);
    const rows = db.prepare("SELECT id, filter_reason, label FROM detections ORDER BY id").all() as {
      id: string;
      filter_reason: string | null;
      label: string | null;
    }[];
    expect(rows).toEqual([
      { id: "end", filter_reason: "not_forest", label: null },
      { id: "next", filter_reason: "not_forest", label: null },
      { id: "next-ms", filter_reason: "not_forest", label: null },
      { id: "start", filter_reason: "not_forest", label: null },
      { id: "start-ms", filter_reason: "not_forest", label: null },
    ]);
  });
});

describe("empty filter reason", () => {
  it("keeps a blank filter_reason on the public map", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0003_province.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, ?, ?, 5, 'n', 'D', 'VIIRS_SNPP_SP', 0, '48', '2026-01-01T00:00:00Z', ?, 'heat')`,
    );
    insert.run("blank", "2024-03-02T00:00:00Z", 16.4, 107.6, latE4(16.4), lonE4(107.6), "");
    insert.run("crop", "2024-03-03T00:00:00Z", 16.5, 107.7, latE4(16.5), lonE4(107.7), "cropland");
    const read = new D1FireRead(storeD1(db, [], []));
    expect(await read.countFires({ start: "2024-03-01T00:00:00Z", end: "2024-04-01T00:00:00Z", bbox: null })).toBe(1);
    expect((await read.getFire("blank"))?.id).toBe("blank");
    expect(await read.getFire("crop")).toBeNull();
  });
});

describe("guarded migrations", () => {
  it("applies 0009 again after a partial failure", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
    const sql = readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8");
    db.exec("ALTER TABLE detections ADD COLUMN filter_reason TEXT");
    applyGuardedSql(db, sql);
    applyGuardedSql(db, sql);
    const columns = new Set(
      (db.prepare("PRAGMA table_info(detections)").all() as { name: string }[]).map((row) => row.name),
    );
    expect(columns.has("filter_reason")).toBe(true);
    expect(columns.has("label")).toBe(true);
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map(
      (row) => row.name,
    );
    expect(indexes).toContain("idx_detections_filter_reason");
    expect(indexes).toContain("idx_detections_filter_reason_time");
    const daily = readFileSync(fixturePath("migrations/0010_public_daily_stats.sql"), "utf8");
    applyGuardedSql(db, daily);
    applyGuardedSql(db, daily);
    const dailyColumns = new Set(
      (db.prepare("PRAGMA table_info(event_daily_stats)").all() as { name: string }[]).map((row) => row.name),
    );
    expect(dailyColumns.has("public_detection_count")).toBe(true);
    expect(dailyColumns.has("public_sum_frp")).toBe(true);
    expect(dailyColumns.has("public_max_frp")).toBe(true);
  });

  it("records 0009 and 0010 only when their schema is already present", () => {
    const deploy = readFileSync(fixturePath("../docs/deploy.md"), "utf8");
    const section = deploy.slice(deploy.indexOf("## Forest filter"));
    expect(section).toContain("npx wrangler d1 migrations apply vn_wildfire --remote");
    expect(section).not.toContain("--file=migrations/0009_filter_reason.sql");
    expect(section).not.toContain("--file=migrations/0010_public_daily_stats.sql");
    expect(section).toContain("for state in queued in_progress waiting pending");
    expect(section).toContain("npx wrangler d1 export vn_wildfire --remote --output out/export/after-backfill.sql");
    expect(section).toContain("npx wrangler d1 export vn_wildfire --remote --output out/export/after-fill.sql");
    expect(section).toContain('npx wrangler r2 object put "vn-wildfire-assets/${key}" --file="$file" --remote');
    expect(section).toContain("find out/r2 -type f ! -name manifest.json");
    expect(section).toContain("Skipping backfill: github.sha");
    expect(section).toContain("Keeping those two from applying migrations at the same time is #28");
    expect(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8")).not.toContain("Main stops at 0005");
    const setLines = section.split("\n");
    const setAt = setLines.flatMap((line, index) => (line.trim() === "set -euo pipefail" ? [index] : []));
    expect(setAt.length).toBeGreaterThan(0);
    expect(setAt.every((index) => setLines[index - 1]?.trim() === "(")).toBe(true);
    const record9 = section.slice(section.indexOf("INSERT OR IGNORE INTO d1_migrations (name) SELECT '0009_filter_reason.sql'"), section.indexOf("INSERT OR IGNORE INTO d1_migrations (name) SELECT '0010_public_daily_stats.sql'"));
    const record10 = section.slice(section.indexOf("INSERT OR IGNORE INTO d1_migrations (name) SELECT '0010_public_daily_stats.sql'"));
    expect(record9).toContain("pragma_table_info('detections')");
    expect(record10).toContain("pragma_table_info('event_daily_stats')");

    const sql = readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8");
    const indexes = sqlStatements(sql).filter((statement) => /^CREATE INDEX/i.test(statement));
    expect(indexes).toHaveLength(2);
    expect(indexes.every((statement) => /^CREATE INDEX IF NOT EXISTS/i.test(statement))).toBe(true);
    const daily = readFileSync(fixturePath("migrations/0010_public_daily_stats.sql"), "utf8");
    expect(sqlStatements(daily).filter((statement) => /^ALTER TABLE/i.test(statement))).toHaveLength(3);

    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
    db.exec(
      "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
    );
    const mark9 =
      "INSERT OR IGNORE INTO d1_migrations (name) SELECT '0009_filter_reason.sql' WHERE (SELECT COUNT(*) FROM pragma_table_info('detections') WHERE name IN ('filter_reason', 'label')) = 2 AND (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('idx_detections_filter_reason', 'idx_detections_filter_reason_time')) = 2";
    const mark10 =
      "INSERT OR IGNORE INTO d1_migrations (name) SELECT '0010_public_daily_stats.sql' WHERE (SELECT COUNT(*) FROM pragma_table_info('event_daily_stats') WHERE name IN ('public_detection_count', 'public_sum_frp', 'public_max_frp')) = 3";
    db.exec(mark9);
    db.exec(mark10);
    expect(db.prepare("SELECT COUNT(*) AS n FROM d1_migrations").get()).toEqual({ n: 0 });
    db.exec(sql);
    db.exec(indexes.join(";\n"));
    db.exec(mark9);
    db.exec(mark9);
    db.exec(daily);
    db.exec(mark10);
    db.exec(mark10);
    expect(
      (db.prepare("SELECT name FROM d1_migrations ORDER BY name").all() as { name: string }[]).map((row) => row.name),
    ).toEqual(["0009_filter_reason.sql", "0010_public_daily_stats.sql"]);
  });

  it("records 0001 through 0006 only when their objects exist", () => {
    const deploy = readFileSync(fixturePath("../docs/deploy.md"), "utf8");
    const names = [
      "0001_init.sql",
      "0002_landcover.sql",
      "0003_province.sql",
      "0004_pipeline_runs.sql",
      "0005_heat_index.sql",
      "0006_daily_stats_day.sql",
    ];
    const statements = names.map((name) => {
      const marker = `INSERT OR IGNORE INTO d1_migrations (name) SELECT '${name}'`;
      const start = deploy.indexOf(marker);
      expect(start).toBeGreaterThanOrEqual(0);
      return deploy.slice(start, deploy.indexOf(";", start) + 1);
    });
    const book = "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)";
    const empty = new DatabaseSync(":memory:");
    empty.exec(book);
    for (const statement of statements) empty.exec(statement);
    expect(empty.prepare("SELECT COUNT(*) AS n FROM d1_migrations").get()).toEqual({ n: 0 });

    const ready = new DatabaseSync(":memory:");
    for (const file of names.map((name) => `migrations/${name}`)) {
      ready.exec(readFileSync(fixturePath(file), "utf8"));
    }
    ready.exec(book);
    for (const statement of statements) ready.exec(statement);
    expect(
      (ready.prepare("SELECT name FROM d1_migrations ORDER BY name").all() as { name: string }[]).map((row) => row.name),
    ).toEqual(names);
  });
});

function storeD1(db: DatabaseSync, sqlLog: string[], batches: number[]): D1Database {
  const rewrite = (sql: string, args: unknown[]) => {
    const values: unknown[] = [];
    const rewritten = sql.replace(/\?(\d+)/g, (_match, index: string) => {
      values.push(args[Number(index) - 1]);
      return "?";
    });
    return { sql: rewritten, values };
  };
  const prepare = (sql: string) => {
    sqlLog.push(sql);
    const make = (args: unknown[]) => ({
      bind(...next: unknown[]) {
        return make(next);
      },
      async all() {
        const query = rewrite(sql, args);
        return { results: db.prepare(query.sql).all(...(query.values as never[])) };
      },
      async run() {
        const query = rewrite(sql, args);
        db.prepare(query.sql).run(...(query.values as never[]));
        return { meta: { changes: 1 } };
      },
    });
    return make([]);
  };
  return {
    prepare,
    async batch(statements: { run: () => Promise<unknown> }[]) {
      batches.push(statements.length);
      const out = [];
      for (const statement of statements) out.push(await statement.run());
      return out;
    },
  } as unknown as D1Database;
}

it("uses covering indexes for history coverage and filtered heat without changing results",()=>{
 const db=new DatabaseSync(":memory:");
 for(const name of ["0001_init.sql","0002_landcover.sql","0003_province.sql","0009_filter_reason.sql","0011_verified_fires.sql"]){
  db.exec(readFileSync(fixturePath("migrations/"+name),"utf8"));
 }
 const where="acq_datetime_utc >= '2021-01-01' AND acq_datetime_utc < '2026-12-14'";
 const query=indexedPublicReadSql("lon,lat,frp",where+" AND landcover_class IN (10, 95) AND province IS NOT NULL AND (near_built_up IS NULL OR near_built_up=0)");
 for(const [index,klass] of [10,95,40].entries()){
  db.prepare("INSERT INTO detections(id,satellite,instrument,acq_datetime_utc,lat,lon,lat_e4,lon_e4,confidence,daynight,source,ingested_at,province,landcover_class,frp) VALUES(?,'N','VIIRS','2026-01-01',14,108,?,1080000,'h','D','test','2026-01-01','52',?,?)").run("point-"+index,140000+index,klass,index);
 }
 const before=db.prepare(query).all();
 expect(before).toHaveLength(2);
 db.exec(readFileSync(fixturePath("migrations/0021_history_reads.sql"),"utf8"));
 const plan=(sql:string)=>db.prepare("EXPLAIN QUERY PLAN "+sql).all().map(r=>r.detail).join(" ");
 expect(plan(query)).toContain("COVERING INDEX detection_forest_window");
 expect(plan("SELECT COUNT(*),SUM(landcover_class IS NULL) FROM detections WHERE "+where)).toContain("COVERING INDEX detection_time_coverage");
 expect(db.prepare(query).all()).toEqual(before);
 db.close();
});
