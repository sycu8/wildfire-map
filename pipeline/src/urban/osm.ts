import { haversineKm } from "../cluster/geo.ts";

/** A node is a center, not a parcel edge, so the radius is larger than a polygon buffer. */
export const OSM_RADIUS_M: Record<string, number> = {
  city: 800,
  town: 500,
  village: 400,
  residential: 400,
  industrial: 400,
  commercial: 400,
};

export interface OsmPlace {
  lat: number;
  lon: number;
  kind: string;
  name: string;
}

interface IndexedPlace extends OsmPlace {
  radius: number;
}

export interface OsmIndex {
  places: IndexedPlace[];
  cells: Map<string, number[]>;
}

const CELL = 0.05;

export function osmPlacesFromOverpass(body: unknown): OsmPlace[] {
  if (!body || typeof body !== "object") return [];
  const elements = (body as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) return [];
  const places: OsmPlace[] = [];
  for (const element of elements) {
    if (!element || typeof element !== "object") continue;
    const row = element as { lat?: unknown; lon?: unknown; center?: { lat?: unknown; lon?: unknown }; tags?: Record<string, string> };
    const lat = typeof row.lat === "number" ? row.lat : row.center?.lat;
    const lon = typeof row.lon === "number" ? row.lon : row.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;
    const tags = row.tags ?? {};
    const kind = tags.place && tags.place in OSM_RADIUS_M ? tags.place : tags.landuse && tags.landuse in OSM_RADIUS_M ? tags.landuse : "";
    if (!kind) continue;
    places.push({ lat, lon, kind, name: tags.name ?? "" });
  }
  return places;
}

export function buildOsmIndex(places: readonly OsmPlace[]): OsmIndex {
  const indexed: IndexedPlace[] = [];
  const cells = new Map<string, number[]>();
  for (const place of places) {
    const radius = OSM_RADIUS_M[place.kind];
    if (!radius) continue;
    const index = indexed.length;
    indexed.push({ ...place, radius });
    const key = cellKey(place.lat, place.lon);
    const list = cells.get(key);
    if (list) list.push(index);
    else cells.set(key, [index]);
  }
  return { places: indexed, cells };
}

/** Metres to the nearest OSM place whose own radius reaches this point. Null when none do. */
export function nearestOsmMetres(index: OsmIndex, lat: number, lon: number): number | null {
  let best: number | null = null;
  const latCell = Math.floor(lat / CELL);
  const lonCell = Math.floor(lon / CELL);
  for (let dLat = -1; dLat <= 1; dLat += 1) {
    for (let dLon = -1; dLon <= 1; dLon += 1) {
      const list = index.cells.get(`${latCell + dLat}:${lonCell + dLon}`);
      if (!list) continue;
      for (const id of list) {
        const place = index.places[id];
        if (!place) continue;
        const metres = haversineKm(lat, lon, place.lat, place.lon) * 1000;
        if (metres > place.radius) continue;
        if (best == null || metres < best) best = metres;
      }
    }
  }
  return best == null ? null : Math.round(best);
}

function cellKey(lat: number, lon: number): string {
  return `${Math.floor(lat / CELL)}:${Math.floor(lon / CELL)}`;
}
