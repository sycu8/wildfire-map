import {
  WORLDCOVER_CROPLAND_CLASS,
  WORLDCOVER_FOREST_CLASSES,
  WORLDCOVER_MAP_VERSION,
  WORLDCOVER_PIXEL_DEG,
  WORLDCOVER_TILE_DEG,
} from "../config.ts";
import { latE4, lonE4 } from "../ids.ts";

/**
 * ESA WorldCover 10 m (CC BY 4.0), AWS open data `s3://esa-worldcover`.
 * Map used here: 2021 v200 COGs,
 * `s3://esa-worldcover/v200/2021/map/ESA_WorldCover_10m_2021_v200_{TILE}_Map.tif`.
 * Tiles are 3°×3°, named by the south-west corner (N15E108 covers 15–18°N, 108–111°E).
 * Pixel size is 1/12000 degree. Row 0 is the north edge of the tile.
 *
 * This is a 2021 map applied to every detection year. It is a land-cover label,
 * not a burn scar.
 */
export const WORLDCOVER_S3_BUCKET = "s3://esa-worldcover";

/** HTTPS for the same COGs. Range reads stay on the tiles that cover a point. */
export const WORLDCOVER_HTTP_BASE = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map";

export function worldcoverHttpUrl(tile: string): string {
  return `${WORLDCOVER_HTTP_BASE}/${worldcoverCogName(tile)}`;
}

const FOREST = new Set<number>(WORLDCOVER_FOREST_CLASSES);

export interface WorldcoverTile {
  id: string;
  west: number;
  south: number;
  east: number;
  north: number;
}

export function worldcoverTile(lat: number, lon: number): WorldcoverTile {
  const south = Math.floor(lat / WORLDCOVER_TILE_DEG) * WORLDCOVER_TILE_DEG;
  const west = Math.floor(lon / WORLDCOVER_TILE_DEG) * WORLDCOVER_TILE_DEG;
  return {
    id: tileId(south, west),
    west,
    south,
    east: west + WORLDCOVER_TILE_DEG,
    north: south + WORLDCOVER_TILE_DEG,
  };
}

export function worldcoverCogName(tile: string): string {
  return `ESA_WorldCover_10m_2021_v200_${tile}_Map.tif`;
}

export function worldcoverS3Key(tile: string): string {
  return `${WORLDCOVER_S3_BUCKET}/${WORLDCOVER_MAP_VERSION}/map/${worldcoverCogName(tile)}`;
}

/** Column and row inside a tile. A point on a pixel edge falls in the eastern or southern pixel. */
export function worldcoverPixel(
  lat: number,
  lon: number,
): { tile: WorldcoverTile; col: number; row: number } {
  const tile = worldcoverTile(lat, lon);
  const col = clampPixel(Math.floor((lon - tile.west) / WORLDCOVER_PIXEL_DEG));
  const row = clampPixel(Math.floor((tile.north - lat) / WORLDCOVER_PIXEL_DEG));
  return { tile, col, row };
}

function clampPixel(index: number): number {
  if (index < 0) return 0;
  if (index > 35_999) return 35_999;
  return index;
}

function tileId(south: number, west: number): string {
  const ns = south >= 0 ? `N${pad(south, 2)}` : `S${pad(Math.abs(south), 2)}`;
  const ew = west >= 0 ? `E${pad(west, 3)}` : `W${pad(Math.abs(west), 3)}`;
  return `${ns}${ew}`;
}

function pad(value: number, width: number): string {
  return String(Math.abs(Math.trunc(value))).padStart(width, "0");
}

export interface ClassRaster {
  west: number;
  north: number;
  pixel_deg: number;
  width: number;
  height: number;
  /** Row-major class codes. 0 means no data. */
  values: readonly number[];
}

/** Sample a north-up raster. Same edge rule as the WorldCover tiles. */
export function sampleClassRaster(lat: number, lon: number, raster: ClassRaster): number | null {
  const col = Math.floor((lon - raster.west) / raster.pixel_deg);
  const row = Math.floor((raster.north - lat) / raster.pixel_deg);
  if (col < 0 || row < 0 || col >= raster.width || row >= raster.height) return null;
  const value = raster.values[row * raster.width + col];
  if (value == null || value === 0) return null;
  return value;
}

export interface ClassSample {
  lat: number;
  lon: number;
  class: number;
}

/** Exact match on the detection dedup grid (1e-4°). */
export function sampleClassLookup(lat: number, lon: number, samples: readonly ClassSample[]): number | null {
  const key = `${latE4(lat)}:${lonE4(lon)}`;
  for (const sample of samples) {
    if (`${latE4(sample.lat)}:${lonE4(sample.lon)}` === key) return sample.class;
  }
  return null;
}

export interface LandcoverSummary {
  forest_fraction: number | null;
  dominant_landcover: number | null;
  /** 1 when class 40 is the dominant class or at least half the sampled pixels. Null when nothing was sampled. */
  cropland_burn: number | null;
  sampled: number;
}

/**
 * Majority class over the sampled detections. Ties go to the lower class code.
 * Forest is WorldCover 10 (tree cover) and 95 (mangroves).
 * Cropland burns are class 40 so the map can separate them from forest fires.
 */
export function summarizeLandcover(classes: readonly (number | null)[]): LandcoverSummary {
  const counts = new Map<number, number>();
  let forest = 0;
  let sampled = 0;
  for (const value of classes) {
    if (value == null) continue;
    sampled++;
    counts.set(value, (counts.get(value) ?? 0) + 1);
    if (FOREST.has(value)) forest++;
  }
  if (sampled === 0) {
    return { forest_fraction: null, dominant_landcover: null, cropland_burn: null, sampled: 0 };
  }
  let dominant = 0;
  let best = -1;
  for (const [klass, count] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
    if (count > best) {
      best = count;
      dominant = klass;
    }
  }
  const cropland = counts.get(WORLDCOVER_CROPLAND_CLASS) ?? 0;
  const croplandBurn = dominant === WORLDCOVER_CROPLAND_CLASS || cropland / sampled >= 0.5 ? 1 : 0;
  return {
    forest_fraction: forest / sampled,
    dominant_landcover: dominant,
    cropland_burn: croplandBurn,
    sampled,
  };
}
