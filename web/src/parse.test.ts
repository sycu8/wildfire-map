import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { GIBS_ACKNOWLEDGEMENT, TERRAIN_ATTRIBUTION, sentinelAttribution } from "./attribution.ts";
import { AWS_TERRAIN_TILES, SATELLITE_VIEW_MAX_ZOOM, TERRAIN_MAX_ZOOM, isAwsTerrain, resolveRelief, resolveSatellite, showsCopernicusDem } from "./config.ts";
import { dateSpanDays, parseFireQuery, parseHeatQuery, parseStatsQuery } from "../../pipeline/src/api/validate.ts";
import { HEAT_CELL, HEAT_CELLS, centroid, filterByCursor, mapWindow, parseDetections, parseFireDetail, parseFires, parseHeat, parseMeta, parseStats, plainConfidence, plainSatellite, rangeFor, rangeMillis, splitProvinces, type FirePoint, type Preset, type ProvinceFeature } from "./parse.ts";
import { formatSource, sourceLicence, sourceName, sourceShown } from "./i18n.ts";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../tests/fixtures/api");

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, name), "utf8"));
}

test("sentinel attribution sentence", () => {
  assert.equal(sentinelAttribution("2026"), "Contains modified Copernicus Sentinel data 2026");
});

test("parse fires keeps valid rows only", () => {
  const fires = parseFires({
    cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
    rows: [
      [16.5, 112, 12, "nominal", "VIIRS", "2026-10-18T00:00:00Z", "HS"],
      ["nope", 1, 1, "low", "MODIS", "2026-10-18T00:00:00Z", "HN"],
    ],
  });
  assert.equal(fires.length, 1);
  assert.equal(fires[0].provinceCode, "HS");
  assert.equal(fires[0].frp, 12);
});

test("landcoverPending is true only when the API flag is true", () => {
  const pending = parseDetections({
    cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
    rows: [[16.1, 108.1, 4, "n", "N", "2026-10-18T00:00:00Z", "48"]],
    total: 3,
    landcoverPending: true,
  });
  assert.equal(pending.landcoverPending, true);
  assert.equal(pending.total, 3);
  const quiet = parseDetections({
    cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
    rows: [[16.1, 108.1, 4, "n", "N", "2026-10-18T00:00:00Z", "48"]],
    landcoverPending: false,
  });
  assert.equal(quiet.landcoverPending, false);
  assert.equal(parseStats({ total: 1, landcoverPending: true }).landcoverPending, true);
  assert.equal(parseStats({ total: 1 }).landcoverPending, false);
});

test("stats read frp_sum and leave missing heat empty", () => {
  const stats = parseStats({
    last_updated: "2026-10-18T03:00:00Z",
    total: 4,
    total_frp: 20,
    provinces: [
      { province_code: "01", count: 4, frp_sum: 20, frp_max: 9 },
      { province_code: "hoang-sa", count: 1, parent_id: "48" },
    ],
  });
  assert.equal(stats.totalCount, 4);
  assert.equal(stats.totalFrp, 20);
  assert.equal(stats.provinces[0].frp, 20);
  assert.equal(stats.provinces[0].frpMax, 9);
  assert.equal(stats.provinces[1].frp, null);
  assert.equal(stats.provinces[1].frpMax, null);
  assert.equal(stats.provinces[1].parentId, "48");
  const missing = parseStats({ total: 2, provinces: [{ code: "01", count: 2 }] });
  assert.equal(missing.totalFrp, null);
  assert.equal(missing.provinces[0].frp, null);
});

test("ranges are calendar days the API accepts", () => {
  const now = Date.parse("2026-10-18T12:00:00Z");
  const day = rangeFor("24h", now);
  assert.equal(day.from, "2026-10-17");
  assert.equal(day.to, "2026-10-18");
  assert.match(day.from, /^\d{4}-\d{2}-\d{2}$/);
  const year = rangeFor("1y", now);
  const span = (Date.parse(`${year.to}T00:00:00Z`) - Date.parse(`${year.from}T00:00:00Z`)) / 86_400_000;
  assert.equal(year.from, "2025-10-18");
  assert.ok(span === 365);
  assert.deepEqual(rangeFor("3y", now), { from: "2023-10-18", to: year.to });
  assert.equal(rangeMillis("3y", now).fromMs, Date.parse("2023-10-18T00:00:00Z"));
  const history = rangeFor("5y", now);
  assert.equal(history.from, "2021-10-18");
  assert.equal(history.to, "2026-10-18");
  const later = rangeFor("5y", Date.parse("2027-01-11T00:00:00Z"));
  assert.equal(later.from, "2022-01-11");
  assert.equal(later.to, "2027-01-11");
  const evening = Date.parse("2026-10-18T17:30:00Z");
  const vietnam = rangeFor("5y", evening);
  assert.equal(vietnam.from, "2021-10-19");
  assert.equal(vietnam.to, "2026-10-19");
  assert.equal(rangeFor("5y", Date.parse("2024-02-29T02:00:00Z")).from, "2019-02-28");
  assert.equal(rangeFor("24h", evening).from, "2026-10-18");
  assert.equal(rangeFor("24h", evening).to, "2026-10-19");
  assert.equal(rangeFor("7d", evening).from, "2026-10-12");
  assert.equal(rangeFor("7d", evening).to, "2026-10-19");
  assert.equal(rangeFor("30d", evening).from, "2026-09-19");
  assert.equal(rangeFor("30d", evening).to, "2026-10-19");
  assert.equal(rangeFor("1y", evening).from, "2025-10-19");
  assert.equal(rangeFor("1y", evening).to, "2026-10-19");
  assert.deepEqual(mapWindow("7d", 1, evening), rangeFor("7d", evening));
  assert.equal(parseStatsQuery(new URLSearchParams(later)).ok, true);
});

test("presets pass the real date validator", () => {
  const now = Date.parse("2026-10-18T12:00:00Z");
  const presets: Preset[] = ["24h", "7d", "30d", "1y", "3y", "5y"];
  for (const preset of presets) {
    const stats = rangeFor(preset, now);
    const statsResult = parseStatsQuery(new URLSearchParams(stats));
    assert.equal(statsResult.ok, true, `${preset} stats`);
    for (const cursor of preset === "5y" ? [0, 0.25, 0.5, 0.75, 1] : [1]) {
      const points = mapWindow(preset, cursor, now);
      const fires = parseFireQuery(new URLSearchParams(points));
      assert.equal(fires.ok, true, `${preset} detections at ${cursor}`);
      assert.deepEqual(points, stats);
      assert.equal(parseHeatQuery(new URLSearchParams(points)).ok, true);
    }
  }
  const whole = rangeFor("5y", now);
  assert.equal(parseFireQuery(new URLSearchParams(whole)).ok, true);
  assert.ok(dateSpanDays(whole.from, whole.to) > 366);
  assert.ok(dateSpanDays(whole.from, whole.to) <= 2200);
  const end = mapWindow("5y", 1, now);
  assert.equal(end.from, "2021-10-18");
  assert.equal(end.to, "2026-10-18");
  const start = mapWindow("5y", 0, now);
  assert.equal(start.from, "2021-10-18");
  assert.equal(start.to, "2026-10-18");
  const rolled = Date.parse("2027-01-11T00:00:00Z");
  const rolledStart = mapWindow("5y", 0, rolled);
  assert.equal(rolledStart.from, "2022-01-11");
  assert.equal(rolledStart.to, "2027-01-11");
  assert.ok(dateSpanDays(rangeFor("5y", rolled).from, rangeFor("5y", rolled).to) <= 2200);
});

test("satellite view stops around zoom 10", () => {
  assert.equal(SATELLITE_VIEW_MAX_ZOOM, 10);
});

test("relief defaults to AWS terrain tiles", () => {
  const relief = resolveRelief("");
  assert.ok(relief);
  assert.equal(relief.tiles, AWS_TERRAIN_TILES);
  assert.equal(relief.maxZoom, TERRAIN_MAX_ZOOM);
  assert.equal(relief.synthetic, false);
  assert.equal(isAwsTerrain(relief), true);
  assert.equal(showsCopernicusDem(relief), false);
  assert.equal(resolveRelief("off"), null);
  const synthetic = resolveRelief("/terrain/{z}/{x}/{y}.png");
  assert.equal(synthetic?.synthetic, true);
  assert.equal(synthetic?.maxZoom, 6);
  assert.equal(isAwsTerrain(synthetic), false);
  const custom = resolveRelief("https://example.com/{z}/{x}/{y}.png");
  assert.equal(custom?.maxZoom, TERRAIN_MAX_ZOOM);
  assert.equal(isAwsTerrain(custom), false);
  assert.equal(showsCopernicusDem(resolveRelief("https://example.com/copernicus-dem/{z}/{x}/{y}.png")), true);
  assert.match(TERRAIN_ATTRIBUTION, /U\.S\. Geological Survey/);
  assert.match(TERRAIN_ATTRIBUTION, /ArcticDEM/);
});

test("detections keep a null FRP and report truncation", () => {
  const page = parseDetections({
    total: 17764,
    truncated: true,
    cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
    rows: [[16.1, 108.2, null, "n", "N", "2024-03-14T18:00:00Z", "48"]],
  });
  assert.equal(page.total, 17764);
  assert.equal(page.truncated, true);
  assert.equal(page.fires[0].frp, null);
  const bins = parseHeat({
    bins: [{ lon: 108.2, lat: 16.1, count: 40, frp_sum: 120.5, frp_max: 18 }],
  });
  assert.equal(bins[0].count, 40);
  assert.equal(bins[0].frpSum, 120.5);
  const meta = parseMeta({
    sources: [],
    freshness: { latest_detection_utc: "2024-03-14T18:40:00Z" },
  });
  assert.equal(meta.latestDetection, "2024-03-14T18:40:00Z");
  assert.equal(meta.builtUpKm, 5);
  assert.equal(parseMeta({ builtup_min_distance_km: 3 }).builtUpKm, 3);
  assert.equal(parseMeta({ builtup_min_distance_km: "3" }).builtUpKm, 3);
  assert.equal(parseMeta({ builtup_min_distance_km: 0 }).builtUpKm, 5);
});

test("satellite defaults to GIBS and the mosaic keeps the Copernicus sentence", () => {
  assert.equal(resolveSatellite("").attribution, GIBS_ACKNOWLEDGEMENT);
  assert.equal(resolveSatellite("").maxZoom, 8);
  assert.equal(
    resolveSatellite("/tiles/sentinel/{z}/{x}/{y}.jpg", "2026").attribution,
    sentinelAttribution("2026"),
  );
});

test("cursor keeps fires up to the cut", () => {
  const from = Date.parse("2026-10-01T00:00:00Z");
  const to = Date.parse("2026-10-11T00:00:00Z");
  const fires: FirePoint[] = [
    fire("2026-10-02T00:00:00Z"),
    fire("2026-10-09T00:00:00Z"),
  ];
  const shown = filterByCursor(fires, from, to, 0.5);
  assert.deepEqual(shown.map((item) => item.time), ["2026-10-02T00:00:00Z"]);
});

test("Hoàng Sa is listed immediately before Trường Sa from backend geometry", () => {
  const provinces: ProvinceFeature[] = [
    { code: "01", nameVi: "Hà Nội", nameEn: "Hanoi", geometry: { type: "Point", coordinates: [105.8, 21] } },
    { code: "truong-sa", nameVi: "Trường Sa", nameEn: "Trường Sa", geometry: { type: "Point", coordinates: [114, 10] } },
    { code: "hoang-sa", nameVi: "Hoàng Sa", nameEn: "Hoàng Sa", geometry: { type: "Point", coordinates: [112, 16.5] } },
  ];
  const split = splitProvinces(provinces);
  assert.deepEqual(split.islands.map((item) => item.code), ["hoang-sa", "truong-sa"]);
  assert.deepEqual(split.main.map((item) => item.code), ["01"]);
  const [lon, lat] = centroid(split.islands[1].geometry);
  assert.equal(lon, 114);
  assert.equal(lat, 10);
});

test("checked-in API fixtures match the detections contract", () => {
  const detections = parseDetections(fixture("detections.json"));
  assert.equal(detections.truncated, true);
  assert.equal(detections.total, 17764);
  assert.equal(detections.fires.length, 2);
  assert.equal(detections.fires[0].provinceCode, "hoang-sa");
  assert.ok(Date.parse(detections.fires[0].time) > Date.parse(detections.fires[1].time));
  const heat = parseHeat(fixture("heat.json"));
  assert.equal(heat.length, 2);
  assert.equal(heat[0].frpSum, 40.5);
  assert.equal(heat[0].frpMax, 13.2);
  assert.ok(HEAT_CELLS.includes(HEAT_CELL));
  const stats = parseStats(fixture("stats.json"));
  assert.equal(stats.totalCount, 4);
  assert.equal(stats.totalFrp, 16.5);
  const hoang = stats.provinces.find((row) => row.code === "hoang-sa");
  const truong = stats.provinces.find((row) => row.code === "truong-sa");
  const danang = stats.provinces.findIndex((row) => row.code === "48");
  const khanhhoa = stats.provinces.findIndex((row) => row.code === "56");
  assert.equal(hoang?.parentId, "48");
  assert.equal(hoang?.frp, 3);
  assert.equal(hoang?.frpMax, 3);
  assert.equal(truong?.parentId, "56");
  assert.equal(stats.provinces[danang + 1]?.code, "hoang-sa");
  assert.equal(stats.provinces[khanhhoa + 1]?.code, "truong-sa");
  const meta = parseMeta(fixture("meta.json"));
  assert.equal(meta.latestDetection, "2024-02-21T07:25:00Z");
  const boundaries = meta.sources.map((source) => source.attribution).join(" ");
  assert.match(boundaries, /https:\/\/chayrung\.vn\/data\/provinces\.geojson/);
  assert.match(boundaries, /https:\/\/chayrung\.vn\/data\/provinces_with_fires\.geojson/);
});

test("a fire record keeps stored fields and drops a guessed picture", () => {
  const fires = parseFires({
    cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code", "id", "label"],
    rows: [[21.5, 104.18, 12.4, "n", "N", "2023-04-12T00:00:00Z", "14", "det-muong-la", "likely_fire"]],
  });
  assert.equal(fires[0]?.id, "det-muong-la");
  assert.equal(fires[0]?.label, "likely_fire");
  const detail = parseFireDetail({
    id: "det-muong-la",
    time_utc: "2023-04-12T00:00:00Z",
    time_utc7: "2023-04-12T07:00:00+07:00",
    sensor: "VIIRS · Suomi NPP",
    confidence: "n",
    frp: 12.4,
    display_lat: 21.5,
    display_lon: 104.18,
    province_name_vi: "Sơn La",
    province_name_en: "Son La",
    district: "Huyện Mường La",
    commune_vi: "Xã Mường La",
    commune_en: "Muong La commune",
    district_vi: "Huyện Mường La",
    district_en: "Muong La district",
    forest_type_vi: "rừng cây",
    forest_type_en: "tree cover",
    label_vi: "điểm nhiệt trong vùng rừng",
    label_en: "hotspot in forest",
    weather: { temp_c: 29, rh_pct: 41, wind_ms: 6, precip_mm: 0, attribution: "NASA POWER" },
    imagery: {
      before: { source: "sentinel-2", date: "2023-04-02", url: "https://example.com/before.jpg", thumbnail_url: "https://example.com/before.jpg" },
      after: { source: "gibs", date: "2023-04-13", url: "http://insecure.example/after.jpg", thumbnail_url: "http://insecure.example/after.jpg" },
    },
    burned_area_ha: null,
    news: [{ url: "https://kiemlam.org.vn/muong-la", summary: "Báo cáo ngắn", source_name: "Kiểm lâm" }],
    attribution: { gibs: "NASA GIBS", power: "NASA POWER" },
    forest_susceptibility: {
      score: 3,
      type_vi: null,
      type_en: null,
      doi: "https://doi.org/10.25073/2588-1094/vnuees.4088",
    },
  });
  assert.equal(detail?.district, "Huyện Mường La");
  assert.equal(detail?.communeVi, "Xã Mường La");
  assert.equal(detail?.communeEn, "Muong La commune");
  assert.equal(detail?.districtEn, "Muong La district");
  assert.equal(detail?.susceptibility?.typeVi, null);
  assert.equal(Object.hasOwn(detail?.susceptibility ?? {}, "score"), false);
  assert.equal(detail?.susceptibility?.doi, "https://doi.org/10.25073/2588-1094/vnuees.4088");
  const burning = parseFireDetail({
    id: "det-swidden",
    label_vi: "điểm nhiệt trong vùng rừng",
    label_en: "hotspot in forest",
    forest_susceptibility: { score: 3, type_vi: "nương rẫy", type_en: "swidden field", doi: "http://insecure.example/doi" },
  });
  assert.equal(burning?.labelVi, "điểm nhiệt trong vùng rừng");
  assert.equal(burning?.susceptibility?.typeVi, "nương rẫy");
  assert.equal(burning?.susceptibility?.typeEn, "swidden field");
  assert.equal(Object.hasOwn(burning?.susceptibility ?? {}, "score"), false);
  assert.equal(burning?.susceptibility?.doi, null);
  assert.equal(detail?.forestVi, "rừng cây");
  assert.equal(detail?.before?.source, "sentinel-2");
  assert.equal(detail?.after, null);
  assert.equal(detail?.burnedAreaHa, null);
  assert.equal(detail?.news[0]?.url, "https://kiemlam.org.vn/muong-la");
  assert.equal(detail?.weather?.tempC, 29);
  assert.equal(parseFireDetail({ id: "" }), null);
  assert.equal(parseFireDetail({ id: "x", weather: { temp_c: null, rh_pct: null, wind_ms: null, precip_mm: null } })?.weather, null);
});

test("satellite and certainty codes become plain words", () => {
  assert.equal(plainSatellite("N"), "Suomi NPP");
  assert.equal(plainSatellite("N20"), "NOAA-20");
  assert.equal(plainSatellite("N21"), "NOAA-21");
  assert.equal(plainSatellite("Terra"), "Terra");
  assert.equal(plainSatellite("Aqua"), "Aqua");
  assert.equal(plainConfidence("n", "vi"), "bình thường");
  assert.equal(plainConfidence("l", "vi"), "thấp");
  assert.equal(plainConfidence("h", "en"), "high");
  assert.equal(plainConfidence("70", "vi"), "70%");
  assert.equal(sourceName("osm-provinces", "Vietnam provincial boundaries", "vi"), "Ranh giới tỉnh Việt Nam");
  assert.equal(sourceName("nasa-firms", "NASA FIRMS", "vi"), "NASA FIRMS");
  assert.equal(sourceName("fwi", "Canadian Fire Weather Index", "en"), "Model index");
  assert.equal(sourceName("fwi", "Canadian Fire Weather Index", "vi"), "Chỉ số mô hình");
  const firms = formatSource(
    {
      id: "nasa-firms",
      name: "NASA FIRMS",
      licence: "NASA Earthdata open data",
      attribution:
        "We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) (https://earthdata.nasa.gov/firms), part of NASA's Land, Atmosphere Near real-time Capability for Earth observations (LANCE) (https://earthdata.nasa.gov/lance) and NASA's Earth Science Data and Information System (ESDIS).",
    },
    "vi",
  );
  assert.match(firms, /^Điểm nhiệt từ NASA FIRMS\./);
  const firmsEn = formatSource(
    {
      id: "nasa-firms",
      name: "NASA FIRMS",
      licence: "NASA Earthdata open data",
      attribution: "FIRMS acknowledgement",
    },
    "en",
  );
  assert.match(firmsEn, /^Hotspots in forest from NASA FIRMS\./);
  assert.match(firms, /We acknowledge the use of data and\/or imagery from NASA's Fire Information for Resource Management System \(FIRMS\)/);
  assert.match(firms, /Dữ liệu mở của NASA Earthdata/);
  assert.equal(firms.includes("NASA Earthdata open data"), false);
  assert.equal(
    sourceLicence("Published Forestry Canada technical reports", "vi"),
    "Báo cáo kỹ thuật đã công bố của Forestry Canada",
  );
  assert.equal(sourceLicence("ODbL-1.0", "vi"), "ODbL-1.0");
  assert.equal(sourceLicence("CC BY 4.0", "vi"), "CC BY 4.0");
  const gibs = { basemap: "gibs" as const, relief: false };
  assert.equal(sourceShown({ id: "nasa-firms", name: "NASA FIRMS" }, gibs), true);
  assert.equal(sourceShown({ id: "osm-provinces", name: "Vietnam provincial boundaries" }, gibs), true);
  assert.equal(sourceShown({ id: "esa-worldcover", name: "ESA WorldCover" }, gibs), true);
  assert.equal(sourceShown({ id: "thach-2017", name: "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh 2017" }, gibs), true);
  assert.equal(sourceShown({ id: "sentinel-2", name: "Copernicus Sentinel-2" }, gibs), false);
  assert.equal(sourceShown({ id: "copernicus-dem", name: "Copernicus DEM GLO-30" }, gibs), false);
  assert.equal(sourceShown({ id: "ecmwf-ifs", name: "ECMWF IFS" }, gibs), false);
  assert.equal(sourceShown({ id: "era5", name: "ERA5" }, gibs), false);
  assert.equal(sourceShown({ id: "fwi", name: "Canadian Fire Weather Index" }, gibs), false);
  assert.equal(sourceShown({ id: "copernicus-dem", name: "Copernicus DEM GLO-30" }, { basemap: "gibs", relief: true }), true);
});

test("missing islands are not replaced with boxes", () => {
  const split = splitProvinces([
    { code: "48", nameVi: "Đà Nẵng", nameEn: "Da Nang", geometry: { type: "Point", coordinates: [108.2, 16] } },
  ]);
  assert.deepEqual(split.islands, []);
  assert.deepEqual(split.main.map((item) => item.code), ["48"]);
});

function fire(time: string): FirePoint {
  return { lat: 16, lon: 108, frp: 1, confidence: "nominal", satellite: "VIIRS", time, provinceCode: "DN" };
}

test("five-year default includes the Giang Thanh detection from 2024", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  assert.deepEqual(mapWindow("5y", 1, now), {from:"2021-12-11",to:"2026-12-11"});
  assert.deepEqual(mapWindow("1y", 1, now), {from:"2025-12-11",to:"2026-12-11"});
  const point = {lat:10.3843,lon:104.766,time:"2024-04-28T07:25:00Z"} as FirePoint;
  const range = rangeMillis("5y", now);
  assert.deepEqual(filterByCursor([point], range.fromMs, range.toMs, 1), [point]);
  assert.equal(parseFireQuery(new URLSearchParams({from:"2010-01-01",to:"2026-12-11"})).ok, false);
});
