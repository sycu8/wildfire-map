/** `GET /api/verified-fires/<id>`. Built by pipeline/src/deepdive/build.ts. */

export type FireState = "active" | "smoldering_risk" | "quiet";
export type Intensity = "low" | "medium" | "high";

export type DivePoint = { lat: number; lon: number; timeUtc: string; frp: number | null; confidence: string | null; satellite: string | null };

export type DiveWeather = {
  run: string;
  fetchedAt: string;
  cellId: string;
  cellLat: number;
  cellLon: number;
  distanceKm: number;
  tempC: number;
  rhPct: number;
  windKmh: number;
  windFromDeg: number;
  windToDeg: number;
  modelIndex: number;
  attribution: string;
};

export type DiveEcmwf = { source: string; date: string; distanceKm: number; tempC: number; rhPct: number; windKmh: number; precipMm: number; attribution: string };

export type DiveProjection = {
  hours: number;
  from: { lat: number; lon: number };
  headingDeg: number;
  headKm: number;
  backKm: number;
  flankKm: number;
  areaHa: number;
  ring: [number, number][];
};

export type DivePlace = { name: string; kind: string; distanceKm: number; bearingDeg: number; inPath: boolean; lat: number; lon: number };
export type DiveCommune = { name: string; distanceKm: number; containsOrigin: boolean; inPath: boolean };
export type DiveRoad = { ref: string; name: string; kind: string; distanceKm: number; inPath: boolean };

export type DeepDive = {
  id: string;
  demo: boolean;
  generatedAt: string;
  provinceVi: string | null;
  provinceEn: string | null;
  communeVi: string | null;
  communeEn: string | null;
  districtVi: string | null;
  districtEn: string | null;
  center: { lat: number; lon: number };
  bbox: [number, number, number, number];
  origin: DivePoint & { timeUtc7: string };
  points: DivePoint[];
  articles: { url: string; title: string; source: string | null; publishedAt: string | null }[];
  severity: { state: FireState; lastSeenUtc: string; hoursSinceLast: number; intensity: Intensity; frpMaxWindow: number | null; pointsWindow: number; pointsTotal: number };
  weather: DiveWeather | null;
  ecmwf: DiveEcmwf | null;
  projection: DiveProjection | null;
  impact: { status: "ok" | "unavailable"; radiusKm: number; originCommune: string | null; communes: DiveCommune[]; settlements: DivePlace[]; roads: DiveRoad[] };
  summaryVi: string;
  summaryEn: string;
  tech: [string, string][];
  attribution: string[];
};

type Row = Record<string, unknown>;

function obj(value: unknown): Row | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : null;
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function point(value: unknown): DivePoint | null {
  const row = obj(value);
  const lat = num(row?.lat);
  const lon = num(row?.lon);
  const timeUtc = str(row?.time_utc);
  if (!row || lat == null || lon == null || !timeUtc) return null;
  return { lat, lon, timeUtc, frp: num(row.frp), confidence: str(row.confidence), satellite: str(row.satellite) };
}

function weather(value: unknown): DiveWeather | null {
  const row = obj(value);
  if (!row || row.source !== "noaa_gfs") return null;
  const fields = [row.temp_c, row.rh_pct, row.wind_kmh, row.wind_from_deg].map(num);
  if (fields.some((field) => field == null)) return null;
  const [tempC, rhPct, windKmh, windFromDeg] = fields as number[];
  return {
    run: str(row.run) ?? "",
    fetchedAt: str(row.fetched_at) ?? "",
    cellId: str(row.cell_id) ?? "",
    cellLat: num(row.cell_lat) ?? 0,
    cellLon: num(row.cell_lon) ?? 0,
    distanceKm: num(row.distance_km) ?? 0,
    tempC,
    rhPct,
    windKmh,
    windFromDeg,
    windToDeg: num(row.wind_to_deg) ?? (windFromDeg + 180) % 360,
    modelIndex: num(row.model_index) ?? 0,
    attribution: str(row.attribution) ?? "",
  };
}

function ecmwf(value: unknown): DiveEcmwf | null {
  const row = obj(value);
  const source = str(row?.source);
  if (!row || !source || /open.?meteo/i.test(source)) return null;
  const tempC = num(row.temp_c);
  const rhPct = num(row.rh_pct);
  if (tempC == null || rhPct == null) return null;
  return {
    source,
    date: str(row.date) ?? "",
    distanceKm: num(row.distance_km) ?? 0,
    tempC,
    rhPct,
    windKmh: num(row.wind_kmh) ?? 0,
    precipMm: num(row.precip_mm) ?? 0,
    attribution: str(row.attribution) ?? "",
  };
}

function projection(value: unknown): DiveProjection | null {
  const row = obj(value);
  if (!row) return null;
  const from = obj(row.from);
  const ring = arr(row.ring)
    .map((pair) => (Array.isArray(pair) && pair.length >= 2 ? [num(pair[0]), num(pair[1])] : [null, null]))
    .filter((pair): pair is [number, number] => pair[0] != null && pair[1] != null);
  const headKm = num(row.head_km);
  const headingDeg = num(row.heading_deg);
  if (!from || ring.length < 4 || headKm == null || headingDeg == null) return null;
  return {
    hours: num(row.hours) ?? 24,
    from: { lat: num(from.lat) ?? 0, lon: num(from.lon) ?? 0 },
    headingDeg,
    headKm,
    backKm: num(row.back_km) ?? 0,
    flankKm: num(row.flank_km) ?? 0,
    areaHa: num(row.area_ha) ?? 0,
    ring,
  };
}

const STATES: FireState[] = ["active", "smoldering_risk", "quiet"];
const LEVELS: Intensity[] = ["low", "medium", "high"];

export function parseDeepDive(body: unknown): DeepDive | null {
  const row = obj(body);
  if (!row) return null;
  const id = str(row.id);
  const origin = point(row.origin);
  const severity = obj(row.severity);
  const center = obj(row.center);
  const bbox = arr(row.bbox).map(num);
  if (!id || !origin || !severity || !center || bbox.length !== 4 || bbox.some((value) => value == null)) return null;
  const state = STATES.find((value) => value === severity.state);
  const intensity = LEVELS.find((value) => value === severity.intensity);
  const summaryVi = str(row.summary_vi);
  const summaryEn = str(row.summary_en);
  if (!state || !intensity || !summaryVi || !summaryEn) return null;
  const impact = obj(row.impact);
  const originRow = obj(row.origin);
  return {
    id,
    demo: row.demo === true,
    generatedAt: str(row.generated_at) ?? "",
    provinceVi: str(row.province_name_vi),
    provinceEn: str(row.province_name_en),
    communeVi: str(row.commune_vi),
    communeEn: str(row.commune_en),
    districtVi: str(row.district_vi),
    districtEn: str(row.district_en),
    center: { lat: num(center.lat) ?? origin.lat, lon: num(center.lon) ?? origin.lon },
    bbox: bbox as [number, number, number, number],
    origin: { ...origin, timeUtc7: str(originRow?.time_utc7) ?? "" },
    points: arr(row.points)
      .map(point)
      .filter((item): item is DivePoint => item != null),
    articles: arr(row.articles).flatMap((item) => {
      const article = obj(item);
      const url = str(article?.url);
      const title = str(article?.title);
      if (!article || !url || !title || !/^https?:\/\//.test(url)) return [];
      return [{ url, title, source: str(article.source), publishedAt: str(article.published_at) }];
    }),
    severity: {
      state,
      lastSeenUtc: str(severity.last_seen_utc) ?? origin.timeUtc,
      hoursSinceLast: num(severity.hours_since_last) ?? 0,
      intensity,
      frpMaxWindow: num(severity.frp_max_window),
      pointsWindow: num(severity.points_window) ?? 0,
      pointsTotal: num(severity.points_total) ?? 0,
    },
    weather: weather(row.weather),
    ecmwf: ecmwf(row.ecmwf),
    projection: projection(row.projection),
    impact: {
      status: impact?.status === "ok" ? "ok" : "unavailable",
      radiusKm: num(impact?.radius_km) ?? 0,
      originCommune: str(impact?.origin_commune),
      communes: arr(impact?.communes).flatMap((item) => {
        const commune = obj(item);
        const name = str(commune?.name);
        return commune && name
          ? [{ name, distanceKm: num(commune.distance_km) ?? 0, containsOrigin: commune.contains_origin === true, inPath: commune.in_path === true }]
          : [];
      }),
      settlements: arr(impact?.settlements).flatMap((item) => {
        const place = obj(item);
        const name = str(place?.name);
        const lat = num(place?.lat);
        const lon = num(place?.lon);
        return place && name && lat != null && lon != null
          ? [{ name, kind: str(place.kind) ?? "", distanceKm: num(place.distance_km) ?? 0, bearingDeg: num(place.bearing_deg) ?? 0, inPath: place.in_path === true, lat, lon }]
          : [];
      }),
      roads: arr(impact?.roads).flatMap((item) => {
        const road = obj(item);
        if (!road) return [];
        const ref = str(road.ref) ?? "";
        const name = str(road.name) ?? "";
        return ref || name ? [{ ref, name, kind: str(road.kind) ?? "", distanceKm: num(road.distance_km) ?? 0, inPath: road.in_path === true }] : [];
      }),
    },
    summaryVi,
    summaryEn,
    tech: Object.entries(obj(row.tech) ?? {})
      .filter(([, value]) => value != null && value !== "")
      .map(([key, value]) => [key, String(value)]),
    attribution: arr(row.attribution).filter((line): line is string => typeof line === "string"),
  };
}

/** `GET /api/verified-fires/<id>/scene`. */
export type SceneGrids = {
  bbox: [number, number, number, number];
  dem: { cols: number; rows: number; min: number; max: number; heights: Int16Array } | null;
  cover: { cols: number; rows: number; classes: Uint8Array } | null;
  attribution: string[];
};

function bytes(base64: string): Uint8Array {
  const text = atob(base64);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
  return out;
}

export function parseSceneGrids(body: unknown): SceneGrids | null {
  const row = obj(body);
  const bbox = arr(row?.bbox).map(num);
  if (!row || bbox.length !== 4 || bbox.some((value) => value == null)) return null;
  let dem: SceneGrids["dem"] = null;
  const demRow = obj(row.dem);
  if (demRow && demRow.encoding === "int16le-base64" && typeof demRow.data === "string") {
    const cols = num(demRow.cols) ?? 0;
    const rows = num(demRow.rows) ?? 0;
    const raw = bytes(demRow.data);
    if (cols > 1 && rows > 1 && raw.length === cols * rows * 2) {
      const view = new DataView(raw.buffer);
      const heights = new Int16Array(cols * rows);
      for (let i = 0; i < heights.length; i += 1) heights[i] = view.getInt16(i * 2, true);
      dem = { cols, rows, min: num(demRow.min) ?? 0, max: num(demRow.max) ?? 0, heights };
    }
  }
  let cover: SceneGrids["cover"] = null;
  const coverRow = obj(row.landcover);
  if (coverRow && coverRow.encoding === "uint8-base64" && typeof coverRow.data === "string") {
    const cols = num(coverRow.cols) ?? 0;
    const rows = num(coverRow.rows) ?? 0;
    const classes = bytes(coverRow.data);
    if (cols > 0 && rows > 0 && classes.length === cols * rows) cover = { cols, rows, classes };
  }
  return {
    bbox: bbox as [number, number, number, number],
    dem,
    cover,
    attribution: arr(row.attribution).filter((line): line is string => typeof line === "string"),
  };
}
