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

export function provinceLabel(collection: MapViewState["provinces"] | undefined, code: string, lang: "vi" | "en"): string {
  const feature = collection?.features.find((item) => item.properties.code === code);
  if (!feature) return "";
  return lang === "vi" ? feature.properties.name_vi : feature.properties.name_en;
}

/** A raw fire keeps the heat reading. A year cell uses a fire count, not the heat sum. */
export function hotspotLabel(input: {
  year: boolean;
  name: string;
  heat: number;
  count: number;
  lang: "vi" | "en";
}): string {
  const name = input.name.trim();
  if (input.year) {
    const count = Math.max(1, Math.round(input.count));
    const unit = input.lang === "vi" ? "điểm" : count === 1 ? "point" : "points";
    const value = `${count} ${unit}`;
    return name ? `${name} · ${value}` : value;
  }
  const unit = input.lang === "vi" ? "độ nóng" : "heat";
  const heat = input.heat > 0 ? `${Math.round(input.heat)} ${unit}` : "";
  if (name && heat) return `${name} · ${heat}`;
  return name || heat;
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

function outlineDistance(geometry: Geometry, lon: number, lat: number): number {
  const rings =
    geometry.type === "Polygon"
      ? ((geometry.coordinates as number[][][])[0] ? [((geometry.coordinates as number[][][])[0])] : [])
      : geometry.type === "MultiPolygon"
        ? (geometry.coordinates as number[][][][]).map((polygon) => polygon[0]).filter((ring) => ring)
        : [];
  let best = Infinity;
  for (const ring of rings) {
    if (!ring) continue;
    let slon = 0;
    let slat = 0;
    for (const pair of ring) {
      slon += pair[0] ?? 0;
      slat += pair[1] ?? 0;
    }
    const n = Math.max(1, ring.length);
    best = Math.min(best, Math.hypot(lon - slon / n, lat - slat / n));
  }
  return best;
}
