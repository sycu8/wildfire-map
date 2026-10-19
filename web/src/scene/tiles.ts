import * as THREE from "three";
import type { DemGrid } from "./dem.ts";
import { bakeRelief } from "./relief.ts";
import { tileUrl } from "./geo.ts";

/**
 * Close-range terrain after three-geo (https://github.com/w3reality/three-geo, MIT): elevation
 * decoded from RGB tiles, one mesh per Web Mercator tile, draped with that tile's imagery.
 * Imported on demand, the first time the camera is close enough for patches.
 */

export const DEM_TILE = 256;

/**
 * Metres, rows north to south. `null` once the server has answered 404: sea tiles are not
 * generated, and nothing is served before the tiles are uploaded, so the base surface stays.
 */
export type DemData = Float32Array | null;

/** `undefined` while a tile has not settled. */
export type DemLookup = (x: number, y: number) => DemData | undefined;

/** Patch sides with no neighbouring patch drawn, where the patch must meet the base surface. */
export type OpenEdges = {
  west: boolean;
  east: boolean;
  north: boolean;
  south: boolean;
  northWest: boolean;
  northEast: boolean;
  southWest: boolean;
  southEast: boolean;
};

export function decodeTerrarium(rgba: ArrayLike<number>, count: number): Float32Array {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    out[i] = (rgba[i * 4] ?? 0) * 256 + (rgba[i * 4 + 1] ?? 0) + (rgba[i * 4 + 2] ?? 0) / 256 - 32768;
  }
  return out;
}

/** Fractional global pixel at zoom `z`, pixel centres on integers. */
export function demPixel(lon: number, lat: number, z: number): { px: number; py: number } {
  const n = 2 ** z * DEM_TILE;
  const rad = (lat * Math.PI) / 180;
  return {
    px: ((lon + 180) / 360) * n - 0.5,
    py: ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n - 0.5,
  };
}

/**
 * Bilinear height across tile edges, so two patches sharing an edge agree. A neighbour that has
 * not settled, or has no data, is clamped into the home tile. Null while the home tile has none.
 */
export function demHeight(lookup: DemLookup, z: number, homeX: number, homeY: number, lon: number, lat: number): number | null {
  const home = lookup(homeX, homeY);
  if (!home) return null;
  const { px, py } = demPixel(lon, lat, z);
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const at = (gx: number, gy: number): number => {
    let tx = Math.floor(gx / DEM_TILE);
    let ty = Math.floor(gy / DEM_TILE);
    let tile = tx === homeX && ty === homeY ? home : lookup(tx, ty);
    if (!tile) {
      tx = homeX;
      ty = homeY;
      tile = home;
      gx = Math.min(homeX * DEM_TILE + DEM_TILE - 1, Math.max(homeX * DEM_TILE, gx));
      gy = Math.min(homeY * DEM_TILE + DEM_TILE - 1, Math.max(homeY * DEM_TILE, gy));
    }
    return tile[(gy - ty * DEM_TILE) * DEM_TILE + (gx - tx * DEM_TILE)] ?? 0;
  };
  const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return Math.max(0, top * (1 - fy) + bottom * fy);
}

function smoothstep(edge: number, x: number): number {
  const t = Math.min(1, Math.max(0, x / edge));
  return t * t * (3 - 2 * t);
}

/**
 * How much of the fine height to use at tile UV (u east, v south). 0 on an open side, so the
 * patch lands exactly on the base surface where the base takes over, and 1 inside.
 */
export function edgeWeight(u: number, v: number, open: OpenEdges, band = 0.12): number {
  let w = 1;
  if (open.west) w *= smoothstep(band, u);
  if (open.east) w *= smoothstep(band, 1 - u);
  if (open.north) w *= smoothstep(band, v);
  if (open.south) w *= smoothstep(band, 1 - v);
  if (open.northWest) w *= smoothstep(band, Math.max(u, v));
  if (open.northEast) w *= smoothstep(band, Math.max(1 - u, v));
  if (open.southWest) w *= smoothstep(band, Math.max(u, 1 - v));
  if (open.southEast) w *= smoothstep(band, Math.max(1 - u, 1 - v));
  return w;
}

export function sameEdges(a: OpenEdges | null, b: OpenEdges): boolean {
  if (!a) return false;
  return (Object.keys(b) as (keyof OpenEdges)[]).every((key) => a[key] === b[key]);
}

/**
 * Relief texture for one patch from its own elevation, one texel per DEM pixel, with a pixel
 * of the neighbours around it so the shading does not seam at tile edges.
 */
export function patchRelief(
  lookup: DemLookup,
  z: number,
  x: number,
  y: number,
  bounds: { west: number; east: number; north: number; south: number },
): THREE.DataTexture | null {
  if (!lookup(x, y)) return null;
  const size = DEM_TILE + 2;
  const meters = new Int16Array(size * size);
  const n = 2 ** z * DEM_TILE;
  for (let r = 0; r < size; r += 1) {
    const gy = y * DEM_TILE + r - 1 + 0.5;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * gy) / n))) * 180) / Math.PI;
    for (let c = 0; c < size; c += 1) {
      const lon = ((x * DEM_TILE + c - 1 + 0.5) / n) * 360 - 180;
      meters[r * size + c] = Math.round(demHeight(lookup, z, x, y, lon, lat) ?? 0);
    }
  }
  const lonStep = (bounds.east - bounds.west) / DEM_TILE;
  const latStep = (bounds.north - bounds.south) / DEM_TILE;
  const grid: DemGrid = {
    width: size,
    height: size,
    west: bounds.west - lonStep,
    east: bounds.east + lonStep,
    south: bounds.south - latStep,
    north: bounds.north + latStep,
    meters,
  };
  const bake = bakeRelief(grid, 1, 2.2, 90);
  const data = new Uint8Array(DEM_TILE * DEM_TILE * 4);
  for (let r = 0; r < DEM_TILE; r += 1) {
    const from = ((r + 1) * size + 1) * 4;
    data.set(bake.data.subarray(from, from + DEM_TILE * 4), r * DEM_TILE * 4);
  }
  const texture = new THREE.DataTexture(data, DEM_TILE, DEM_TILE, THREE.RGBAFormat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

async function fetchDem(url: string): Promise<DemData> {
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const canvas = document.createElement("canvas");
  canvas.width = DEM_TILE;
  canvas.height = DEM_TILE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2d context");
  ctx.drawImage(bitmap, 0, 0, DEM_TILE, DEM_TILE);
  bitmap.close();
  return decodeTerrarium(ctx.getImageData(0, 0, DEM_TILE, DEM_TILE).data, DEM_TILE * DEM_TILE);
}

/** Terrarium tiles at one zoom, most recently used kept. */
export class DemTiles {
  private readonly settled = new Map<string, DemData>();
  private readonly pending = new Set<string>();
  private readonly template: string;
  private readonly onSettle: () => void;
  private readonly keep: number;

  constructor(template: string, onSettle: () => void, keep = 48) {
    this.template = template;
    this.onSettle = onSettle;
    this.keep = keep;
  }

  lookup(z: number): DemLookup {
    return (x, y) => this.settled.get(`${z}/${x}/${y}`);
  }

  request(z: number, x: number, y: number): void {
    const key = `${z}/${x}/${y}`;
    const known = this.settled.get(key);
    if (known !== undefined) {
      this.settled.delete(key);
      this.settled.set(key, known);
      return;
    }
    if (this.pending.has(key)) return;
    this.pending.add(key);
    void fetchDem(tileUrl(this.template, z, x, y))
      .then(
        (data) => this.store(key, data),
        // A failed request is not a 404: keep the base heights and try again on a later visit.
        () => undefined,
      )
      .finally(() => {
        this.pending.delete(key);
        this.onSettle();
      });
  }

  private store(key: string, data: DemData): void {
    this.settled.set(key, data);
    while (this.settled.size > this.keep) {
      const oldest = this.settled.keys().next().value;
      if (oldest === undefined) break;
      this.settled.delete(oldest);
    }
  }
}
