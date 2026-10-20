/**
 * Fire arrival field: for each cell of the scene box, when the fire reaches it on the scene's
 * timeline, 0 at the first detection, HISTORY at the newest one, 1 at the end of the 24-hour
 * projection. Burnt ground, the flame front, smoke, and fleeing animals all read this one field.
 * Rows run north to south, like the DEM and land-cover grids.
 */

export const HISTORY = 0.55;
export const NEVER = 255;
/** Normalised time a spot keeps burning after the front arrives. */
export const FRONT_BAND = 0.05;

/** VIIRS pixels are 375 m; a detection marks fire somewhere in that footprint. */
const DISC_M = 220;
/** Growth around each detection, so the scar reads as one connected burn rather than dots. */
const REACH_M = 650;
const GROWTH_PER_M = 0.11 / 400;

export type FieldPoint = { lon: number; lat: number; timeMs: number };
export type FieldInput = {
  bbox: [number, number, number, number];
  size: number;
  points: FieldPoint[];
  /** End of the history, normally the time the deep dive was built. */
  nowMs: number;
  projection: { fromLon: number; fromLat: number; ring: [number, number][] } | null;
};

export type ArrivalField = {
  size: number;
  data: Uint8Array;
  /** Metres per degree in the box, for converting scene metres to lon/lat. */
  metersPerLon: number;
  metersPerLat: number;
  widthM: number;
  heightM: number;
};

export function metersPerDegree(lat: number): { lon: number; lat: number } {
  return { lon: 111320 * Math.cos((lat * Math.PI) / 180), lat: 110540 };
}

/** Distance from `focus` to the ring boundary, per whole degree of bearing (0 = +x, counter-clockwise). */
export function ringRadii(ring: [number, number][], focus: [number, number]): Float32Array {
  const radii = new Float32Array(360);
  for (let deg = 0; deg < 360; deg += 1) {
    const dx = Math.cos((deg * Math.PI) / 180);
    const dy = Math.sin((deg * Math.PI) / 180);
    let best = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const ax = ring[j]![0] - focus[0];
      const ay = ring[j]![1] - focus[1];
      const ex = ring[i]![0] - ring[j]![0];
      const ey = ring[i]![1] - ring[j]![1];
      const denom = dx * ey - dy * ex;
      if (Math.abs(denom) < 1e-12) continue;
      const t = (ax * ey - ay * ex) / denom;
      const s = (ax * dy - ay * dx) / denom;
      if (t > 0 && s >= 0 && s <= 1) best = Math.max(best, t);
    }
    radii[deg] = best;
  }
  return radii;
}

function radiusAt(radii: Float32Array, angle: number): number {
  const deg = ((((angle * 180) / Math.PI) % 360) + 360) % 360;
  const i = Math.floor(deg);
  const f = deg - i;
  return radii[i % 360]! * (1 - f) + radii[(i + 1) % 360]! * f;
}

export function buildField(input: FieldInput): ArrivalField {
  const [west, south, east, north] = input.bbox;
  const size = Math.max(8, Math.round(input.size));
  const mpd = metersPerDegree((south + north) / 2);
  const widthM = (east - west) * mpd.lon;
  const heightM = (north - south) * mpd.lat;
  const arrival = new Float32Array(size * size).fill(Infinity);
  const toX = (lon: number): number => (lon - west) * mpd.lon;
  const toY = (lat: number): number => (north - lat) * mpd.lat;
  const cellW = widthM / size;
  const cellH = heightM / size;

  const times = input.points.map((point) => point.timeMs).filter(Number.isFinite);
  const first = times.length ? Math.min(...times) : input.nowMs;
  const span = Math.max(1, input.nowMs - first);
  for (const point of input.points) {
    const t = (Math.min(Math.max(point.timeMs, first), input.nowMs) - first) / span * HISTORY;
    const px = toX(point.lon);
    const py = toY(point.lat);
    const c0 = Math.max(0, Math.floor((px - REACH_M) / cellW));
    const c1 = Math.min(size - 1, Math.ceil((px + REACH_M) / cellW));
    const r0 = Math.max(0, Math.floor((py - REACH_M) / cellH));
    const r1 = Math.min(size - 1, Math.ceil((py + REACH_M) / cellH));
    for (let r = r0; r <= r1; r += 1) {
      const y = (r + 0.5) * cellH - py;
      for (let c = c0; c <= c1; c += 1) {
        const x = (c + 0.5) * cellW - px;
        const d = Math.hypot(x, y);
        if (d > REACH_M) continue;
        const a = t + Math.max(0, d - DISC_M) * GROWTH_PER_M;
        const index = r * size + c;
        if (a < arrival[index]!) arrival[index] = a;
      }
    }
  }

  const projection = input.projection;
  if (projection && projection.ring.length >= 4) {
    const focus: [number, number] = [toX(projection.fromLon), toY(projection.fromLat)];
    const ring = projection.ring.map(([lon, lat]) => [toX(lon), toY(lat)] as [number, number]);
    const radii = ringRadii(ring, focus);
    for (let r = 0; r < size; r += 1) {
      const y = (r + 0.5) * cellH - focus[1];
      for (let c = 0; c < size; c += 1) {
        const x = (c + 0.5) * cellW - focus[0];
        const R = radiusAt(radii, Math.atan2(y, x));
        if (R <= 0) continue;
        const s = Math.hypot(x, y) / R;
        if (s >= 1) continue;
        const a = HISTORY + (1 - HISTORY) * s;
        const index = r * size + c;
        if (a < arrival[index]!) arrival[index] = a;
      }
    }
  }

  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i += 1) {
    const a = arrival[i]!;
    data[i] = a === Infinity || a >= 1 ? NEVER : Math.min(NEVER - 1, Math.round(a * 254));
  }
  return { size, data, metersPerLon: mpd.lon, metersPerLat: mpd.lat, widthM, heightM };
}

/**
 * Two-channel texture: R arrival, G 255 where the fire ever reaches. Arrival is carried a few
 * cells past the burn edge, so linear filtering between a burnt cell and an untouched one does
 * not pass through "burning now" and draw a false front around the whole scar.
 */
export function fieldTextureData(field: ArrivalField, passes = 3): Uint8Array {
  const { size, data } = field;
  let value = Float32Array.from(data, (v) => (v === NEVER ? -1 : v));
  for (let pass = 0; pass < passes; pass += 1) {
    const next = value.slice();
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const i = r * size + c;
        if (value[i]! >= 0) continue;
        let sum = 0;
        let count = 0;
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
            const v = value[rr * size + cc]!;
            if (v >= 0) {
              sum += v;
              count += 1;
            }
          }
        }
        if (count) next[i] = sum / count;
      }
    }
    value = next;
  }
  const out = new Uint8Array(size * size * 2);
  for (let i = 0; i < data.length; i += 1) {
    out[i * 2] = value[i]! < 0 ? NEVER : Math.round(value[i]!);
    out[i * 2 + 1] = data[i] === NEVER ? 0 : 255;
  }
  return out;
}

/** Arrival in [0, 1], or null where the fire never reaches. `u` west to east, `v` north to south. */
export function arrivalAt(field: ArrivalField, u: number, v: number): number | null {
  const c = Math.min(field.size - 1, Math.max(0, Math.floor(u * field.size)));
  const r = Math.min(field.size - 1, Math.max(0, Math.floor(v * field.size)));
  const value = field.data[r * field.size + c]!;
  return value === NEVER ? null : value / 254;
}

export type Site = { u: number; v: number; arrival: number };

/** Small deterministic generator so the scene looks the same on every load. */
export function rng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

/**
 * Sites spread over arrival time rather than area, so the front has flames whatever moment the
 * timeline shows. `weight` gives some moments more, such as "now", where the view opens.
 */
export function sitesByArrival(field: ArrivalField, count: number, random: () => number, bins = 40, weight: (arrival: number) => number = () => 1): Site[] {
  const buckets: number[][] = Array.from({ length: bins }, () => []);
  for (let i = 0; i < field.data.length; i += 1) {
    const value = field.data[i]!;
    if (value === NEVER) continue;
    buckets[Math.min(bins - 1, Math.floor((value / 254) * bins))]!.push(i);
  }
  const filled = buckets.map((bucket, index) => ({ bucket, w: bucket.length ? weight((index + 0.5) / bins) : 0 })).filter((item) => item.w > 0);
  const total = filled.reduce((sum, item) => sum + item.w, 0);
  if (!filled.length || count <= 0 || total <= 0) return [];
  const sites: Site[] = [];
  for (const { bucket, w } of filled) {
    const per = Math.max(1, Math.round((count * w) / total));
    for (let k = 0; k < per && sites.length < count; k += 1) {
      const index = bucket[Math.floor(random() * bucket.length)]!;
      const c = index % field.size;
      const r = Math.floor(index / field.size);
      sites.push({ u: (c + random()) / field.size, v: (r + random()) / field.size, arrival: field.data[index]! / 254 });
    }
  }
  return sites;
}

/** More flames around "now", where the view opens, than in the distant past. */
export function nowWeight(arrival: number): number {
  return 1 + 3 * Math.exp(-(((arrival - HISTORY) / 0.12) ** 2));
}

/** Timeline position for a moment: 0 at the first detection, HISTORY now, 1 at +24 h. */
export function progressFor(timeMs: number, firstMs: number, nowMs: number, projectionHours = 24): number {
  if (timeMs <= nowMs) return (Math.max(0, timeMs - firstMs) / Math.max(1, nowMs - firstMs)) * HISTORY;
  return Math.min(1, HISTORY + ((timeMs - nowMs) / (projectionHours * 3600_000)) * (1 - HISTORY));
}
