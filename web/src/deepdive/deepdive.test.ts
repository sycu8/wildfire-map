import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compass16, compass8, fill, gfsRun } from "./copy.ts";
import { frameStats } from "./scene/bench.ts";
import { arrivalAt, buildField, FRONT_BAND, HISTORY, NEVER, progressFor, ringRadii, rng, sitesByArrival } from "./scene/field.ts";
import { DRAW_CALL_CAP, FrameMonitor, nextDegrade, pickTier, settingsFor, type DeviceHints } from "./scene/quality.ts";
import { parseDeepDive, parseSceneGrids } from "./types.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../tests/fixtures/deepdive/${name}`, import.meta.url), "utf8"));

test("deep dive fixture parses with weather, projection, impact, and tech rows", () => {
  const dive = parseDeepDive(fixture("demo-nghe-an.json"));
  assert.ok(dive);
  assert.equal(dive.id, "demo-nghe-an");
  assert.equal(dive.demo, true);
  assert.equal(dive.severity.state, "active");
  assert.equal(dive.severity.intensity, "high");
  assert.equal(dive.origin.lat, 19.08);
  assert.equal(dive.weather?.cellId, "c19.00_104.75");
  assert.equal(dive.weather?.windToDeg, 339);
  assert.ok(dive.projection && dive.projection.ring.length > 10);
  assert.equal(dive.impact.status, "ok");
  assert.equal(dive.impact.originCommune, "Xã Châu Khê");
  assert.ok(dive.tech.some(([key]) => key === "gfs_run"));
  assert.ok(dive.points.length === 18);
  assert.match(dive.summaryVi, /^Ước tính/);
});

test("deep dive parser rejects broken bodies and drops Open-Meteo or non-http entries", () => {
  assert.equal(parseDeepDive(null), null);
  assert.equal(parseDeepDive({ id: "x" }), null);
  const body = fixture("demo-nghe-an.json") as Record<string, unknown>;
  const dive = parseDeepDive({
    ...body,
    ecmwf: { source: "open_meteo", temp_c: 20, rh_pct: 50 },
    weather: { ...(body.weather as object), source: "open_meteo" },
    articles: [{ url: "javascript:alert(1)", title: "x" }, { url: "https://example.org/a", title: "ok" }],
  });
  assert.ok(dive);
  assert.equal(dive.ecmwf, null);
  assert.equal(dive.weather, null);
  assert.deepEqual(dive.articles.map((article) => article.title), ["ok"]);
});

test("scene grids decode int16 heights and land-cover classes", () => {
  const grids = parseSceneGrids(fixture("demo-nghe-an.scene.json"));
  assert.ok(grids?.dem && grids.cover);
  assert.equal(grids.dem.cols, 161);
  assert.equal(grids.dem.heights.length, 161 * 161);
  const heights = Array.from(grids.dem.heights);
  assert.equal(Math.min(...heights), grids.dem.min);
  assert.equal(Math.max(...heights), grids.dem.max);
  assert.equal(grids.cover.classes.length, 128 * 128);
  assert.ok(grids.cover.classes.filter((value) => value === 10).length > 10000);
  assert.equal(parseSceneGrids({ bbox: [1, 2, 3] }), null);
});

test("copy helpers fill templates, name compass points, and shorten a GFS run", () => {
  assert.equal(fill("{a} và {b}", { a: 1, b: "x" }), "1 và x");
  assert.equal(fill("{missing}", {}), "{missing}");
  assert.equal(compass16(0, "vi"), "bắc");
  assert.equal(compass16(339, "en"), "north-northwest");
  assert.equal(compass16(-90, "en"), "west");
  assert.equal(compass8(339, "vi"), "bắc");
  assert.equal(compass8(320, "en"), "northwest");
  assert.equal(gfsRun("20261019T06Z"), "06Z 19/10");
});

const desktop: DeviceHints = {
  renderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)",
  software: false,
  memoryGb: 8,
  cores: 12,
  coarsePointer: false,
  viewportWidth: 1366,
  devicePixelRatio: 1,
  saveData: false,
};

test("tier: software GL, weak mobile GPUs, and save-data take the low tier; phones never take high", () => {
  assert.equal(pickTier(desktop), "high");
  assert.equal(pickTier({ ...desktop, renderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))" }), "low");
  assert.equal(pickTier({ ...desktop, software: true }), "low");
  assert.equal(pickTier({ ...desktop, saveData: true }), "low");
  const phone = { ...desktop, coarsePointer: true, viewportWidth: 390, devicePixelRatio: 3 };
  assert.equal(pickTier({ ...phone, renderer: "Mali-G52 MC2", memoryGb: 4 }), "low");
  assert.equal(pickTier({ ...phone, renderer: "Adreno (TM) 618", memoryGb: 4 }), "low");
  assert.equal(pickTier({ ...phone, renderer: "Adreno (TM) 618", memoryGb: 8 }), "mid");
  assert.equal(pickTier({ ...phone, renderer: "Adreno (TM) 740", memoryGb: 8 }), "mid");
  assert.equal(pickTier({ ...phone, renderer: "Apple GPU", memoryGb: null }), "mid");
  assert.equal(pickTier({ ...desktop, renderer: "Intel(R) UHD Graphics 620", memoryGb: 8 }), "low");
  assert.equal(pickTier({ ...desktop, renderer: "Intel Iris Xe", memoryGb: 8 }), "high");
});

test("tier settings cap pixel ratio and instance counts, and step down pixels before instances", () => {
  const phone = settingsFor("mid", 3);
  assert.equal(phone.pixelRatio, 1.5);
  assert.equal(settingsFor("low", 3).pixelRatio, 1);
  assert.ok(settingsFor("low", 1).flames < settingsFor("high", 1).flames);
  assert.ok(DRAW_CALL_CAP <= 12);
  assert.deepEqual(nextDegrade(phone), { kind: "pixel-ratio", value: 1 });
  assert.deepEqual(nextDegrade(settingsFor("mid", 1)), { kind: "tier", tier: "low" });
  assert.deepEqual(nextDegrade(settingsFor("low", 1)), { kind: "pixel-floor", value: 0.75 });
  assert.equal(nextDegrade({ ...settingsFor("low", 1), pixelRatio: 0.75 }), null);
});

test("frame monitor ignores warm-up and asks to degrade only after sustained slow frames", () => {
  const monitor = new FrameMonitor(40, 10);
  for (let i = 0; i < 10; i += 1) assert.equal(monitor.push(200), false);
  let fired = 0;
  for (let i = 0; i < 29; i += 1) if (monitor.push(16)) fired += 1;
  assert.equal(fired, 0);
  const slow = new FrameMonitor(40, 10);
  for (let i = 0; i < 10; i += 1) slow.push(60);
  for (let i = 0; i < 40; i += 1) if (slow.push(60)) fired += 1;
  assert.equal(fired, 1);
  assert.equal(slow.push(5000), false);
});

test("frame stats report fps and tail percentiles and drop hidden-tab gaps", () => {
  const stats = frameStats([...Array(95).fill(20), ...Array(5).fill(50), 4000]);
  assert.equal(stats.frames, 100);
  assert.equal(stats.p50Ms, 20);
  assert.equal(stats.p95Ms, 20);
  assert.equal(stats.p99Ms, 50);
  assert.equal(stats.worstMs, 50);
  assert.equal(stats.avgMs, 21.5);
  assert.equal(stats.fps, 46.5);
  assert.equal(frameStats([]).fps, 0);
});

test("ring radii measure from the focus to the boundary", () => {
  const square: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const radii = ringRadii(square, [0, 0]);
  assert.ok(Math.abs(radii[0]! - 1) < 1e-6);
  assert.ok(Math.abs(radii[45]! - Math.SQRT2) < 1e-6);
  assert.ok(Math.abs(radii[180]! - 1) < 1e-6);
});

test("arrival field burns history first, then the projected ellipse, and leaves the rest unburnt", () => {
  const dive = parseDeepDive(fixture("demo-nghe-an.json"));
  assert.ok(dive?.projection);
  const nowMs = Date.parse(dive.generatedAt);
  const field = buildField({
    bbox: dive.bbox,
    size: 128,
    points: dive.points.map((point) => ({ lon: point.lon, lat: point.lat, timeMs: Date.parse(point.timeUtc) })),
    nowMs,
    projection: { fromLon: dive.projection.from.lon, fromLat: dive.projection.from.lat, ring: dive.projection.ring },
  });
  const [west, south, east, north] = dive.bbox;
  const uv = (lon: number, lat: number): [number, number] => [(lon - west) / (east - west), (north - lat) / (north - south)];
  const origin = arrivalAt(field, ...uv(dive.origin.lon, dive.origin.lat));
  assert.ok(origin != null && origin < 0.02, `origin ${origin}`);
  const newest = dive.points.at(-1)!;
  const recent = arrivalAt(field, ...uv(newest.lon, newest.lat));
  assert.ok(recent != null && recent <= HISTORY && recent > HISTORY - 0.1, `recent ${recent}`);
  const ring = dive.projection.ring;
  const head = ring.reduce((best, pair) => (pair[1] > best[1] ? pair : best));
  const nearHead = arrivalAt(field, ...uv(head[0] * 0.9 + dive.projection.from.lon * 0.1, head[1] * 0.9 + dive.projection.from.lat * 0.1));
  assert.ok(nearHead != null && nearHead > HISTORY, `head ${nearHead}`);
  assert.equal(arrivalAt(field, 0.01, 0.01), null);
  assert.ok(field.data.includes(NEVER));
  const sites = sitesByArrival(field, 400, rng(7));
  assert.ok(sites.length > 300 && sites.length <= 400);
  const atNow = sites.filter((site) => HISTORY - site.arrival >= 0 && HISTORY - site.arrival < FRONT_BAND).length;
  const atLater = sites.filter((site) => 0.8 - site.arrival >= 0 && 0.8 - site.arrival < FRONT_BAND).length;
  assert.ok(atNow > 10 && atLater > 10, `${atNow} ${atLater}`);
});

test("timeline progress maps first detection, now, and +24 h", () => {
  assert.equal(progressFor(0, 0, 1000), 0);
  assert.equal(progressFor(1000, 0, 1000), HISTORY);
  assert.equal(progressFor(1000 + 24 * 3600_000, 0, 1000), 1);
  assert.equal(progressFor(1000 + 48 * 3600_000, 0, 1000), 1);
});
