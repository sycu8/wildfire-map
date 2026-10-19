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
