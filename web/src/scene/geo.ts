/** Local metres around central Vietnam. Y is up, Z points south. */
const ORIGIN_LON = 107.8;
const ORIGIN_LAT = 16;

const EARTH = 20037508.34;

export const DEM_WEST = 102;
export const DEM_EAST = 117.5;
export const DEM_SOUTH = 6.5;
export const DEM_NORTH = 23.5;

export function mercatorX(lon: number): number {
  return (lon * EARTH) / 180;
}

export function mercatorY(lat: number): number {
  const clamped = Math.max(-85, Math.min(85, lat));
  return Math.log(Math.tan(((90 + clamped) * Math.PI) / 360)) * (EARTH / Math.PI);
}

const ORIGIN_X = mercatorX(ORIGIN_LON);
const ORIGIN_Y = mercatorY(ORIGIN_LAT);

export function project(lon: number, lat: number, elev = 0): { x: number; y: number; z: number } {
  return { x: mercatorX(lon) - ORIGIN_X, y: elev, z: -(mercatorY(lat) - ORIGIN_Y) };
}

export function unproject(x: number, z: number): { lon: number; lat: number } {
  const lon = ((x + ORIGIN_X) / EARTH) * 180;
  const mercNorth = -z + ORIGIN_Y;
  const lat = (Math.atan(Math.sinh(mercNorth / (EARTH / Math.PI))) * 180) / Math.PI;
  return { lon, lat };
}

export function tileXY(lon: number, lat: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return { x: clampTile(x, n), y: clampTile(y, n) };
}

function clampTile(value: number, n: number): number {
  return Math.min(n - 1, Math.max(0, value));
}

function latFromTile(y: number, n: number): number {
  const merc = Math.PI - (2 * Math.PI * y) / n;
  return (Math.atan(Math.sinh(merc)) * 180) / Math.PI;
}

export function tileBounds(
  x: number,
  y: number,
  zoom: number,
): { west: number; east: number; north: number; south: number } {
  const n = 2 ** zoom;
  return {
    west: (x / n) * 360 - 180,
    east: ((x + 1) / n) * 360 - 180,
    north: latFromTile(y, n),
    south: latFromTile(y + 1, n),
  };
}

/** Mapzen Terrarium: height in metres from an RGB pixel. */
export function terrariumHeight(red: number, green: number, blue: number): number {
  return red * 256 + green + blue / 256 - 32768;
}

export function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i]?.[0] ?? 0;
    const yi = ring[i]?.[1] ?? 0;
    const xj = ring[j]?.[0] ?? 0;
    const yj = ring[j]?.[1] ?? 0;
    const crosses = yi > lat !== yj > lat;
    const xCross = ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (crosses && lon < xCross) inside = !inside;
  }
  return inside;
}

export function tileUrl(template: string, z: number, x: number, y: number): string {
  return template.replaceAll("{z}", String(z)).replaceAll("{x}", String(x)).replaceAll("{y}", String(y));
}
