import type { FrameGraphic, Hotspot, Incident, SeriesPoint } from "./types";

export const KM_PER_DEG_LAT = 110.574;

export const RANGE_START = Date.parse("2021-01-01T00:00:00+07:00");
export const RANGE_END = Date.parse("2026-10-18T12:00:00+07:00");

export function kmPerDegLng(lat: number): number {
  return 111.32 * Math.cos((lat * Math.PI) / 180);
}

export function smoothstep(u: number): number {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
}

export function inverseSmoothstep(y: number): number {
  const target = Math.min(1, Math.max(0, y));
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (smoothstep(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function distKm(a: [number, number], b: [number, number]): number {
  const midLat = (a[1] + b[1]) / 2;
  const dx = (b[0] - a[0]) * kmPerDegLng(midLat);
  const dy = (b[1] - a[1]) * KM_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

export function pathLengthKm(path: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distKm(path[i - 1], path[i]);
  return total;
}

function destination(
  lng: number,
  lat: number,
  eastKm: number,
  northKm: number,
): [number, number] {
  return [lng + eastKm / kmPerDegLng(lat), lat + northKm / KM_PER_DEG_LAT];
}

export interface PathSlice {
  line: [number, number][];
  radiiKm: number[];
  elevM: number[];
  fraction: number;
  tip: [number, number];
  tipElevM: number;
  distanceKm: number;
  totalKm: number;
}

export function slicePath(
  path: [number, number][],
  radiiKm: number[],
  elevM: number[],
  fraction: number,
): PathSlice {
  const f = Math.min(1, Math.max(0, fraction));
  const emptyTip = path[0] ?? ([0, 0] as [number, number]);
  if (path.length === 0) {
    return {
      line: [],
      radiiKm: [],
      elevM: [],
      fraction: f,
      tip: emptyTip,
      tipElevM: 0,
      distanceKm: 0,
      totalKm: 0,
    };
  }
  const segLens = [0];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += distKm(path[i - 1], path[i]);
    segLens.push(total);
  }
  if (f <= 0 || total === 0) {
    return {
      line: [path[0]],
      radiiKm: [radiiKm[0]],
      elevM: [elevM[0]],
      fraction: 0,
      tip: path[0],
      tipElevM: elevM[0],
      distanceKm: 0,
      totalKm: total,
    };
  }
  const target = total * f;
  let i = 1;
  while (i < path.length && segLens[i] < target) i++;
  if (i >= path.length) {
    const last = path.length - 1;
    return {
      line: path.slice(),
      radiiKm: radiiKm.slice(),
      elevM: elevM.slice(),
      fraction: 1,
      tip: path[last],
      tipElevM: elevM[last],
      distanceKm: total,
      totalKm: total,
    };
  }
  const segStart = segLens[i - 1];
  const segLen = segLens[i] - segStart || 1;
  const local = (target - segStart) / segLen;
  const tip: [number, number] = [
    path[i - 1][0] + (path[i][0] - path[i - 1][0]) * local,
    path[i - 1][1] + (path[i][1] - path[i - 1][1]) * local,
  ];
  return {
    line: [...path.slice(0, i), tip],
    radiiKm: [...radiiKm.slice(0, i), radiiKm[i - 1] + (radiiKm[i] - radiiKm[i - 1]) * local],
    elevM: [...elevM.slice(0, i), elevM[i - 1] + (elevM[i] - elevM[i - 1]) * local],
    fraction: f,
    tip,
    tipElevM: elevM[i - 1] + (elevM[i] - elevM[i - 1]) * local,
    distanceKm: target,
    totalKm: total,
  };
}

function circle(center: [number, number], radiusKm: number): [number, number][] {
  const ring: [number, number][] = [];
  const steps = 16;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ring.push(destination(center[0], center[1], Math.cos(a) * radiusKm, Math.sin(a) * radiusKm));
  }
  return ring;
}

function sweep(
  center: [number, number],
  angle0: number,
  sweepRad: number,
  radiusKm: number,
): [number, number][] {
  const steps = 7;
  const pts: [number, number][] = [];
  for (let i = 1; i < steps; i++) {
    const a = angle0 + sweepRad * (i / steps);
    pts.push(destination(center[0], center[1], Math.cos(a) * radiusKm, Math.sin(a) * radiusKm));
  }
  return pts;
}

export interface ScarGeometry {
  ring: [number, number][];
  front: [number, number][];
}

/** Capsule around the sliced centerline. Radii are already in kilometres. */
export function scarGeometry(slice: PathSlice, widthScale: number): ScarGeometry {
  const line = slice.line;
  const n = line.length;
  if (n === 0) return { ring: [], front: [] };
  const radii = slice.radiiKm.map((r) => Math.max(0.12, r * widthScale));
  if (n === 1) {
    const ring = circle(line[0], radii[0]);
    return { ring, front: ring.slice(0, 8) };
  }
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  const forwards: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const prev = line[Math.max(0, i - 1)];
    const next = line[Math.min(n - 1, i + 1)];
    const lat = line[i][1];
    const dx = (next[0] - prev[0]) * kmPerDegLng(lat);
    const dy = (next[1] - prev[1]) * KM_PER_DEG_LAT;
    const len = Math.hypot(dx, dy) || 1;
    const fx = dx / len;
    const fy = dy / len;
    forwards.push({ x: fx, y: fy });
    left.push(destination(line[i][0], line[i][1], -fy * radii[i], fx * radii[i]));
    right.push(destination(line[i][0], line[i][1], fy * radii[i], -fx * radii[i]));
  }
  const endBase = Math.atan2(forwards[n - 1].y, forwards[n - 1].x);
  const startBase = Math.atan2(forwards[0].y, forwards[0].x);
  const endArc = sweep(line[n - 1], endBase + Math.PI / 2, -Math.PI, radii[n - 1]);
  const startArc = sweep(line[0], startBase - Math.PI / 2, -Math.PI, radii[0]);
  const front = [left[n - 1], ...endArc, right[n - 1]];
  return {
    ring: [...left, ...endArc, ...[...right].reverse(), ...startArc],
    front,
  };
}

export function areaHa(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  const [lng0, lat0] = ring[0];
  const kx = kmPerDegLng(lat0) * 1000;
  const ky = KM_PER_DEG_LAT * 1000;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const x1 = (ring[i][0] - lng0) * kx;
    const y1 = (ring[i][1] - lat0) * ky;
    const x2 = (ring[j][0] - lng0) * kx;
    const y2 = (ring[j][1] - lat0) * ky;
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2 / 10_000;
}

function widthScale(spatial: number): number {
  return 0.42 + 0.58 * spatial;
}

export function geometryAt(incident: Incident, spatial: number): ScarGeometry & { slice: PathSlice } {
  const slice = slicePath(incident.path, incident.radiiKm, incident.elevM, spatial);
  return { ...scarGeometry(slice, widthScale(spatial)), slice };
}

export function buildSeries(incident: Incident, steps = 24): SeriesPoint[] {
  const points: SeriesPoint[] = [];
  let prevDist = 0;
  let prevT = incident.start;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const t = incident.start + (incident.end - incident.start) * u;
    const spatial = smoothstep(u);
    const { slice } = geometryAt(incident, spatial);
    const ring = scarGeometry(slice, widthScale(spatial)).ring;
    const dtH = (t - prevT) / 3_600_000;
    const ros = i === 0 || dtH <= 0 ? 0 : Math.max(0, ((slice.distanceKm - prevDist) * 1000) / dtH);
    points.push({
      t,
      areaHa: areaHa(ring),
      rosMPerH: ros,
      elevM: slice.tipElevM,
    });
    prevDist = slice.distanceKm;
    prevT = t;
  }
  return points;
}

const seriesCache = new WeakMap<Incident, SeriesPoint[]>();

export function seriesOf(incident: Incident): SeriesPoint[] {
  let cached = seriesCache.get(incident);
  if (!cached) {
    cached = buildSeries(incident);
    seriesCache.set(incident, cached);
  }
  return cached;
}

export function valueAt(series: SeriesPoint[], t: number): SeriesPoint {
  if (series.length === 0) return { t, areaHa: 0, rosMPerH: 0, elevM: 0 };
  if (t <= series[0].t) return { ...series[0], t };
  const last = series[series.length - 1];
  if (t >= last.t) return { ...last, t };
  for (let i = 1; i < series.length; i++) {
    if (t <= series[i].t) {
      const a = series[i - 1];
      const b = series[i];
      const f = (t - a.t) / (b.t - a.t || 1);
      return {
        t,
        areaHa: a.areaHa + (b.areaHa - a.areaHa) * f,
        rosMPerH: a.rosMPerH + (b.rosMPerH - a.rosMPerH) * f,
        elevM: a.elevM + (b.elevM - a.elevM) * f,
      };
    }
  }
  return { ...last, t };
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function hotspotsOf(incident: Incident): Hotspot[] {
  const duration = incident.end - incident.start;
  const total = pathLengthKm(incident.path) || 1;
  let walked = 0;
  const spots: Hotspot[] = [];
  for (let i = 0; i < incident.path.length; i++) {
    if (i > 0) walked += distKm(incident.path[i - 1], incident.path[i]);
    const spatial = walked / total;
    const u = inverseSmoothstep(spatial);
    const reached = incident.start + duration * u;
    const pass = Math.ceil((reached - incident.start) / (12 * 3_600_000)) * (12 * 3_600_000);
    const t = Math.min(incident.end, incident.start + Math.max(pass, 3 * 3_600_000));
    const [lng, lat] = incident.path[i];
    const jitter = 0.15 + incident.radiiKm[i] * 0.25;
    const ang = hash(i + 3) * Math.PI * 2;
    const mag = jitter * (0.3 + hash(i + 9));
    const pos = destination(lng, lat, Math.cos(ang) * mag, Math.sin(ang) * mag);
    const frpMw = 8 + 78 * Math.sin(Math.PI * Math.min(1, spatial + 0.05)) * (0.72 + 0.28 * hash(i + 1));
    spots.push({ lng: pos[0], lat: pos[1], t, frpMw: Math.round(frpMw * 10) / 10 });
    if (i < incident.path.length - 1) {
      const midLng = (lng + incident.path[i + 1][0]) / 2;
      const midLat = (lat + incident.path[i + 1][1]) / 2;
      const midSpatial = spatial + distKm(incident.path[i], incident.path[i + 1]) / total / 2;
      const midU = inverseSmoothstep(Math.min(1, midSpatial));
      const midReached = incident.start + duration * midU;
      const midPass =
        Math.ceil((midReached - incident.start) / (12 * 3_600_000)) * (12 * 3_600_000);
      const midT = Math.min(incident.end, incident.start + Math.max(midPass, 3 * 3_600_000));
      const mid = destination(midLng, midLat, (hash(i + 4) - 0.5) * jitter, (hash(i + 5) - 0.5) * jitter);
      const midFrp = 6 + 64 * Math.sin(Math.PI * midSpatial) * (0.7 + 0.3 * hash(i + 6));
      spots.push({
        lng: mid[0],
        lat: mid[1],
        t: midT,
        frpMw: Math.round(midFrp * 10) / 10,
      });
    }
  }
  return spots.sort((a, b) => a.t - b.t);
}

const hotspotCache = new WeakMap<Incident, Hotspot[]>();

export function hotspotsCached(incident: Incident): Hotspot[] {
  let cached = hotspotCache.get(incident);
  if (!cached) {
    cached = hotspotsOf(incident);
    hotspotCache.set(incident, cached);
  }
  return cached;
}

export function currentFrp(incident: Incident, t: number): number | null {
  const spots = hotspotsCached(incident).filter((s) => s.t <= t);
  if (spots.length === 0) return null;
  const latest = spots[spots.length - 1].t;
  const recent = spots.filter((s) => latest - s.t < 18 * 3_600_000);
  return Math.max(...recent.map((s) => s.frpMw));
}

export interface IncidentEvent {
  id: string;
  t: number;
  label: "eventIgnition" | "eventPass" | "eventPeak" | "eventContained";
}

export function eventsFor(incident: Incident): IncidentEvent[] {
  const mid = incident.start + (incident.end - incident.start) * 0.5;
  return [
    { id: `${incident.id}-ignition`, t: incident.start, label: "eventIgnition" },
    { id: `${incident.id}-pass`, t: incident.start + 3 * 3_600_000, label: "eventPass" },
    { id: `${incident.id}-peak`, t: mid, label: "eventPeak" },
    { id: `${incident.id}-end`, t: incident.end, label: "eventContained" },
  ];
}

export function timeStatus(incident: Incident, t: number): "before" | "active" | "after" {
  if (t < incident.start) return "before";
  if (t > incident.end) return "after";
  return "active";
}

export function graphicAt(incident: Incident, t: number, dimmed: boolean): FrameGraphic | null {
  if (t < incident.start) return null;
  const u = Math.min(1, (t - incident.start) / (incident.end - incident.start));
  const spatial = timeStatus(incident, t) === "after" ? 1 : smoothstep(u);
  const geom = geometryAt(incident, spatial);
  const spots = hotspotsCached(incident).filter((s) => s.t <= t);
  return {
    id: incident.id,
    ring: geom.ring,
    path: geom.slice.line,
    front: timeStatus(incident, t) === "active" ? geom.front : [],
    hotspots: spots.map((s) => ({ lng: s.lng, lat: s.lat, frpMw: s.frpMw })),
    dimmed,
  };
}

export function aggregateSeries(
  incidents: Incident[],
  start: number,
  end: number,
  steps = 72,
): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = start + ((end - start) * i) / steps;
    let area = 0;
    let ros = 0;
    let elev = 0;
    let n = 0;
    for (const incident of incidents) {
      if (t < incident.start) continue;
      const v = valueAt(seriesOf(incident), Math.min(t, incident.end));
      area += v.areaHa;
      if (t <= incident.end) {
        ros += v.rosMPerH;
        elev += v.elevM;
        n += 1;
      }
    }
    out.push({ t, areaHa: area, rosMPerH: ros, elevM: n ? elev / n : 0 });
  }
  return out;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
