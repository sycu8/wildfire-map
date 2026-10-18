export type FirePoint = {
  lat: number;
  lon: number;
  frp: number;
  confidence: string;
  satellite: string;
  time: string;
  provinceCode: string;
};

export type Geometry = {
  type: string;
  coordinates: unknown;
};

export type ProvinceFeature = {
  code: string;
  nameVi: string;
  nameEn: string;
  geometry: Geometry;
};

export type ProvinceStat = {
  code: string;
  count: number;
  frp: number;
};

export type Stats = {
  lastUpdated: string | null;
  totalCount: number;
  totalFrp: number;
  provinces: ProvinceStat[];
};

export type SourceLine = {
  name: string;
  licence: string;
  attribution: string;
};

export type Preset = "24h" | "7d" | "30d" | "1y";

const FALLBACK_HS: ProvinceFeature = {
  code: "HS",
  nameVi: "Hoàng Sa",
  nameEn: "Hoàng Sa",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [111.6, 16.85],
        [112.55, 16.85],
        [112.55, 16.15],
        [111.6, 16.15],
        [111.6, 16.85],
      ],
    ],
  },
};

const FALLBACK_TS: ProvinceFeature = {
  code: "TS",
  nameVi: "Trường Sa",
  nameEn: "Trường Sa",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [113.4, 11.4],
        [115.4, 11.4],
        [115.4, 8.4],
        [113.4, 8.4],
        [113.4, 11.4],
      ],
    ],
  },
};

export function isIsland(item: { code: string; nameVi: string }): boolean {
  return item.code === "HS" || item.code === "TS" || /hoàng sa/i.test(item.nameVi) || /trường sa/i.test(item.nameVi);
}

export function parseFires(body: unknown): FirePoint[] {
  if (!body || typeof body !== "object") return [];
  const record = body as { cols?: unknown; rows?: unknown };
  if (!Array.isArray(record.cols) || !Array.isArray(record.rows)) return [];
  const index = new Map(record.cols.map((col, i) => [String(col), i]));
  const need = ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"];
  if (need.some((key) => !index.has(key))) return [];
  const at = (row: unknown[], key: string) => row[index.get(key) as number];
  const fires: FirePoint[] = [];
  for (const row of record.rows) {
    if (!Array.isArray(row)) continue;
    const lat = Number(at(row, "lat"));
    const lon = Number(at(row, "lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    fires.push({
      lat,
      lon,
      frp: Number(at(row, "frp")) || 0,
      confidence: String(at(row, "confidence") ?? ""),
      satellite: String(at(row, "satellite") ?? ""),
      time: String(at(row, "acq_datetime_utc") ?? ""),
      provinceCode: String(at(row, "province_code") ?? ""),
    });
  }
  return fires;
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
      geometry: row.geometry,
    });
  }
  return provinces;
}

export function parseStats(body: unknown): Stats {
  const empty: Stats = { lastUpdated: null, totalCount: 0, totalFrp: 0, provinces: [] };
  if (!body || typeof body !== "object") return empty;
  const record = body as Record<string, unknown>;
  const provinces: ProvinceStat[] = [];
  if (Array.isArray(record.provinces)) {
    for (const item of record.provinces) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const code = String(row.province_code ?? row.code ?? "");
      if (!code) continue;
      provinces.push({
        code,
        count: Number(row.count ?? row.fires ?? 0) || 0,
        frp: Number(row.frp ?? row.total_frp ?? 0) || 0,
      });
    }
  }
  const totals =
    record.totals && typeof record.totals === "object" ? (record.totals as Record<string, unknown>) : {};
  const last = record.last_updated ?? record.lastUpdated;
  const totalCount =
    Number(record.total_count ?? record.total ?? totals.count ?? totals.fires ?? 0) ||
    provinces.reduce((sum, row) => sum + row.count, 0);
  const totalFrp =
    Number(record.total_frp ?? totals.frp ?? 0) || provinces.reduce((sum, row) => sum + row.frp, 0);
  return {
    lastUpdated: typeof last === "string" ? last : null,
    totalCount,
    totalFrp,
    provinces,
  };
}

export function parseMeta(body: unknown): { sources: SourceLine[] } {
  if (!body || typeof body !== "object") return { sources: [] };
  const raw = (body as { sources?: unknown }).sources;
  if (!Array.isArray(raw)) return { sources: [] };
  const sources: SourceLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
      sources.push({
        name: String(row.name ?? row.title ?? ""),
        licence: String(row.licence ?? row.license ?? ""),
        attribution: String(row.attribution ?? ""),
      });
  }
  return { sources };
}

function presetSpan(preset: Preset): number {
  if (preset === "24h") return 86_400_000;
  if (preset === "7d") return 7 * 86_400_000;
  if (preset === "30d") return 30 * 86_400_000;
  return 365 * 86_400_000;
}

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Calendar days for `/api/fires` and `/api/stats`. `to` is an inclusive UTC day. */
export function rangeFor(preset: Preset, now = Date.now()): { from: string; to: string } {
  const span = presetSpan(preset);
  return { from: utcDay(now - span), to: utcDay(now) };
}

/** Cursor window in milliseconds. `toMs` is now, so the last day is not clipped at midnight. */
export function rangeMillis(preset: Preset, now = Date.now()): { fromMs: number; toMs: number } {
  return { fromMs: now - presetSpan(preset), toMs: now };
}

export function filterByCursor(fires: FirePoint[], fromMs: number, toMs: number, cursor: number): FirePoint[] {
  const cut = fromMs + (toMs - fromMs) * cursor;
  return fires.filter((fire) => {
    const time = Date.parse(fire.time);
    return Number.isFinite(time) && time >= fromMs && time <= cut;
  });
}

export function centroid(geometry: Geometry): [number, number] {
  if (geometry.type === "Point" && Array.isArray(geometry.coordinates)) {
    const pair = geometry.coordinates as number[];
    return [Number(pair[0]) || 108, Number(pair[1]) || 16];
  }
  const ring =
    geometry.type === "Polygon"
      ? ((geometry.coordinates as number[][][])[0] ?? [])
      : geometry.type === "MultiPolygon"
        ? (((geometry.coordinates as number[][][][])[0] ?? [])[0] ?? [])
        : [];
  if (!ring.length) return [108.4, 16.2];
  let x = 0;
  let y = 0;
  for (const pair of ring) {
    x += pair[0];
    y += pair[1];
  }
  return [x / ring.length, y / ring.length];
}

function islandMatch(items: ProvinceFeature[], fallback: ProvinceFeature, name: RegExp): ProvinceFeature {
  return items.find((item) => item.code === fallback.code || name.test(item.nameVi)) ?? fallback;
}

export function splitProvinces(provinces: ProvinceFeature[]): {
  main: ProvinceFeature[];
  islands: [ProvinceFeature, ProvinceFeature];
} {
  const hoangSa = islandMatch(provinces, FALLBACK_HS, /hoàng sa/i);
  const truongSa = islandMatch(provinces, FALLBACK_TS, /trường sa/i);
  const hidden = new Set([hoangSa.code, truongSa.code, hoangSa.nameVi.toLowerCase(), truongSa.nameVi.toLowerCase()]);
  const main = provinces.filter(
    (item) => item !== hoangSa && item !== truongSa && !hidden.has(item.code) && !hidden.has(item.nameVi.toLowerCase()) && !isIsland(item),
  );
  return { main, islands: [hoangSa, truongSa] };
}
