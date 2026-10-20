import { FIRMS_ATTRIBUTION } from "../config.ts";
import { provinceNames, formatUtcPlus7 } from "../filter/public.ts";
import { lengthToBreadth, headRateKmh, modelIndex, spreadShape, windToDeg, type WeatherSample } from "../weather/spread.ts";
import type { SpreadCacheFile } from "../weather/spread-cache.ts";
import type { NoonGridFile } from "../weather/opendata.ts";
import { localFrame, osmImpact, type Impact, type OsmTiles } from "./osm.ts";
import type { VerifiedFire, VerifiedFirePoint } from "./types.ts";

/** Hours since the last detection. Up to 24 is active, 24–48 may still smoulder. */
export const ACTIVE_HOURS = 24;
export const SMOLDER_HOURS = 48;
export const PROJECTION_HOURS = 24;
/** A GFS cell further than this from the fire is not used for it. */
export const WEATHER_MAX_KM = 60;
const POINT_LIMIT = 400;

export type FireState = "active" | "smoldering_risk" | "quiet";
export type Intensity = "low" | "medium" | "high";

export type Severity = {
  estimate: true;
  state: FireState;
  active: boolean;
  last_seen_utc: string;
  hours_since_last: number;
  intensity: Intensity;
  /** Window the intensity is read from: the last 24 hours of detections. */
  frp_max_window: number | null;
  points_window: number;
  points_total: number;
};

export type DeepDiveWeather = {
  estimate: true;
  source: "noaa_gfs";
  model: string;
  run: string;
  fetched_at: string;
  expires_at: string;
  cell_id: string;
  cell_lat: number;
  cell_lon: number;
  distance_km: number;
  temp_c: number;
  rh_pct: number;
  wind_kmh: number;
  wind_from_deg: number;
  wind_to_deg: number;
  model_index: number;
  attribution: string;
};

export type DeepDiveEcmwf = {
  source: "ecmwf_ifs" | "ecmwf_aifs" | "era5";
  date: string;
  cell_id: string;
  distance_km: number;
  temp_c: number;
  rh_pct: number;
  wind_kmh: number;
  precip_mm: number;
  attribution: string;
};

export type Projection = {
  estimate: true;
  hours: number;
  from: { lat: number; lon: number };
  heading_deg: number;
  head_km: number;
  back_km: number;
  flank_km: number;
  area_ha: number;
  head_rate_kmh: number;
  length_to_breadth: number;
  ring: [number, number][];
};

export type DeepDivePoint = { lat: number; lon: number; time_utc: string; frp: number | null; confidence: string | null; satellite: string | null };

export type DeepDive = {
  id: string;
  demo: boolean;
  generated_at: string;
  province_code: string | null;
  province_name_vi: string | null;
  province_name_en: string | null;
  commune_vi: string | null;
  commune_en: string | null;
  district_vi: string | null;
  district_en: string | null;
  center: { lat: number; lon: number };
  /** Scene box, [west, south, east, north]. */
  bbox: [number, number, number, number];
  origin: DeepDivePoint & { time_utc7: string };
  points: DeepDivePoint[];
  articles: VerifiedFire["articles"];
  severity: Severity;
  weather: DeepDiveWeather | null;
  ecmwf: DeepDiveEcmwf | null;
  projection: Projection | null;
  impact: Impact;
  summary_vi: string;
  summary_en: string;
  tech: Record<string, string | number | boolean | null>;
  attribution: string[];
};

export type BuildDeps = {
  now: Date;
  spread: SpreadCacheFile | null;
  noon?: NoonGridFile | null;
  osm: OsmTiles | null;
};

const KM_PER_DEG_LAT = 110.574;

function kmPerDegLon(lat: number): number {
  return Math.max(1, 111.32 * Math.cos((lat * Math.PI) / 180));
}

function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dx = (a.lon - b.lon) * kmPerDegLon((a.lat + b.lat) / 2);
  const dy = (a.lat - b.lat) * KM_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function timeOf(point: VerifiedFirePoint): number {
  const ms = Date.parse(point.time_utc);
  return Number.isFinite(ms) ? ms : NaN;
}

export function usablePoints(points: readonly VerifiedFirePoint[]): VerifiedFirePoint[] {
  return points
    .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon) && Number.isFinite(timeOf(point)))
    .sort((a, b) => timeOf(a) - timeOf(b));
}

/** Same thresholds as the map legend (web/src/plain.ts heatLevel). */
export function intensityOf(frpMax: number | null, count: number): Intensity {
  let level: Intensity = frpMax != null && frpMax >= 20 ? "high" : frpMax != null && frpMax >= 8 ? "medium" : "low";
  if (count >= 30) level = "high";
  else if (count >= 12 && level === "low") level = "medium";
  return level;
}

export function severityOf(sorted: readonly VerifiedFirePoint[], now: Date): Severity {
  const last = sorted[sorted.length - 1];
  const lastMs = timeOf(last);
  const hours = Math.max(0, (now.getTime() - lastMs) / 3_600_000);
  const state: FireState = hours <= ACTIVE_HOURS ? "active" : hours <= SMOLDER_HOURS ? "smoldering_risk" : "quiet";
  const windowStart = lastMs - ACTIVE_HOURS * 3_600_000;
  const recent = sorted.filter((point) => timeOf(point) >= windowStart);
  const frps = recent.map((point) => point.frp).filter((frp): frp is number => frp != null && Number.isFinite(frp));
  const frpMax = frps.length ? Math.max(...frps) : null;
  return {
    estimate: true,
    state,
    active: state === "active",
    last_seen_utc: last.time_utc,
    hours_since_last: round(hours, 1),
    intensity: intensityOf(frpMax, recent.length),
    frp_max_window: frpMax,
    points_window: recent.length,
    points_total: sorted.length,
  };
}

export function nearestGfs(spread: SpreadCacheFile | null, at: { lat: number; lon: number }): DeepDiveWeather | null {
  if (!spread || spread.cells.length === 0) return null;
  let best: { cell: SpreadCacheFile["cells"][number]; km: number } | null = null;
  for (const cell of spread.cells) {
    const km = distanceKm(cell, at);
    if (!best || km < best.km) best = { cell, km };
  }
  if (!best || best.km > WEATHER_MAX_KM) return null;
  const { cell } = best;
  return {
    estimate: true,
    source: "noaa_gfs",
    model: "NOAA GFS 0.25°",
    run: spread.run,
    fetched_at: spread.fetched_at,
    expires_at: spread.expires_at,
    cell_id: cell.id,
    cell_lat: cell.lat,
    cell_lon: cell.lon,
    distance_km: round(best.km, 1),
    temp_c: round(cell.temp_c, 1),
    rh_pct: Math.round(cell.rh_pct),
    wind_kmh: round(cell.wind_kmh, 1),
    wind_from_deg: Math.round(cell.wind_from_deg),
    wind_to_deg: Math.round(windToDeg(cell.wind_from_deg)),
    model_index: cell.model_index,
    attribution: spread.attribution,
  };
}

/** ECMWF or ERA5 noon values already stored for FWI. Any other source is ignored. */
export function nearestEcmwf(
  noon: (Omit<NoonGridFile, "source"> & { source: string }) | null | undefined,
  at: { lat: number; lon: number },
): DeepDiveEcmwf | null {
  if (!noon || (noon.source !== "ecmwf_ifs" && noon.source !== "ecmwf_aifs" && noon.source !== "era5")) return null;
  let best: { cell: NoonGridFile["cells"][number]; km: number } | null = null;
  for (const cell of noon.cells) {
    if (!Number.isFinite(cell.lat) || !Number.isFinite(cell.lon)) continue;
    const km = distanceKm(cell, at);
    if (!best || km < best.km) best = { cell, km };
  }
  if (!best || best.km > WEATHER_MAX_KM) return null;
  const { cell } = best;
  return {
    source: noon.source,
    date: noon.date,
    cell_id: cell.cell_id,
    distance_km: round(best.km, 1),
    temp_c: round(cell.temp_c, 1),
    rh_pct: Math.round(cell.rh_pct),
    wind_kmh: round(cell.wind_kmh, 1),
    precip_mm: round(cell.precip_mm, 1),
    attribution: noon.attribution,
  };
}

function sampleOf(weather: DeepDiveWeather): WeatherSample {
  return { tempC: weather.temp_c, rhPct: weather.rh_pct, windKmh: weather.wind_kmh, windFromDeg: weather.wind_from_deg };
}

/** The ellipse from the shared spread sketch, started at the newest detections. */
export function projectSpread(sorted: readonly VerifiedFirePoint[], weather: DeepDiveWeather | null, state: FireState): Projection | null {
  if (!weather || state === "quiet") return null;
  const last = timeOf(sorted[sorted.length - 1]);
  const front = sorted.filter((point) => timeOf(point) >= last - 6 * 3_600_000);
  const from = {
    lat: front.reduce((sum, point) => sum + point.lat, 0) / front.length,
    lon: front.reduce((sum, point) => sum + point.lon, 0) / front.length,
  };
  const sample = sampleOf(weather);
  const shape = spreadShape(from, sample, PROJECTION_HOURS, 36);
  const semiMajor = (shape.headKm + shape.backKm) / 2;
  const areaHa = Math.PI * semiMajor * shape.flankKm * 100;
  return {
    estimate: true,
    hours: PROJECTION_HOURS,
    from: { lat: round(from.lat, 4), lon: round(from.lon, 4) },
    heading_deg: Math.round(shape.headingDeg),
    head_km: round(shape.headKm, 2),
    back_km: round(shape.backKm, 2),
    flank_km: round(shape.flankKm, 2),
    area_ha: areaHa >= 100 ? Math.round(areaHa) : round(areaHa, 1),
    head_rate_kmh: round(headRateKmh(sample), 3),
    length_to_breadth: round(lengthToBreadth(sample.windKmh), 2),
    ring: shape.ring.map(([lon, lat]) => [round(lon, 5), round(lat, 5)] as [number, number]),
  };
}

/** About 16 km across; wider when the cluster itself is wide. Capped at 20 km. */
export function sceneBox(sorted: readonly VerifiedFirePoint[]): { center: { lat: number; lon: number }; bbox: [number, number, number, number] } {
  const lats = sorted.map((point) => point.lat);
  const lons = sorted.map((point) => point.lon);
  const center = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lon: (Math.min(...lons) + Math.max(...lons)) / 2 };
  const frame = localFrame(center);
  let extent = 0;
  for (const point of sorted) {
    const [x, y] = frame.toKm(point.lon, point.lat);
    extent = Math.max(extent, Math.abs(x), Math.abs(y));
  }
  const half = Math.min(10, Math.max(8, extent + 3));
  const dLat = half / KM_PER_DEG_LAT;
  const dLon = half / kmPerDegLon(center.lat);
  return {
    center: { lat: round(center.lat, 5), lon: round(center.lon, 5) },
    bbox: [round(center.lon - dLon, 5), round(center.lat - dLat, 5), round(center.lon + dLon, 5), round(center.lat + dLat, 5)],
  };
}

const COMPASS_VI = ["bắc", "đông bắc", "đông", "đông nam", "nam", "tây nam", "tây", "tây bắc"];
const COMPASS_EN = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

export function compass(deg: number, lang: "vi" | "en"): string {
  const index = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return (lang === "vi" ? COMPASS_VI : COMPASS_EN)[index];
}

function number(value: number, lang: "vi" | "en", digits = 1): string {
  return new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-GB", { maximumFractionDigits: digits }).format(value);
}

function hectares(value: number, lang: "vi" | "en"): string {
  return number(value >= 100 ? Math.round(value / 10) * 10 : value >= 10 ? Math.round(value) : value, lang, 1);
}

function communeEn(name: string): string {
  const match = /^(Xã|Phường|Thị trấn|Đặc khu)\s+(.+)$/i.exec(name);
  if (!match) return name;
  const kind = match[1].toLowerCase();
  return `${match[2]} ${kind === "phường" ? "ward" : kind === "đặc khu" ? "special zone" : "commune"}`;
}

function communeVi(name: string): string {
  return name.replace(/^(Xã|Phường|Thị trấn)\s/, (word) => word.toLowerCase());
}

function roadLabel(road: Impact["roads"][number], lang: "vi" | "en"): string {
  if (lang === "vi") return road.name || road.ref;
  return road.ref || road.name;
}

function list(items: string[], lang: "vi" | "en"): string {
  if (items.length <= 1) return items.join("");
  const last = items[items.length - 1];
  return `${items.slice(0, -1).join(", ")} ${lang === "vi" ? "và" : "and"} ${last}`;
}

/** The closest named things, people first: settlements, then the commune, then a road. */
function nearbyPhrase(impact: Impact, lang: "vi" | "en", pathOnly: boolean): string | null {
  const settlements = impact.settlements.filter((place) => !pathOnly || place.in_path).slice(0, 2);
  const parts = settlements.map((place) => `${place.name} (${number(place.distance_km, lang)} km)`);
  const commune = impact.communes.find((item) => item.contains_origin) ?? impact.communes[0];
  if (commune) parts.push(lang === "vi" ? communeVi(commune.name) : communeEn(commune.name));
  const road = impact.roads.find((item) => !pathOnly || item.in_path) ?? (pathOnly ? null : impact.roads[0]);
  if (road) parts.push(lang === "vi" ? roadLabel(road, lang) : `road ${roadLabel(road, lang)}`);
  return parts.length ? list(parts, lang) : null;
}

/** One plain sentence. Every number in it is labelled as an estimate. */
export function summarySentence(severity: Severity, weather: DeepDiveWeather | null, projection: Projection | null, impact: Impact, lang: "vi" | "en"): string {
  const vi = lang === "vi";
  const near = nearbyPhrase(impact, lang, false);
  const radius = number(impact.radius_km, lang, 0);
  const nearText = near
    ? vi
      ? `gần ${near}`
      : `near ${near}`
    : impact.status === "ok"
      ? vi
        ? `trong ${radius} km quanh đó OSM không ghi khu dân cư nào`
        : `OSM shows no settlement within ${radius} km`
      : vi
        ? "chưa đọc được dữ liệu OSM quanh đó"
        : "OSM data for the area could not be read";
  if (severity.state === "quiet") {
    return vi
      ? `Ước tính: hơn 48 giờ không có điểm nhiệt mới nên không dự đoán lan; vùng này ${nearText}.`
      : `Estimate: no new hotspot for over 48 hours, so no spread is projected; the area is ${nearText}.`;
  }
  if (!projection || !weather) {
    return vi
      ? `Ước tính: chưa có số liệu gió NOAA GFS cho vùng này nên chưa dự đoán hướng lan; đám cháy ${nearText}.`
      : `Estimate: there is no NOAA GFS wind for this area yet, so no spread direction is projected; the fire is ${nearText}.`;
  }
  const lead =
    severity.state === "smoldering_risk"
      ? vi
        ? "Ước tính: 24–48 giờ qua không có điểm nhiệt mới nhưng lửa có thể còn âm ỉ; nếu bùng lại"
        : "Estimate: no new hotspot in the last 24–48 hours, but it may still smoulder; if it flares up"
      : vi
        ? "Ước tính 24 giờ tới: nếu gió giữ như hiện nay"
        : "Estimate for the next 24 hours: if the wind holds";
  const dir = compass(projection.heading_deg, lang);
  const km = number(projection.head_km, lang);
  const ha = hectares(projection.area_ha, lang);
  const inPath = nearbyPhrase(impact, lang, true);
  const threat =
    inPath && impact.settlements.some((place) => place.in_path)
      ? vi
        ? `, có thể chạm tới ${inPath}`
        : `, possibly reaching ${inPath}`
      : vi
        ? `, ${nearText}`
        : `, ${nearText}`;
  return vi
    ? `${lead}, lửa có thể lan khoảng ${km} km về phía ${dir}; vùng có nguy cơ khoảng ${ha} ha${threat}.`
    : `${lead}, the fire could spread about ${km} km to the ${dir}, putting about ${ha} ha at risk${threat}.`;
}

function point(pointRow: VerifiedFirePoint): DeepDivePoint {
  return {
    lat: pointRow.lat,
    lon: pointRow.lon,
    time_utc: pointRow.time_utc,
    frp: pointRow.frp,
    confidence: pointRow.confidence,
    satellite: pointRow.satellite,
  };
}

/** The deep-dive body for one verified fire, or null when it has no usable point. */
export async function buildDeepDive(fire: VerifiedFire, deps: BuildDeps): Promise<DeepDive | null> {
  const sorted = usablePoints(fire.points);
  if (sorted.length === 0) return null;
  const origin = sorted[0];
  const severity = severityOf(sorted, deps.now);
  const { center, bbox } = sceneBox(sorted);
  const latest = sorted[sorted.length - 1];
  const weather = nearestGfs(deps.spread, latest);
  const ecmwf = nearestEcmwf(deps.noon, latest);
  const projection = projectSpread(sorted, weather, severity.state);
  const radius = Math.min(12, Math.max(5, Math.ceil((projection?.head_km ?? 0) + 4)));
  const impact = await osmImpact(deps.osm, origin, projection?.ring ?? null, radius);
  const names = provinceNames(fire.province_code);
  const frps = sorted.map((p) => p.frp).filter((frp): frp is number => frp != null && Number.isFinite(frp));
  const satellites = [...new Set(sorted.map((p) => p.satellite).filter((s): s is string => Boolean(s)))];
  const attribution = [
    FIRMS_ATTRIBUTION,
    weather?.attribution,
    ecmwf?.attribution,
    impact.attribution,
  ].filter((line): line is string => Boolean(line));
  const tech: DeepDive["tech"] = {
    points_total: sorted.length,
    first_detection_utc: origin.time_utc,
    last_detection_utc: latest.time_utc,
    hours_since_last: severity.hours_since_last,
    frp_max_mw: frps.length ? Math.max(...frps) : null,
    frp_sum_mw: frps.length ? round(frps.reduce((a, b) => a + b, 0), 1) : null,
    frp_max_last_24h_mw: severity.frp_max_window,
    points_last_24h: severity.points_window,
    satellites: satellites.join(", ") || null,
    origin_lat: origin.lat,
    origin_lon: origin.lon,
    gfs_run: weather?.run ?? null,
    gfs_cell: weather ? `${weather.cell_id} (${weather.cell_lat}, ${weather.cell_lon})` : null,
    gfs_cell_distance_km: weather?.distance_km ?? null,
    gfs_wind_from_deg: weather?.wind_from_deg ?? null,
    model_index: weather ? modelIndex(sampleOf(weather)) : null,
    ecmwf_noon: ecmwf ? `${ecmwf.source} ${ecmwf.date}` : null,
    spread_model: "elliptical sketch, pipeline/src/weather/spread.ts (not a fire behaviour model)",
    spread_head_rate_kmh: projection?.head_rate_kmh ?? null,
    spread_length_to_breadth: projection?.length_to_breadth ?? null,
    spread_head_km: projection?.head_km ?? null,
    spread_area_ha: projection?.area_ha ?? null,
    osm_radius_km: impact.radius_km,
    osm_tiles: impact.tiles.join(", ") || null,
    verified_at: fire.verified_at,
  };
  return {
    id: fire.id,
    demo: Boolean(fire.demo),
    generated_at: deps.now.toISOString(),
    province_code: fire.province_code,
    province_name_vi: names.vi,
    province_name_en: names.en,
    commune_vi: fire.commune_vi || null,
    commune_en: fire.commune_en || null,
    district_vi: fire.district_vi || null,
    district_en: fire.district_en || null,
    center,
    bbox,
    origin: { ...point(origin), time_utc7: formatUtcPlus7(origin.time_utc) },
    points: sorted.slice(-POINT_LIMIT).map(point),
    articles: fire.articles,
    severity,
    weather,
    ecmwf,
    projection,
    impact,
    summary_vi: summarySentence(severity, weather, projection, impact, "vi"),
    summary_en: summarySentence(severity, weather, projection, impact, "en"),
    tech,
    attribution,
  };
}
