/**
 * Nearby communes, settlements, and roads from the bundled OSM context tiles.
 *
 * `basemap/build_osm_context.py` writes `web/public/osm/v1/{lat}_{lon}.json` from a
 * Geofabrik Vietnam extract. The Worker reads them through the static-assets binding,
 * so a lookup never calls a third-party OSM server. © OpenStreetMap contributors, ODbL.
 */

export const OSM_ATTRIBUTION = "© OpenStreetMap contributors, ODbL 1.0 (bundled extract of geofabrik.de vietnam-latest)";
export const OSM_TILE_PATH = "/osm/v1";

export type OsmPlace = [lon: number, lat: number, kind: string, name: string];
export type OsmCommune = [id: string, name: string, rings: number[][]];
export type OsmRoad = [kind: string, ref: string, name: string, lines: number[][]];

export interface OsmTile {
  places: OsmPlace[];
  communes: OsmCommune[];
  roads: OsmRoad[];
}

export interface OsmTiles {
  tile(key: string): Promise<OsmTile | null>;
}

export interface AssetFetch {
  fetch(request: Request): Promise<Response>;
}

/** Tiles from the site's static assets. A missing or bad tile is null, not an error. */
export function assetOsmTiles(assets: AssetFetch, origin = "https://assets.invalid"): OsmTiles {
  return {
    async tile(key) {
      try {
        const response = await assets.fetch(new Request(`${origin}${OSM_TILE_PATH}/${key}.json`));
        if (!response.ok) return null;
        const type = response.headers.get("content-type") ?? "";
        if (type.includes("text/html")) return null;
        return parseOsmTile(await response.json());
      } catch {
        return null;
      }
    },
  };
}

export function parseOsmTile(value: unknown): OsmTile | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (row.v !== 1 || !Array.isArray(row.places) || !Array.isArray(row.communes) || !Array.isArray(row.roads)) return null;
  return { places: row.places as OsmPlace[], communes: row.communes as OsmCommune[], roads: row.roads as OsmRoad[] };
}

export type LonLat = { lon: number; lat: number };

export type ImpactPlace = { name: string; kind: string; distance_km: number; bearing_deg: number; in_path: boolean; lat: number; lon: number };
export type ImpactCommune = { name: string; distance_km: number; contains_origin: boolean; in_path: boolean };
export type ImpactRoad = { ref: string; name: string; kind: string; distance_km: number; in_path: boolean };

export type Impact = {
  status: "ok" | "unavailable";
  radius_km: number;
  origin_commune: string | null;
  communes: ImpactCommune[];
  settlements: ImpactPlace[];
  roads: ImpactRoad[];
  tiles: string[];
  attribution: string;
};

const KM_PER_DEG_LAT = 110.574;

/** Equirectangular kilometres around one origin. Fine for a box under 30 km. */
export function localFrame(origin: LonLat): { toKm: (lon: number, lat: number) => [number, number] } {
  const kx = 111.32 * Math.cos((origin.lat * Math.PI) / 180);
  return { toKm: (lon, lat) => [(lon - origin.lon) * kx, (lat - origin.lat) * KM_PER_DEG_LAT] };
}

export function decodeLine(delta: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < delta.length; i += 2) {
    x += delta[i];
    y += delta[i + 1];
    out.push([x / 1e4, y / 1e4]);
  }
  return out;
}

export function tileKeysAround(center: LonLat, radiusKm: number): string[] {
  const dLat = radiusKm / KM_PER_DEG_LAT;
  const dLon = radiusKm / (111.32 * Math.cos((center.lat * Math.PI) / 180));
  const keys: string[] = [];
  for (let lat = Math.floor(center.lat - dLat); lat <= Math.floor(center.lat + dLat); lat += 1) {
    for (let lon = Math.floor(center.lon - dLon); lon <= Math.floor(center.lon + dLon); lon += 1) keys.push(`${lat}_${lon}`);
  }
  return keys;
}

function inRing(x: number, y: number, ring: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
  }
  return inside;
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const norm = dx * dx + dy * dy;
  const t = norm === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / norm));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function lineDistance(px: number, py: number, line: readonly [number, number][]): number {
  if (line.length === 1) return Math.hypot(px - line[0][0], py - line[0][1]);
  let best = Infinity;
  for (let i = 1; i < line.length; i += 1) {
    best = Math.min(best, segmentDistance(px, py, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]));
  }
  return best;
}

function bearing(dx: number, dy: number): number {
  return Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Points along a closed ring, every `stepKm` or so, in km. */
function densify(ring: readonly [number, number][], stepKm: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i < ring.length; i += 1) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / stepKm));
    for (let s = 0; s < steps; s += 1) out.push([ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps]);
  }
  return out;
}

/**
 * What lies near the fire and inside the projected spread ring.
 * `ring` is the spread estimate as [lon, lat]; null when there is no estimate.
 * "In path" means inside that ring, or within 300 m of its edge.
 */
export async function osmImpact(tiles: OsmTiles | null, origin: LonLat, ring: readonly [number, number][] | null, radiusKm: number): Promise<Impact> {
  const empty: Impact = {
    status: "unavailable",
    radius_km: radiusKm,
    origin_commune: null,
    communes: [],
    settlements: [],
    roads: [],
    tiles: [],
    attribution: OSM_ATTRIBUTION,
  };
  if (!tiles) return empty;
  const keys = tileKeysAround(origin, radiusKm);
  const loaded = (await Promise.all(keys.map(async (key) => [key, await tiles.tile(key)] as const))).filter(
    (entry): entry is readonly [string, OsmTile] => entry[1] != null,
  );
  if (loaded.length === 0) return { ...empty, tiles: keys };
  const frame = localFrame(origin);
  const ringKm = ring ? ring.map(([lon, lat]) => frame.toKm(lon, lat)) : null;
  const edge = ringKm ? densify(ringKm, 0.25) : [];
  const inPath = (x: number, y: number): boolean => {
    if (!ringKm) return false;
    if (inRing(x, y, ringKm)) return true;
    return lineDistance(x, y, ringKm) <= 0.3;
  };

  const settlements: ImpactPlace[] = [];
  const communes = new Map<string, ImpactCommune>();
  const roads = new Map<string, ImpactRoad>();
  let originCommune: string | null = null;
  for (const [, tile] of loaded) {
    for (const [lon, lat, kind, name] of tile.places) {
      const [x, y] = frame.toKm(lon, lat);
      const distance = Math.hypot(x, y);
      if (distance > radiusKm || !name) continue;
      settlements.push({ name, kind, distance_km: round1(distance), bearing_deg: bearing(x, y), in_path: inPath(x, y), lat, lon });
    }
    for (const [id, name, rings] of tile.communes) {
      if (communes.has(id)) continue;
      const kmRings = rings.map((delta) => decodeLine(delta).map(([lon, lat]) => frame.toKm(lon, lat)));
      const contains = kmRings.some((r) => inRing(0, 0, r));
      const distance = contains ? 0 : Math.min(...kmRings.map((r) => lineDistance(0, 0, r)));
      if (distance > radiusKm) continue;
      const hit = edge.some(([x, y]) => kmRings.some((r) => inRing(x, y, r)));
      if (contains && !originCommune) originCommune = name;
      // Without a projected area nothing is "in the path", not even the origin commune.
      communes.set(id, { name, distance_km: round1(distance), contains_origin: contains, in_path: ringKm != null && (contains || hit) });
    }
    for (const [kind, ref, name, lines] of tile.roads) {
      const key = `${kind}|${ref}|${name}`;
      const kmLines = lines.map((delta) => decodeLine(delta).map(([lon, lat]) => frame.toKm(lon, lat)));
      const distance = Math.min(...kmLines.map((line) => lineDistance(0, 0, line)));
      if (distance > radiusKm) continue;
      const crosses =
        ringKm != null &&
        (kmLines.some((line) => line.some(([x, y]) => inPath(x, y))) || edge.some(([x, y]) => kmLines.some((line) => lineDistance(x, y, line) <= 0.3)));
      const prev = roads.get(key);
      if (!prev || distance < prev.distance_km) {
        roads.set(key, { ref, name, kind, distance_km: round1(distance), in_path: crosses || Boolean(prev?.in_path) });
      } else if (crosses) prev.in_path = true;
    }
  }
  const rank = (a: { in_path: boolean; distance_km: number }, b: { in_path: boolean; distance_km: number }) =>
    Number(b.in_path) - Number(a.in_path) || a.distance_km - b.distance_km;
  return {
    status: "ok",
    radius_km: radiusKm,
    origin_commune: originCommune,
    communes: [...communes.values()].sort((a, b) => Number(b.contains_origin) - Number(a.contains_origin) || rank(a, b)).slice(0, 5),
    settlements: dedupeByName(settlements.sort(rank)).slice(0, 8),
    roads: [...roads.values()].sort(rank).slice(0, 5),
    tiles: loaded.map(([key]) => key),
    attribution: OSM_ATTRIBUTION,
  };
}

function dedupeByName(places: ImpactPlace[]): ImpactPlace[] {
  const seen = new Set<string>();
  return places.filter((place) => {
    const key = place.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
