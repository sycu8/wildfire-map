export type Spot = {
  lon: number;
  lat: number;
  frp: number | null;
  time: number;
  provinceCode: string;
  /** Detections inside a heat cell. A raw fire is one detection. */
  count?: number;
};

export type FireEvent = {
  id: string;
  provinceCode: string;
  spots: Spot[];
  frpMax: number;
};

export type SeriesPoint = {
  t: number;
  hotspots: number;
  frp: number;
  elev: number;
};

const DAY = 86_400_000;

export function clusterSpots(spots: Spot[]): FireEvent[] {
  const groups: Spot[][] = [];
  const sorted = [...spots].sort((a, b) => a.time - b.time);
  for (const spot of sorted) {
    let best: Spot[] | null = null;
    let bestDistance = Infinity;
    for (const group of groups) {
      if (group[0]?.provinceCode !== spot.provinceCode) continue;
      let distance = Infinity;
      for (const member of group) {
        distance = Math.min(distance, Math.hypot(member.lon - spot.lon, member.lat - spot.lat));
      }
      const latest = group[group.length - 1]?.time ?? spot.time;
      if (distance < 0.42 && spot.time - latest < 8 * DAY && distance < bestDistance) {
        best = group;
        bestDistance = distance;
      }
    }
    if (best) best.push(spot);
    else groups.push([spot]);
  }
  return groups.map((group, index) => ({
    id: `${group[0]?.provinceCode || "x"}-${index}`,
    provinceCode: group[0]?.provinceCode ?? "",
    spots: group,
    frpMax: group.reduce((max, spot) => Math.max(max, spot.frp ?? 0), 0),
  }));
}

/** Monotone chain. Output is a closed ring. */
export function convexHull(points: { lon: number; lat: number }[]): [number, number][] {
  const unique = new Map<string, { lon: number; lat: number }>();
  for (const point of points) unique.set(`${point.lon.toFixed(5)},${point.lat.toFixed(5)}`, point);
  const sorted = [...unique.values()].sort((a, b) => a.lon - b.lon || a.lat - b.lat);
  if (sorted.length < 3) return sorted.map((point) => [point.lon, point.lat]);
  const cross = (
    o: { lon: number; lat: number },
    a: { lon: number; lat: number },
    b: { lon: number; lat: number },
  ) => (a.lon - o.lon) * (b.lat - o.lat) - (a.lat - o.lat) * (b.lon - o.lon);
  const lower: { lon: number; lat: number }[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: { lon: number; lat: number }[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const point = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  const ring = [...lower, ...upper].map((point): [number, number] => [point.lon, point.lat]);
  if (ring.length) ring.push(ring[0]);
  return ring;
}

export function growRing(points: { lon: number; lat: number }[], padDeg = 0.03): [number, number][] {
  if (points.length === 1) {
    const [only] = points;
    return circle(only.lon, only.lat, padDeg);
  }
  if (points.length === 2) {
    const [a, b] = points;
    const midLon = (a.lon + b.lon) / 2;
    const midLat = (a.lat + b.lat) / 2;
    const radius = Math.max(padDeg, Math.hypot(a.lon - b.lon, a.lat - b.lat) / 2 + padDeg * 0.5);
    return circle(midLon, midLat, radius);
  }
  const hull = convexHull(points);
  const center = hull.reduce(
    (sum, pair) => ({ lon: sum.lon + pair[0], lat: sum.lat + pair[1] }),
    { lon: 0, lat: 0 },
  );
  const n = Math.max(1, hull.length - 1);
  return hull.map((pair, index) => {
    if (index === hull.length - 1) return [pair[0], pair[1]];
    const dx = pair[0] - center.lon / n;
    const dy = pair[1] - center.lat / n;
    const len = Math.hypot(dx, dy) || 1;
    return [pair[0] + (dx / len) * padDeg, pair[1] + (dy / len) * padDeg];
  });
}

function circle(lon: number, lat: number, radius: number): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i <= 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2;
    ring.push([lon + Math.cos(angle) * radius, lat + Math.sin(angle) * radius * 0.85]);
  }
  return ring;
}

/** Cumulative hotspot count, heat, and elevation sampled at each step. */
export function timeSeries(
  spots: Spot[],
  fromMs: number,
  toMs: number,
  sample: (lon: number, lat: number) => number,
  steps = 24,
): SeriesPoint[] {
  const span = toMs - fromMs || 1;
  const buckets = Array.from({ length: steps }, () => ({ hotspots: 0, frp: 0, lon: 0, lat: 0, n: 0 }));
  for (const spot of spots) {
    if (!Number.isFinite(spot.time)) continue;
    const index = Math.min(steps - 1, Math.max(0, Math.floor(((spot.time - fromMs) / span) * steps)));
    const bucket = buckets[index];
    bucket.hotspots += 1;
    bucket.frp += spot.frp ?? 0;
    bucket.lon += spot.lon;
    bucket.lat += spot.lat;
    bucket.n += 1;
  }
  let hotspots = 0;
  let frp = 0;
  let elev = 0;
  return buckets.map((bucket, index) => {
    hotspots += bucket.hotspots;
    frp += bucket.frp;
    if (bucket.n) elev = sample(bucket.lon / bucket.n, bucket.lat / bucket.n);
    return { t: index / (steps - 1 || 1), hotspots, frp, elev };
  });
}
