import { parseFires, parseMeta, parseProvinces, parseStats, rangeFor, type FirePoint, type HeatBin } from "./parse.ts";

export type Bundle = {
  publication?:string;
  passes?:import("../../shared/pcccr.ts").CrossPoint[];
  combinedTotal?:number;
  cutoff?:number;
  fires: FirePoint[];
  heat: HeatBin[] | null;
  /** Exact coordinates for large map windows. fires still contains a small detail sample. */
  mapPoints?: import("./map/adapter.ts").MapFire[];
  total: number;
  truncated: boolean;
  partialMap?:boolean;
  provinces: ReturnType<typeof parseProvinces>;
  stats: ReturnType<typeof parseStats>;
  statsLive: boolean;
  metaLive: boolean;
  meta: ReturnType<typeof parseMeta>;
  from: string;
  to: string;
  demo: boolean;
  landcoverPending: boolean;
  /** News-confirmed points drawn on top of a history heat layer. */
  verified: FirePoint[];
};

type ApiBodies = {
  fires: unknown;
  provinces: unknown;
  stats: unknown;
  meta: unknown;
};

const places = [
  { code: "HN", nameVi: "Hà Nội", nameEn: "Hanoi", lat: 21.03, lon: 105.85, box: 0.18 },
  { code: "NA", nameVi: "Nghệ An", nameEn: "Nghe An", lat: 19.15, lon: 104.95, box: 0.35 },
  { code: "DN", nameVi: "Đà Nẵng", nameEn: "Da Nang", lat: 16.05, lon: 108.2, box: 0.12 },
  { code: "KH", nameVi: "Khánh Hòa", nameEn: "Khanh Hoa", lat: 12.25, lon: 109.19, box: 0.2 },
  { code: "SG", nameVi: "TP. Hồ Chí Minh", nameEn: "Ho Chi Minh City", lat: 10.78, lon: 106.7, box: 0.16 },
  { code: "CT", nameVi: "Cần Thơ", nameEn: "Can Tho", lat: 10.03, lon: 105.77, box: 0.12 },
  { code: "hoang-sa", nameVi: "Đặc khu Hoàng Sa (TP Đà Nẵng)", nameEn: "Hoang Sa Special Zone (Da Nang)", lat: 16.5, lon: 112.05, box: 0.08 },
  { code: "truong-sa", nameVi: "Đặc khu Trường Sa (tỉnh Khánh Hòa)", nameEn: "Truong Sa Special Zone (Khanh Hoa)", lat: 9.9, lon: 114.35, box: 0.1 },
];

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function square(lat: number, lon: number, box: number): number[][][] {
  return [[
    [lon - box, lat + box],
    [lon + box, lat + box],
    [lon + box, lat - box],
    [lon - box, lat - box],
    [lon - box, lat + box],
  ]];
}

export function demoApi(now = Date.now()): ApiBodies {
  const random = mulberry32(20261018);
  const rows: unknown[][] = [];
  for (let i = 0; i < 48; i += 1) {
    const place = places[i % places.length];
    const lat = place.lat + (random() - 0.5) * place.box;
    const lon = place.lon + (random() - 0.5) * place.box;
    const frp = Math.round((2 + random() * 70) * 10) / 10;
    const age = random() * 6 * 86_400_000;
    rows.push([
      Math.round(lat * 1000) / 1000,
      Math.round(lon * 1000) / 1000,
      frp,
      frp > 40 ? "high" : "nominal",
      i % 3 === 0 ? "MODIS" : "VIIRS",
      new Date(now - age).toISOString(),
      place.code,
    ]);
  }
  const counts = new Map<string, { count: number; frp: number }>();
  for (const row of rows) {
    const code = String(row[6]);
    const current = counts.get(code) ?? { count: 0, frp: 0 };
    current.count += 1;
    current.frp += Number(row[2]);
    counts.set(code, current);
  }
  return {
    fires: {
      cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
      rows,
    },
    provinces: {
      type: "FeatureCollection",
      features: places.map((place) => ({
        type: "Feature",
        properties: { code: place.code, name_vi: place.nameVi, name_en: place.nameEn },
        geometry: { type: "Polygon", coordinates: square(place.lat, place.lon, place.box) },
      })),
    },
    stats: {
      last_updated: new Date(now - 15 * 60 * 1000).toISOString(),
      total: rows.length,
      frp_sum: Math.round(rows.reduce((sum, row) => sum + Number(row[2]), 0)),
      provinces: [...counts.entries()].map(([code, value]) => ({
        province_code: code,
        count: value.count,
        frp_sum: Math.round(value.frp),
      })),
    },
    meta: {
      sources: [
        { name: "NASA FIRMS", licence: "NASA FIRMS data policy", attribution: "NASA FIRMS" },
      ],
      freshness: { latest_detection_utc: new Date(now - 20 * 60 * 1000).toISOString() },
    },
  };
}

export function demoBundle(now = Date.now()): Bundle {
  const api = demoApi(now);
  const range = rangeFor("1y", now);
  const fires = parseFires(api.fires);
  return {
    fires,
    heat: null,
    total: fires.length,
    truncated: false,
    provinces: parseProvinces(api.provinces),
    stats: parseStats(api.stats),
    statsLive: true,
    metaLive: true,
    meta: parseMeta(api.meta),
    from: range.from,
    to: range.to,
    demo: true,
    landcoverPending: false,
    verified: [],
  };
}
