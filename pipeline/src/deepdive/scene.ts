import { DEM_ATTRIBUTION, WORLDCOVER_ATTRIBUTION } from "../config.ts";
import { worldcoverHttpUrl, worldcoverTile } from "../worldcover/sample.ts";

/**
 * Elevation and land-cover grids for the local 3D scene of one fire.
 *
 * Elevation: Copernicus DEM GLO-30 COGs (AWS open data, `copernicus-dem-30m`), read from
 * the overview nearest the grid spacing. Land cover: ESA WorldCover 2021 v200 COGs, also
 * from an overview. Both are HTTP range reads; no tile is downloaded whole.
 */

export const COP_DEM_BASE = "https://copernicus-dem-30m.s3.amazonaws.com";
/** Vertices per side of the elevation grid. 161 over 16 km is a 100 m mesh. */
export const DEM_GRID = 161;
/** Cells per side of the land-cover grid. */
export const COVER_GRID = 128;

export interface GridImage {
  getWidth(): number;
  getHeight(): number;
  readRasters(args: { window: [number, number, number, number] }): Promise<ArrayLike<ArrayLike<number>> | ArrayLike<number>[]>;
}

export interface RemoteTiff {
  getImageCount(): Promise<number>;
  getImage(index?: number): Promise<GridImage>;
}

export type OpenTiff = (url: string) => Promise<RemoteTiff>;

export type Bbox = [west: number, south: number, east: number, north: number];

export type DemGrid = {
  source: "copernicus_dem_glo30";
  cols: number;
  rows: number;
  /** Metres. */
  min: number;
  max: number;
  /** Little-endian int16 metres, row 0 at the north edge, base64. */
  encoding: "int16le-base64";
  data: string;
  level: number;
};

export type CoverGrid = {
  source: "esa_worldcover_2021_v200";
  cols: number;
  rows: number;
  /** One WorldCover class code per cell, row 0 at the north edge, base64. */
  encoding: "uint8-base64";
  data: string;
  classes: Record<string, number>;
  level: number;
};

export type SceneGrids = {
  id: string;
  bbox: Bbox;
  dem: DemGrid | null;
  landcover: CoverGrid | null;
  attribution: string[];
};

function pad(value: number, width: number): string {
  return String(Math.abs(Math.trunc(value))).padStart(width, "0");
}

export function copDemName(lat: number, lon: number): string {
  const south = Math.floor(lat);
  const west = Math.floor(lon);
  const ns = south >= 0 ? `N${pad(south, 2)}` : `S${pad(south, 2)}`;
  const ew = west >= 0 ? `E${pad(west, 3)}` : `W${pad(west, 3)}`;
  return `Copernicus_DSM_COG_10_${ns}_00_${ew}_00_DEM`;
}

export function copDemUrl(lat: number, lon: number): string {
  const name = copDemName(lat, lon);
  return `${COP_DEM_BASE}/${name}/${name}.tif`;
}

type TileSpec = { url: string; west: number; north: number; spanDeg: number };

type Sample = { index: number; lat: number; lon: number };

/**
 * Nearest-pixel samples from the coarsest overview that is still finer than `targetDeg`.
 * Samples are grouped by COG so each file opens once and each group reads one window.
 */
export async function sampleTiles(
  open: OpenTiff,
  samples: readonly Sample[],
  tileFor: (lat: number, lon: number) => TileSpec,
  targetDeg: number,
  write: (index: number, value: number) => void,
): Promise<number> {
  const groups = new Map<string, { tile: TileSpec; samples: Sample[] }>();
  for (const sample of samples) {
    const tile = tileFor(sample.lat, sample.lon);
    const group = groups.get(tile.url);
    if (group) group.samples.push(sample);
    else groups.set(tile.url, { tile, samples: [sample] });
  }
  let level = 0;
  for (const { tile, samples: group } of groups.values()) {
    const tiff = await open(tile.url);
    const count = Math.max(1, await tiff.getImageCount());
    let image = await tiff.getImage(0);
    level = 0;
    for (let k = count - 1; k > 0; k -= 1) {
      const candidate = await tiff.getImage(k);
      if (tile.spanDeg / candidate.getWidth() <= targetDeg) {
        image = candidate;
        level = k;
        break;
      }
    }
    const width = image.getWidth();
    const height = image.getHeight();
    const pxX = tile.spanDeg / width;
    const pxY = tile.spanDeg / height;
    const cells = group.map((sample) => ({
      index: sample.index,
      col: Math.min(width - 1, Math.max(0, Math.floor((sample.lon - tile.west) / pxX))),
      row: Math.min(height - 1, Math.max(0, Math.floor((tile.north - sample.lat) / pxY))),
    }));
    const col0 = Math.min(...cells.map((cell) => cell.col));
    const row0 = Math.min(...cells.map((cell) => cell.row));
    const col1 = Math.max(...cells.map((cell) => cell.col)) + 1;
    const row1 = Math.max(...cells.map((cell) => cell.row)) + 1;
    const rasters = await image.readRasters({ window: [col0, row0, col1, row1] });
    const band = rasters[0];
    const span = col1 - col0;
    for (const cell of cells) write(cell.index, Number(band?.[(cell.row - row0) * span + (cell.col - col0)]));
  }
  return level;
}

/** Vertex grid: the first and last samples sit on the box edges. */
function vertexSamples(bbox: Bbox, size: number): Sample[] {
  const [west, south, east, north] = bbox;
  const samples: Sample[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      samples.push({ index: row * size + col, lon: west + ((east - west) * col) / (size - 1), lat: north - ((north - south) * row) / (size - 1) });
    }
  }
  return samples;
}

/** Cell grid: samples sit at cell centres. */
function cellSamples(bbox: Bbox, size: number): Sample[] {
  const [west, south, east, north] = bbox;
  const samples: Sample[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      samples.push({ index: row * size + col, lon: west + ((east - west) * (col + 0.5)) / size, lat: north - ((north - south) * (row + 0.5)) / size });
    }
  }
  return samples;
}

export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export async function demGrid(open: OpenTiff, bbox: Bbox, size = DEM_GRID): Promise<DemGrid> {
  const heights = new Int16Array(size * size);
  const target = (bbox[3] - bbox[1]) / (size - 1);
  const level = await sampleTiles(
    open,
    vertexSamples(bbox, size),
    (lat, lon) => ({ url: copDemUrl(lat, lon), west: Math.floor(lon), north: Math.floor(lat) + 1, spanDeg: 1 }),
    target,
    (index, value) => {
      heights[index] = Number.isFinite(value) && value > -500 && value < 9000 ? Math.round(value) : 0;
    },
  );
  let min = Infinity;
  let max = -Infinity;
  for (const value of heights) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const bytes = new Uint8Array(heights.length * 2);
  const view = new DataView(bytes.buffer);
  heights.forEach((value, index) => view.setInt16(index * 2, value, true));
  return { source: "copernicus_dem_glo30", cols: size, rows: size, min, max, encoding: "int16le-base64", data: toBase64(bytes), level };
}

export async function coverGrid(open: OpenTiff, bbox: Bbox, size = COVER_GRID): Promise<CoverGrid> {
  const classes = new Uint8Array(size * size);
  const target = (bbox[3] - bbox[1]) / size;
  const level = await sampleTiles(
    open,
    cellSamples(bbox, size),
    (lat, lon) => {
      const tile = worldcoverTile(lat, lon);
      return { url: worldcoverHttpUrl(tile.id), west: tile.west, north: tile.north, spanDeg: tile.east - tile.west };
    },
    target,
    (index, value) => {
      classes[index] = Number.isFinite(value) && value > 0 && value < 255 ? value : 0;
    },
  );
  const counts: Record<string, number> = {};
  for (const value of classes) counts[String(value)] = (counts[String(value)] ?? 0) + 1;
  return { source: "esa_worldcover_2021_v200", cols: size, rows: size, encoding: "uint8-base64", data: toBase64(classes), classes: counts, level };
}

/** Both grids. A failed read leaves that grid null; the scene falls back to tiles and noise. */
export async function sceneGrids(id: string, bbox: Bbox, open: OpenTiff, warn?: (what: string, error: unknown) => void): Promise<SceneGrids> {
  const [dem, landcover] = await Promise.all([
    demGrid(open, bbox).catch((error: unknown) => {
      warn?.("dem", error);
      return null;
    }),
    coverGrid(open, bbox).catch((error: unknown) => {
      warn?.("landcover", error);
      return null;
    }),
  ]);
  return {
    id,
    bbox,
    dem,
    landcover,
    attribution: [dem ? DEM_ATTRIBUTION : null, landcover ? WORLDCOVER_ATTRIBUTION : null].filter((line): line is string => Boolean(line)),
  };
}
