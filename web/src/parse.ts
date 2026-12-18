
export type FirePoint = {
  pc?: import("../../shared/pcccr.ts").CrossPoint;
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  time: string;
  provinceCode: string;
  id?: string;
  label?: string;
  /** Related news only; never human verification. */
  verified?: boolean;
};

export type FirePhoto = {
  source: string;
  date: string;
  url: string;
  thumbnailUrl: string;
};

export type FireWeather = {
  tempC: number | null;
  rhPct: number | null;
  windMs: number | null;
  precipMm: number | null;
  attribution: string;
};

export type FireNews = {
  url: string;
  summary: string;
  sourceName: string | null;
  publishedAt: string | null;
};

export type ForestSusceptibility = {
  typeVi: string | null;
  typeEn: string | null;
  doi: string | null;
};

export type FireDetail = {
  id: string;
  timeUtc: string;
  timeUtc7: string;
  sensor: string;
  confidence: string;
  frp: number | null;
  displayLat: number;
  displayLon: number;
  provinceNameVi: string | null;
  provinceNameEn: string | null;
  district: string | null;
  communeVi: string | null;
  communeEn: string | null;
  districtVi: string | null;
  districtEn: string | null;
  forestVi: string | null;
  forestEn: string | null;
  labelVi: string;
  labelEn: string;
  susceptibility: ForestSusceptibility | null;
  weather: FireWeather | null;
  before: FirePhoto | null;
  after: FirePhoto | null;
  burnedAreaHa: number | null;
  news: FireNews[];
  gibsAttribution: string | null;
  powerAttribution: string | null;
  /** Set when the detection belongs to a news-verified fire with a deep-dive page. */
  verifiedFireId: string | null;
};

export type Geometry = {
  type: string;
  coordinates: unknown;
};

export type ProvinceFeature = {
  code: string;
  nameVi: string;
  nameEn: string;
  slug?: string;
  geometry: Geometry;
};

export type ProvinceStat = {
  code: string;
  count: number;
  frp: number | null;
  frpMax: number | null;
  parentId: string | null;
};

export type Stats = {
  lastUpdated: string | null;
  totalCount: number;
  totalFrp: number | null;
  /** `detections` means the five-year rollup was not complete. */
  totalsFrom: "daily" | "detections" | null;
  provinces: ProvinceStat[];
  landcoverPending: boolean;
};

export type SourceLine = {
  id: string;
  name: string;
  licence: string;
  attribution: string;
};

export type Meta = {
  sources: SourceLine[];
  latestDetection: string | null;
  lastFirmsSuccess?: string | null;
  /** Kilometres from built-up land. `/api/meta` `builtup_min_distance_km`, or 5. */
  builtUpKm: number;
};

export type DetectionPage = {
  publication?:string;
  passes?:import("../../shared/pcccr.ts").CrossPoint[];
  combinedTotal?:number;
  fires: FirePoint[];
  total: number;
  truncated: boolean;
  landcoverPending: boolean;
  /** News-confirmed points in a history window. Empty on the current map. */
  verified: FirePoint[];
};

export type HeatBin = {
  lon: number;
  lat: number;
  count: number;
  frpSum: number | null;
  frpMax: number | null;
};

const historyYears = { "1y": 1, "3y": 3, "5y": 5 } as const;
type HistoryPreset = keyof typeof historyYears;
export type Preset = "24h" | "7d" | "30d" | HistoryPreset;

export function isHistory(preset?: Preset): preset is HistoryPreset {
  return preset !== undefined && Object.hasOwn(historyYears, preset);
}

/** `/api/heat` cell sizes, in degrees. `0.25` is the API default. */
export const HEAT_CELLS = ["0.1", "0.25", "0.5"] as const;
export const HEAT_CELL = "0.25";

type Ring = number[][];
type Part = Ring[];

function optionalNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function knownSum(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value != null);
  if (!known.length) return null;
  return known.reduce((sum, value) => sum + value, 0);
}

function fireFrom(row: Record<string, unknown>): FirePoint | null {
  const lat = Number(row.lat);
  const lon = Number(row.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return {
    lat,
    lon,
    frp: optionalNumber(row.frp),
    confidence: String(row.confidence ?? ""),
    satellite: String(row.satellite ?? ""),
    time: String(row.acq_datetime_utc ?? row.time ?? ""),
    provinceCode: String(row.province_code ?? row.provinceCode ?? ""),
    id: textOrEmpty(row.id),
    label: textOrEmpty(row.label),
    verified: row.verified === 1 || row.verified === true || row.verified === "1",
  };
}

function textOrEmpty(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

export function parseFires(body: unknown): FirePoint[] {
  if (!body || typeof body !== "object") return [];
  const record = body as { cols?: unknown; rows?: unknown; detections?: unknown };
  if (Array.isArray(record.detections)) {
    return record.detections.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const fire = fireFrom(item as Record<string, unknown>);
      return fire ? [fire] : [];
    });
  }
  if (!Array.isArray(record.cols) || !Array.isArray(record.rows)) return [];
  const index = new Map(record.cols.map((col, i) => [String(col), i]));
  const need = ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"];
  if (need.some((key) => !index.has(key))) return [];
  const at = (row: unknown[], key: string) => row[index.get(key) as number];
  const fires: FirePoint[] = [];
  for (const row of record.rows) {
    if (!Array.isArray(row)) continue;
    const fire = fireFrom({
      lat: at(row, "lat"),
      lon: at(row, "lon"),
      frp: at(row, "frp"),
      confidence: at(row, "confidence"),
      satellite: at(row, "satellite"),
      acq_datetime_utc: at(row, "acq_datetime_utc"),
      province_code: at(row, "province_code"),
      id: index.has("id") ? at(row, "id") : "",
      label: index.has("label") ? at(row, "label") : "",
      verified: index.has("verified") ? at(row, "verified") : 0,
    });
    if (fire) fires.push(fire);
  }
  return fires;
}

function httpsUrl(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("https://") ? value : null;
}

function susceptibilityFrom(value: unknown): ForestSusceptibility | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  return {
    typeVi: typeof row.type_vi === "string" && row.type_vi ? row.type_vi : null,
    typeEn: typeof row.type_en === "string" && row.type_en ? row.type_en : null,
    doi: httpsUrl(row.doi),
  };
}

function weatherFrom(raw: Record<string, unknown> | null): FireWeather | null {
  if (!raw) return null;
  const weather: FireWeather = {
    tempC: optionalNumber(raw.temp_c),
    rhPct: optionalNumber(raw.rh_pct),
    windMs: optionalNumber(raw.wind_ms),
    precipMm: optionalNumber(raw.precip_mm),
    attribution: typeof raw.attribution === "string" ? raw.attribution : "",
  };
  if (weather.tempC == null && weather.rhPct == null && weather.windMs == null && weather.precipMm == null) return null;
  return weather;
}

function photoFrom(value: unknown): FirePhoto | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const url = httpsUrl(row.url);
  const thumbnail = httpsUrl(row.thumbnail_url) ?? url;
  if (!url || !thumbnail || typeof row.date !== "string" || !row.date) return null;
  return { source: String(row.source ?? ""), date: row.date, url, thumbnailUrl: thumbnail };
}

/** One public fire from `GET /api/fire/:id`. Missing pieces stay null. */
export function parseFireDetail(body: unknown): FireDetail | null {
  if (!body || typeof body !== "object") return null;
  const row = body as Record<string, unknown>;
  if (typeof row.id !== "string" || !row.id) return null;
  const imagery = row.imagery && typeof row.imagery === "object" ? (row.imagery as Record<string, unknown>) : {};
  const weatherRaw = row.weather && typeof row.weather === "object" ? (row.weather as Record<string, unknown>) : null;
  const news = Array.isArray(row.news)
    ? row.news.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const link = item as Record<string, unknown>;
        const url = httpsUrl(link.url);
        if (!url || typeof link.summary !== "string" || !link.summary) return [];
        return [
          {
            url,
            summary: link.summary,
            sourceName: typeof link.source_name === "string" ? link.source_name : null,
            publishedAt: typeof link.published_at === "string" ? link.published_at : null,
          },
        ];
      })
    : [];
  const attribution = row.attribution && typeof row.attribution === "object" ? (row.attribution as Record<string, unknown>) : {};
  return {
    id: row.id,
    timeUtc: typeof row.time_utc === "string" ? row.time_utc : "",
    timeUtc7: typeof row.time_utc7 === "string" ? row.time_utc7 : "",
    sensor: typeof row.sensor === "string" ? row.sensor : "",
    confidence: typeof row.confidence === "string" ? row.confidence : "",
    frp: optionalNumber(row.frp),
    displayLat: optionalNumber(row.display_lat) ?? Number(row.lat),
    displayLon: optionalNumber(row.display_lon) ?? Number(row.lon),
    provinceNameVi: typeof row.province_name_vi === "string" ? row.province_name_vi : null,
    provinceNameEn: typeof row.province_name_en === "string" ? row.province_name_en : null,
    district: typeof row.district === "string" && row.district ? row.district : null,
    communeVi: typeof row.commune_vi === "string" && row.commune_vi ? row.commune_vi : null,
    communeEn: typeof row.commune_en === "string" && row.commune_en ? row.commune_en : null,
    districtVi: typeof row.district_vi === "string" && row.district_vi ? row.district_vi : null,
    districtEn: typeof row.district_en === "string" && row.district_en ? row.district_en : null,
    forestVi: typeof row.forest_type_vi === "string" ? row.forest_type_vi : null,
    forestEn: typeof row.forest_type_en === "string" ? row.forest_type_en : null,
    labelVi: typeof row.label_vi === "string" ? row.label_vi : "",
    labelEn: typeof row.label_en === "string" ? row.label_en : "",
    susceptibility: susceptibilityFrom(row.forest_susceptibility),
    weather: weatherFrom(weatherRaw),
    before: photoFrom(imagery.before),
    after: photoFrom(imagery.after),
    burnedAreaHa: optionalNumber(row.burned_area_ha),
    news,
    gibsAttribution: typeof attribution.gibs === "string" ? attribution.gibs : null,
    powerAttribution: typeof attribution.power === "string" ? attribution.power : null,
    verifiedFireId: typeof row.verified_fire_id === "string" && /^[A-Za-z0-9_-]{1,96}$/.test(row.verified_fire_id) ? row.verified_fire_id : null,
  };
}

/** `/api/detections`: newest first, with the full total and a truncated flag. */
export function parseDetections(body: unknown): DetectionPage {
  const fires = parseFires(body);
  if (!body || typeof body !== "object") return { fires, total: 0, truncated: false, landcoverPending: false, verified: [] };
  const record = body as { total?: unknown; truncated?: unknown; landcoverPending?: unknown; cols?: unknown; verified?: unknown };
  const parsedTotal = optionalNumber(record.total);
  const total = parsedTotal == null ? fires.length : parsedTotal;
  const truncated = record.truncated === true || total > fires.length;
  const verified = Array.isArray(record.verified) ? parseFires({ cols: record.cols, rows: record.verified }) : [];
  const extra=body as {release_id?:string;pcccr?:import("../../shared/pcccr.ts").CrossPoint[];combined_total?:number};
  return { ...(extra.release_id?{publication:extra.release_id}:{}),...(Array.isArray(extra.pcccr)?{passes:extra.pcccr,combinedTotal:extra.combined_total}:{}),fires, total, truncated, landcoverPending: record.landcoverPending === true, verified };
}

/** `/api/heat` grid bins. Missing heat is null, not zero. */
export function parseHeat(body: unknown): HeatBin[] {
  if (!body || typeof body !== "object") return [];
  const raw = (body as { bins?: unknown }).bins;
  if (!Array.isArray(raw)) return [];
  const bins: HeatBin[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const lon = Number(row.lon);
    const lat = Number(row.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    bins.push({
      lon,
      lat,
      count: Number(row.count) || 0,
      frpSum: optionalNumber(row.frp_sum ?? row.frpSum),
      frpMax: optionalNumber(row.frp_max ?? row.frpMax),
    });
  }
  return bins;
}

export function parseProvinces(body: unknown): ProvinceFeature[] {
  if (!body || typeof body !== "object") return [];
  const features = (body as { features?: unknown }).features;
  if (!Array.isArray(features)) return [];
  const provinces: ProvinceFeature[] = [];
  for (const feature of features) {
    if (!feature || typeof feature !== "object") continue;
    const row = feature as { properties?: Record<string, unknown>; geometry?: Geometry };
    if (!row.geometry || typeof row.geometry.type !== "string") continue;
    const props = row.properties ?? {};
    const nameVi = String(props.name_vi ?? props.name ?? "");
    const code = String(props.code ?? props.province_code ?? nameVi);
    if (!code) continue;
    provinces.push({
      code,
      nameVi: nameVi || code,
      nameEn: String(props.name_en ?? props.name ?? nameVi ?? code),
      slug: typeof props.slug === "string" ? props.slug : "",
      geometry: row.geometry,
    });
  }
  return provinces;
}

export function parseStats(body: unknown): Stats {
  const empty: Stats = { lastUpdated: null, totalCount: 0, totalFrp: null, totalsFrom: null, provinces: [], landcoverPending: false };
  if (!body || typeof body !== "object") return empty;
  const record = body as Record<string, unknown>;
  const provinces: ProvinceStat[] = [];
  if (Array.isArray(record.provinces)) {
    for (const item of record.provinces) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const code = String(row.province_code ?? row.code ?? "");
      if (!code) continue;
      const parent = row.parent_id ?? row.parentId;
      provinces.push({
        code,
        count: Number(row.count ?? row.fires ?? 0) || 0,
        frp: optionalNumber(row.frp_sum ?? row.frp),
        frpMax: optionalNumber(row.frp_max ?? row.frpMax),
        parentId: parent == null || parent === "" ? null : String(parent),
      });
    }
  }
  const totals =
    record.totals && typeof record.totals === "object" ? (record.totals as Record<string, unknown>) : {};
  const last = record.last_updated ?? record.lastUpdated;
  const totalsFrom = record.totals_from === "daily" || record.totals_from === "detections" ? record.totals_from : null;
  const totalCount =
    Number(record.total_count ?? record.total ?? totals.count ?? totals.fires ?? 0) ||
    provinces.reduce((sum, row) => sum + row.count, 0);
  const listed = knownSum(provinces.map((row) => row.frp));
  const totalFrp = optionalNumber(record.total_frp ?? record.frp_sum ?? totals.total_frp ?? totals.frp_sum) ?? listed;
  return {
    lastUpdated: typeof last === "string" ? last : null,
    totalCount,
    totalFrp,
    totalsFrom,
    provinces,
    landcoverPending: record.landcoverPending === true,
  };
}

function builtUpKmOf(value: unknown): number {
  const km = Number(value);
  return km > 0 ? km : 5;
}

export function parseMeta(body: unknown): Meta {
  const empty: Meta = { sources: [], latestDetection: null, builtUpKm: 5 };
  if (!body || typeof body !== "object") return empty;
  const record = body as { sources?: unknown; freshness?: unknown; builtup_min_distance_km?: unknown };
  const sources: SourceLine[] = [];
  if (Array.isArray(record.sources)) {
    for (const item of record.sources) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      sources.push({
        id: String(row.id ?? ""),
        name: String(row.name ?? row.title ?? ""),
        licence: String(row.licence ?? row.license ?? ""),
        attribution: String(row.attribution ?? ""),
      });
    }
  }
  const freshness =
    record.freshness && typeof record.freshness === "object"
      ? (record.freshness as { latest_detection_utc?: unknown; crons?: unknown })
      : {};
  const latest = freshness.latest_detection_utc;
  const firms = Array.isArray(freshness.crons) ? freshness.crons.find((r) => r?.job === "firms" && r?.status === "ok") : null;
  return {
    sources,
    latestDetection: typeof latest === "string" ? latest : null,
    lastFirmsSuccess: typeof firms?.finished_at === "string" ? firms.finished_at : null,
    builtUpKm: builtUpKmOf(record.builtup_min_distance_km),
  };
}

function presetSpan(preset: Exclude<Preset, HistoryPreset>): number {
  if (preset === "24h") return 86_400_000;
  if (preset === "7d") return 7 * 86_400_000;
  return 30 * 86_400_000;
}

/** Calendar day in Vietnam (UTC+7). */
function vietnamDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
}

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

/** Calendar days for the stats query. `to` is the Vietnam day. `from` counts back from that day. */
export function rangeFor(preset: Preset, now = Date.now()): { from: string; to: string } {
  const to = vietnamDay(now);
  if (isHistory(preset)) return { from: yearsBack(now, historyYears[preset]), to };
  const back = preset === "24h" ? 1 : preset === "7d" ? 7 : 30;
  return { from: shiftDay(to, -back), to };
}

/** Fetch the whole selected period; the slider filters it locally. */
export function mapWindow(preset: Preset, _cursor = 1, now = Date.now()): { from: string; to: string } {
  return rangeFor(preset, now);
}

/** Match the rolling calendar boundary used by the API. */
export function rangeMillis(preset: Preset, now = Date.now()): { fromMs: number; toMs: number } {
  if (isHistory(preset)) {
    return { fromMs: Date.parse(`${rangeFor(preset, now).from}T00:00:00Z`), toMs: now };
  }
  return { fromMs: now - presetSpan(preset), toMs: now };
}

/** Clamp Feb 29 to the last day in the target month. */
function yearsBack(now: number, years: number): string {
  const [year, month, day] = vietnamDay(now).split("-").map(Number);
  const last = new Date(Date.UTC(year - years, month, 0)).getUTCDate();
  return new Date(Date.UTC(year - years, month - 1, Math.min(day, last))).toISOString().slice(0, 10);
}

export function filterByCursor(fires: FirePoint[], fromMs: number, toMs: number, cursor: number): FirePoint[] {
  const cut = fromMs + (toMs - fromMs) * cursor;
  return fires.filter((fire) => {
    const time = Date.parse(fire.time);
    return Number.isFinite(time) && time >= fromMs && time <= cut;
  });
}

function asParts(geometry: Geometry): Part[] {
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) return [geometry.coordinates as Part];
  if (geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) {
    return (geometry.coordinates as Part[]).filter((part) => Array.isArray(part) && Array.isArray(part[0]));
  }
  return [];
}

function ringCentroid(ring: Ring): [number, number] {
  if (!ring.length) return [108.4, 16.2];
  let x = 0;
  let y = 0;
  for (const pair of ring) {
    x += Number(pair[0]) || 0;
    y += Number(pair[1]) || 0;
  }
  return [x / ring.length, y / ring.length];
}

export function centroid(geometry: Geometry): [number, number] {
  if (geometry.type === "Point" && Array.isArray(geometry.coordinates)) {
    const pair = geometry.coordinates as number[];
    return [Number(pair[0]) || 108, Number(pair[1]) || 16];
  }
  const rings = asParts(geometry).map((part) => part[0]).filter((ring) => ring?.length);
  if (!rings.length) return [108.4, 16.2];
  let x = 0;
  let y = 0;
  for (const ring of rings) {
    const center = ringCentroid(ring);
    x += center[0];
    y += center[1];
  }
  return [x / rings.length, y / rings.length];
}

function islandKind(item: { code: string; nameVi: string }): "hoang" | "truong" | null {
  const code = item.code.trim().toLowerCase();
  if (code === "hoang-sa" || code === "hs" || /hoàng sa/i.test(item.nameVi)) return "hoang";
  if (code === "truong-sa" || code === "ts" || /trường sa/i.test(item.nameVi)) return "truong";
  return null;
}

const SATELLITE_NAMES: Record<string, string> = {
  N: "Suomi NPP",
  NPP: "Suomi NPP",
  N20: "NOAA-20",
  NOAA20: "NOAA-20",
  "NOAA-20": "NOAA-20",
  N21: "NOAA-21",
  NOAA21: "NOAA-21",
  "NOAA-21": "NOAA-21",
  T: "Terra",
  TERRA: "Terra",
  A: "Aqua",
  AQUA: "Aqua",
};

/** FIRMS satellite codes, as short names a reader can say. */
export function plainSatellite(code: string): string {
  const key = code.trim().toUpperCase();
  return SATELLITE_NAMES[key] ?? code;
}

/** VIIRS n/l/h and MODIS percent, in plain words. */
export function plainConfidence(raw: string, lang: "vi" | "en"): string {
  const value = raw.trim().toLowerCase();
  const words =
    lang === "vi"
      ? { n: "bình thường", nominal: "bình thường", l: "thấp", low: "thấp", h: "cao", high: "cao" }
      : { n: "normal", nominal: "normal", l: "low", low: "low", h: "high", high: "high" };
  if (value in words) return words[value as keyof typeof words];
  if (/^\d+(\.\d+)?$/.test(value)) return `${value}%`;
  return raw;
}

function ringFrom(value: unknown): [number, number][] | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const ring: [number, number][] = [];
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length < 2) return null;
    const lon = Number(pair[0]);
    const lat = Number(pair[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    ring.push([lon, lat]);
  }
  return ring;
}

/**
 * Tolerant reader for `GET /api/fire/:id` once that route exists.
 * Accepts a GeoJSON polygon, a feature, or `{ ring }` / `{ polygon }`.
 */
export function parseFireScar(body: unknown): [number, number][] | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { ring?: unknown; polygon?: unknown; geometry?: unknown; coordinates?: unknown; type?: unknown };
  const direct = ringFrom(record.ring) ?? ringFrom(record.polygon);
  if (direct) return direct;
  const geometry =
    record.type === "Polygon" || record.type === "MultiPolygon"
      ? record
      : record.geometry && typeof record.geometry === "object"
        ? (record.geometry as { type?: unknown; coordinates?: unknown })
        : null;
  if (!geometry) return null;
  const coordinates = geometry.coordinates;
  if (geometry.type === "Polygon" && Array.isArray(coordinates)) return ringFrom(coordinates[0]);
  if (geometry.type === "MultiPolygon" && Array.isArray(coordinates) && Array.isArray(coordinates[0])) {
    return ringFrom((coordinates[0] as unknown[])[0]);
  }
  return null;
}

export function isIsland(item: { code: string; nameVi: string }): boolean {
  return islandKind(item) != null;
}

/** Islands come only from backend features. No synthetic sea boxes. */
export function splitProvinces(provinces: ProvinceFeature[]): {
  main: ProvinceFeature[];
  islands: ProvinceFeature[];
} {
  const hoang = provinces.filter((item) => islandKind(item) === "hoang");
  const truong = provinces.filter((item) => islandKind(item) === "truong");
  const islands = new Set([...hoang, ...truong]);
  return {
    main: provinces.filter((item) => !islands.has(item)),
    islands: [...hoang, ...truong],
  };
}
