import { latE4, lonE4 } from "../ids.ts";

/** The slice of a GeoTIFF image this sampler reads. Tests pass a fake. */
export interface ClassImage {
  getOrigin(): number[];
  getResolution(): number[];
  getWidth(): number;
  getHeight(): number;
  readRasters(args: {
    window: [number, number, number, number];
  }): Promise<ArrayLike<ArrayLike<number>> | ArrayLike<number>[]>;
}

/**
 * Read class codes for these points from one north-up WorldCover image.
 * The key is the detection dedup grid (`latE4:lonE4`). 0 and a miss are null.
 * Windows are 1024 px so a tile is not loaded whole.
 */
export async function sampleImageClasses(
  image: ClassImage,
  points: readonly { lat: number; lon: number }[],
  windowPx = 1024,
): Promise<Map<string, number | null>> {
  const classes = new Map<string, number | null>();
  const origin = image.getOrigin();
  const resolution = image.getResolution();
  const originWest = origin[0] ?? 0;
  const originNorth = origin[1] ?? 0;
  const pixelX = Math.abs(resolution[0] ?? 1 / 12_000);
  const pixelY = Math.abs(resolution[1] ?? 1 / 12_000);
  const width = image.getWidth();
  const height = image.getHeight();
  const groups = new Map<string, { col0: number; row0: number; points: Located[] }>();
  for (const point of points) {
    const key = coordKey(point.lat, point.lon);
    const col = Math.floor((point.lon - originWest) / pixelX);
    const row = Math.floor((originNorth - point.lat) / pixelY);
    if (col < 0 || row < 0 || col >= width || row >= height) {
      classes.set(key, null);
      continue;
    }
    const col0 = Math.floor(col / windowPx) * windowPx;
    const row0 = Math.floor(row / windowPx) * windowPx;
    const groupKey = `${col0}:${row0}`;
    const located = { key, col, row };
    const group = groups.get(groupKey);
    if (group) group.points.push(located);
    else groups.set(groupKey, { col0, row0, points: [located] });
  }
  for (const group of groups.values()) {
    const col1 = Math.min(width, group.col0 + windowPx);
    const row1 = Math.min(height, group.row0 + windowPx);
    const rasters = await image.readRasters({ window: [group.col0, group.row0, col1, row1] });
    const raster = rasters[0];
    const span = col1 - group.col0;
    for (const point of group.points) {
      const offset = (point.row - group.row0) * span + (point.col - group.col0);
      const value = Number(raster?.[offset]);
      if (!Number.isFinite(value) || value === 0) classes.set(point.key, null);
      else classes.set(point.key, value);
    }
  }
  return classes;
}

interface Located {
  key: string;
  col: number;
  row: number;
}

export function coordKey(lat: number, lon: number): string {
  return `${latE4(lat)}:${lonE4(lon)}`;
}

/** WorldCover is a 10 m grid. 400 m is 40 pixels. */
export const WORLDCOVER_METRES_PER_PIXEL = 10;

/**
 * Metres from the point to the nearest pixel of `klass` inside `radiusM`.
 * Null when none of those pixels fall in the circle. One window per point:
 * a firms run is a few hundred rows, not the national archive.
 * The search steps two pixels (20 m).
 */
export async function nearestClassMetres(
  image: ClassImage,
  points: readonly { lat: number; lon: number }[],
  klass: number,
  radiusM: number,
): Promise<Map<string, number | null>> {
  const found = new Map<string, number | null>();
  const origin = image.getOrigin();
  const resolution = image.getResolution();
  const originWest = origin[0] ?? 0;
  const originNorth = origin[1] ?? 0;
  const pixelX = Math.abs(resolution[0] ?? 1 / 12_000);
  const pixelY = Math.abs(resolution[1] ?? 1 / 12_000);
  const width = image.getWidth();
  const height = image.getHeight();
  const radiusPx = Math.max(1, Math.round(radiusM / WORLDCOVER_METRES_PER_PIXEL));
  const step = 2;
  const offsets: { dx: number; dy: number; metres: number }[] = [];
  for (let dy = -radiusPx; dy <= radiusPx; dy += step) {
    for (let dx = -radiusPx; dx <= radiusPx; dx += step) {
      const metres = Math.hypot(dx, dy) * WORLDCOVER_METRES_PER_PIXEL;
      if (metres <= radiusM) offsets.push({ dx, dy, metres });
    }
  }
  offsets.sort((a, b) => a.metres - b.metres);
  for (const point of points) {
    const key = coordKey(point.lat, point.lon);
    const col = Math.floor((point.lon - originWest) / pixelX);
    const row = Math.floor((originNorth - point.lat) / pixelY);
    if (col < 0 || row < 0 || col >= width || row >= height) {
      found.set(key, null);
      continue;
    }
    const col0 = Math.max(0, col - radiusPx);
    const row0 = Math.max(0, row - radiusPx);
    const col1 = Math.min(width, col + radiusPx + 1);
    const row1 = Math.min(height, row + radiusPx + 1);
    const rasters = await image.readRasters({ window: [col0, row0, col1, row1] });
    const raster = rasters[0];
    const span = col1 - col0;
    let nearest: number | null = null;
    for (const offset of offsets) {
      const x = col + offset.dx;
      const y = row + offset.dy;
      if (x < col0 || y < row0 || x >= col1 || y >= row1) continue;
      const value = Number(raster?.[(y - row0) * span + (x - col0)]);
      if (value === klass) {
        nearest = offset.metres;
        break;
      }
    }
    found.set(key, nearest);
  }
  return found;
}

export interface UrbanSample {
  klass: number | null;
  /** Metres to the nearest class-50 pixel inside the radius. Null when none. */
  metres: number | null;
}

/**
 * One window read per group of points. Returns the pixel class and the
 * distance to class 50, out to `radiusM`. The national archive uses this.
 * The search samples every 20 m, so a reported distance can sit about 15 m
 * farther than the true pixel.
 */
export async function sampleClassesAndUrban(
  image: ClassImage,
  points: readonly { lat: number; lon: number }[],
  radiusM: number,
  windowPx = 1024,
  forestOnly = true,
): Promise<Map<string, UrbanSample>> {
  const samples = new Map<string, UrbanSample>();
  const origin = image.getOrigin();
  const resolution = image.getResolution();
  const originWest = origin[0] ?? 0;
  const originNorth = origin[1] ?? 0;
  const pixelX = Math.abs(resolution[0] ?? 1 / 12_000);
  const pixelY = Math.abs(resolution[1] ?? 1 / 12_000);
  const width = image.getWidth();
  const height = image.getHeight();
  const radiusPx = Math.max(1, Math.round(radiusM / WORLDCOVER_METRES_PER_PIXEL));
  const groups = new Map<string, { col0: number; row0: number; points: Located[] }>();
  for (const point of points) {
    const key = coordKey(point.lat, point.lon);
    const col = Math.floor((point.lon - originWest) / pixelX);
    const row = Math.floor((originNorth - point.lat) / pixelY);
    if (col < 0 || row < 0 || col >= width || row >= height) {
      samples.set(key, { klass: null, metres: null });
      continue;
    }
    const col0 = Math.floor(col / windowPx) * windowPx;
    const row0 = Math.floor(row / windowPx) * windowPx;
    const group = groups.get(`${col0}:${row0}`);
    const located = { key, col, row };
    if (group) group.points.push(located);
    else groups.set(`${col0}:${row0}`, { col0, row0, points: [located] });
  }
  for (const group of groups.values()) {
    const col0 = Math.max(0, group.col0 - radiusPx);
    const row0 = Math.max(0, group.row0 - radiusPx);
    const col1 = Math.min(width, group.col0 + windowPx + radiusPx);
    const row1 = Math.min(height, group.row0 + windowPx + radiusPx);
    const rasters = await image.readRasters({ window: [col0, row0, col1, row1] });
    const raster = rasters[0];
    const span = col1 - col0;
    const forest: Located[] = [];
    for (const point of group.points) {
      const value = Number(raster?.[(point.row - row0) * span + (point.col - col0)]);
      const klass = Number.isFinite(value) && value !== 0 ? value : null;
      samples.set(point.key, { klass, metres: null });
      if (!forestOnly || klass === 10 || klass === 95) forest.push(point);
    }
    if (forest.length === 0 || !raster) continue;
    const urbanCol: number[] = [];
    const urbanRow: number[] = [];
    const rows = row1 - row0;
    for (let y = 0; y < rows; y += 2) {
      const base = y * span;
      for (let x = 0; x < span; x += 2) {
        if (Number(raster[base + x]) === 50) {
          urbanCol.push(col0 + x);
          urbanRow.push(row0 + y);
        }
      }
    }
    if (urbanCol.length === 0) continue;
    const bucket = 20;
    const buckets = new Map<string, number[]>();
    for (let index = 0; index < urbanCol.length; index += 1) {
      const key = `${Math.floor(urbanCol[index]! / bucket)}:${Math.floor(urbanRow[index]! / bucket)}`;
      const list = buckets.get(key);
      if (list) list.push(index);
      else buckets.set(key, [index]);
    }
    for (const point of forest) {
      let best = Number.POSITIVE_INFINITY;
      const bx0 = Math.floor((point.col - radiusPx) / bucket);
      const bx1 = Math.floor((point.col + radiusPx) / bucket);
      const by0 = Math.floor((point.row - radiusPx) / bucket);
      const by1 = Math.floor((point.row + radiusPx) / bucket);
      for (let by = by0; by <= by1; by += 1) {
        for (let bx = bx0; bx <= bx1; bx += 1) {
          const list = buckets.get(`${bx}:${by}`);
          if (!list) continue;
          for (const index of list) {
            const metres = Math.hypot(urbanCol[index]! - point.col, urbanRow[index]! - point.row) * WORLDCOVER_METRES_PER_PIXEL;
            if (metres < best) best = metres;
          }
        }
      }
      const current = samples.get(point.key);
      if (current && best <= radiusM) current.metres = Math.round(best);
    }
  }
  return samples;
}
