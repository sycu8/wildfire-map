import { copy, type Lang } from "../i18n.ts";
import type { MapViewState } from "../map/adapter.ts";
import { pointInRing } from "./geo.ts";

type Geometry = { type: string; coordinates: unknown };

/** Province that contains this point, or the nearest outline within a degree and a half. */
export function provinceAt(collection: MapViewState["provinces"] | undefined, lon: number, lat: number): string {
  let nearest = "";
  let nearestDistance = 1.5;
  for (const feature of collection?.features ?? []) {
    const code = feature.properties.code;
    if (covers(feature.geometry, lon, lat)) return code;
    const distance = outlineDistance(feature.geometry, lon, lat);
    if (distance < nearestDistance) {
      nearest = code;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/** `time` is the detection time in ms. Heat bins have none, so their pills carry no time. */
export type CountedSpot = { lon: number; lat: number; count?: number; provinceCode: string; time?: number };

export type FirePill = { code: string; lon: number; lat: number; count: number; latest: number | null };

/** One pill per province, the busiest first. A second cluster in the same province is merged. */
export function provinceFirePills(spots: CountedSpot[], limit: number): FirePill[] {
  const groups = new Map<string, FirePill & { best: number }>();
  for (const spot of spots) {
    const code = spot.provinceCode.trim();
    if (!code) continue;
    const add = Math.max(0, Math.round(spot.count ?? 1));
    if (add <= 0) continue;
    const time = spot.time != null && Number.isFinite(spot.time) ? spot.time : null;
    const current = groups.get(code);
    if (!current) {
      groups.set(code, { code, lon: spot.lon, lat: spot.lat, count: add, latest: time, best: add });
      continue;
    }
    current.count += add;
    if (time != null && (current.latest == null || time > current.latest)) current.latest = time;
    if (add > current.best) {
      current.lon = spot.lon;
      current.lat = spot.lat;
      current.best = add;
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
    .slice(0, Math.max(0, limit))
    .map(({ code, lon, lat, count, latest }) => ({ code, lon, lat, count, latest }));
}

export function provinceLabel(collection: MapViewState["provinces"] | undefined, code: string, lang: "vi" | "en"): string {
  const feature = collection?.features.find((item) => item.properties.code === code);
  if (!feature) return "";
  return lang === "vi" ? feature.properties.name_vi : feature.properties.name_en;
}

/** Official island name. The short form is the map label on a phone. */
export function islandLabel(code: string, nameVi: string, lang: Lang): { short: string; full: string } | null {
  const key = code.trim().toLowerCase();
  const name = nameVi.trim();
  const kind = key === "hoang-sa" || key === "hs" || /hoàng sa/i.test(name) ? "hoang" : key === "truong-sa" || key === "ts" || /trường sa/i.test(name) ? "truong" : null;
  if (!kind) return null;
  const phrases = copy[lang];
  return kind === "hoang"
    ? { short: phrases.islandHoangShort, full: phrases.islandHoangFull }
    : { short: phrases.islandTruongShort, full: phrases.islandTruongFull };
}

/**
 * What the public sees on the map: the place, a rounded hotspot count, and how long ago the
 * newest one was seen, e.g. "Nghệ An · 4 điểm nhiệt · 3 giờ trước". No FRP, satellite or codes.
 */
export function hotspotLabel(input: { name: string; count: number; lang: "vi" | "en"; latest?: number | null; now?: number }): string {
  const count = roundedCount(input.count);
  const unit = input.lang === "vi" ? "điểm nhiệt" : count === 1 ? "hotspot" : "hotspots";
  const parts = [input.name.trim(), `${groupDigits(count, input.lang)} ${unit}`];
  if (input.latest != null && Number.isFinite(input.latest)) parts.push(timeAgo(input.latest, input.now ?? Date.now(), input.lang));
  return parts.filter(Boolean).join(" · ");
}

/** Exact under 100, then to two significant figures, so a large count reads as an estimate. */
export function roundedCount(value: number): number {
  const count = Math.max(1, Math.round(value));
  if (count < 100) return count;
  const step = 10 ** (Math.floor(Math.log10(count)) - 1);
  return Math.round(count / step) * step;
}

function groupDigits(value: number, lang: "vi" | "en"): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, lang === "vi" ? "." : ",");
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function timeAgo(time: number, now: number, lang: "vi" | "en"): string {
  const elapsed = now - time;
  if (elapsed < MINUTE) return lang === "vi" ? "vừa xong" : "just now";
  const [value, vi, en] =
    elapsed < HOUR
      ? [Math.floor(elapsed / MINUTE), "phút", "minute"]
      : elapsed < DAY
        ? [Math.floor(elapsed / HOUR), "giờ", "hour"]
        : elapsed < 30 * DAY
          ? [Math.floor(elapsed / DAY), "ngày", "day"]
          : elapsed < 365 * DAY
            ? [Math.floor(elapsed / (30 * DAY)), "tháng", "month"]
            : [Math.floor(elapsed / (365 * DAY)), "năm", "year"];
  return lang === "vi" ? `${value} ${vi} trước` : `${value} ${en}${value === 1 ? "" : "s"} ago`;
}

function covers(geometry: Geometry, lon: number, lat: number): boolean {
  if (geometry.type === "Polygon") return polygonCovers(geometry.coordinates as number[][][], lon, lat);
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as number[][][][]).some((polygon) => polygonCovers(polygon, lon, lat));
  }
  return false;
}

function polygonCovers(polygon: number[][][], lon: number, lat: number): boolean {
  const outer = polygon[0];
  if (!outer || !pointInRing(lon, lat, outer)) return false;
  return !polygon.slice(1).some((hole) => pointInRing(lon, lat, hole));
}

function outerRings(geometry: Geometry): number[][][] {
  if (geometry.type === "Polygon") {
    const ring = (geometry.coordinates as number[][][])[0];
    return ring ? [ring] : [];
  }
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as number[][][][]).flatMap((polygon) => (polygon[0] ? [polygon[0]] : []));
  }
  return [];
}

/** Distance to the nearest point on an outer ring, not to the ring's centroid. */
function outlineDistance(geometry: Geometry, lon: number, lat: number): number {
  let best = Infinity;
  for (const ring of outerRings(geometry)) {
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (!a || !b) continue;
      best = Math.min(best, segmentDistance(lon, lat, a[0] ?? 0, a[1] ?? 0, b[0] ?? 0, b[1] ?? 0));
    }
  }
  return best;
}

function segmentDistance(lon: number, lat: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  if (len === 0) return Math.hypot(lon - ax, lat - ay);
  const t = Math.max(0, Math.min(1, ((lon - ax) * dx + (lat - ay) * dy) / len));
  return Math.hypot(lon - (ax + t * dx), lat - (ay + t * dy));
}
