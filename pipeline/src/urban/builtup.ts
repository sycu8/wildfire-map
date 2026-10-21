import { haversineKm } from "../cluster/geo.ts";
import { BUILTUP_MIN_DISTANCE_KM } from "../config.ts";
import grid from "./builtup-grid.json";

/**
 * Precomputed OpenStreetMap built-up points. A firms ingest checks one
 * detection against the 0.1° cells around it, not against every point.
 * Regenerating the file is `python3 scripts/build-builtup-grid.py`.
 */
const CELL_DEG = grid.cell_deg;
const cells = new Map<string, readonly (readonly [number, number])[]>();
for (const [key, points] of Object.entries(grid.cells)) {
  const stored: (readonly [number, number])[] = [];
  for (const pair of points) {
    const lat = pair[0];
    const lon = pair[1];
    if (lat == null || lon == null) continue;
    stored.push([lat / 1000, lon / 1000]);
  }
  cells.set(key, stored);
}

export const BUILTUP_GRID_POINTS = grid.points;
export const BUILTUP_GRID_COUNTS: Readonly<Record<string, number>> = grid.counts;

/** True when a built-up point is strictly closer than `km`. Exactly `km` stays outside. */
export function withinBuiltUp(lat: number, lon: number, km = BUILTUP_MIN_DISTANCE_KM): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !(km > 0)) return false;
  const latCell = Math.floor(lat / CELL_DEG);
  const lonCell = Math.floor(lon / CELL_DEG);
  // 0.1° of longitude is about 10 km at 23°N. One extra cell covers the diagonal.
  const reach = Math.max(1, Math.ceil(km / (CELL_DEG * 90)));
  for (let dLat = -reach; dLat <= reach; dLat += 1) {
    for (let dLon = -reach; dLon <= reach; dLon += 1) {
      const list = cells.get(`${latCell + dLat}:${lonCell + dLon}`);
      if (!list) continue;
      for (const [plat, plon] of list) {
        if (haversineKm(lat, lon, plat, plon) < km) return true;
      }
    }
  }
  return false;
}
