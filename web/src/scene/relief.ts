import type { DemGrid } from "./dem.ts";

/**
 * Relief texture over the DEM rectangle, rows north to south.
 * R: hillshade from the north-west with a soft overhead fill.
 * G: local relief (ridge bright, valley dark), 0.5 on even ground.
 * B: land blurred outwards, so shallow water can sit beside the coast.
 * A: land mask.
 */
export type ReliefBake = { width: number; height: number; data: Uint8Array };

/** Shading slope stretch. Lower than the mesh's 16x so plains do not turn to corduroy. */
const SHADE_Z = 6.5;

/** `localMetres` is the height step that reads as a full ridge or valley in G. */
export function bakeRelief(grid: DemGrid, scale: number, shadeZ = SHADE_Z, localMetres = 200): ReliefBake {
  const width = Math.max(2, (grid.width - 1) * scale + 1);
  const height = Math.max(2, (grid.height - 1) * scale + 1);
  const count = width * height;
  const elev = new Float32Array(count);
  for (let r = 0; r < height; r += 1) {
    const gy = (r / (height - 1)) * (grid.height - 1);
    for (let c = 0; c < width; c += 1) {
      const gx = (c / (width - 1)) * (grid.width - 1);
      elev[r * width + c] = bilinear(grid, gx, gy);
    }
  }
  const smooth = boxBlur(boxBlur(elev, width, height, 1), width, height, 1);
  const broad = boxBlur(boxBlur(smooth, width, height, 3 * scale), width, height, 3 * scale);
  const land = new Float32Array(count);
  for (let i = 0; i < count; i += 1) land[i] = elev[i] > 0.5 ? 1 : 0;
  const coast = boxBlur(boxBlur(land, width, height, 5 * scale), width, height, 5 * scale);
  const midLat = ((grid.north + grid.south) / 2) * (Math.PI / 180);
  const dx = ((grid.east - grid.west) / (width - 1)) * 111_320 * Math.cos(midLat);
  const dy = ((grid.north - grid.south) / (height - 1)) * 110_540;
  const key = lightVector(315, 40);
  const fill = lightVector(20, 62);
  const data = new Uint8Array(count * 4);
  const at = (c: number, r: number) =>
    smooth[Math.min(height - 1, Math.max(0, r)) * width + Math.min(width - 1, Math.max(0, c))] ?? 0;
  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      const i = r * width + c;
      // Horn's 3x3 gradient. Row index grows southward, so north is r - 1.
      const east =
        (at(c + 1, r - 1) + 2 * at(c + 1, r) + at(c + 1, r + 1) - at(c - 1, r - 1) - 2 * at(c - 1, r) - at(c - 1, r + 1)) / (8 * dx);
      const north =
        (at(c - 1, r - 1) + 2 * at(c, r - 1) + at(c + 1, r - 1) - at(c - 1, r + 1) - 2 * at(c, r + 1) - at(c + 1, r + 1)) / (8 * dy);
      const nx = -east * shadeZ;
      const ny = -north * shadeZ;
      const len = Math.hypot(nx, ny, 1);
      const lit = (nx * key[0] + ny * key[1] + key[2]) / len;
      const soft = (nx * fill[0] + ny * fill[1] + fill[2]) / len;
      const shade = Math.max(0, lit) * 0.72 + Math.max(0, soft) * 0.28;
      const local = Math.tanh(((smooth[i] ?? 0) - (broad[i] ?? 0)) / localMetres);
      data[i * 4] = byte(shade);
      data[i * 4 + 1] = byte(0.5 + local * 0.5);
      data[i * 4 + 2] = byte(coast[i] ?? 0);
      data[i * 4 + 3] = byte(smoothstep(0.5, 12, elev[i] ?? 0));
    }
  }
  return { width, height, data };
}

export type HeatSplat = { lon: number; lat: number; weight: number; radiusM: number };

/**
 * Soft light on the ground under each fire, over the DEM rectangle, rows north to south.
 * Overlaps add, then roll off, so a dense cluster tops out instead of turning into a slab.
 */
export function splatHeat(
  spots: HeatSplat[],
  bounds: { west: number; east: number; south: number; north: number },
  width: number,
  height: number,
): Uint8Array {
  const sum = new Float32Array(width * height);
  const midLat = ((bounds.north + bounds.south) / 2) * (Math.PI / 180);
  const texelX = ((bounds.east - bounds.west) / width) * 111_320 * Math.cos(midLat);
  const texelY = ((bounds.north - bounds.south) / height) * 110_540;
  for (const spot of spots) {
    if (!(spot.weight > 0) || !(spot.radiusM > 0)) continue;
    const cx = ((spot.lon - bounds.west) / (bounds.east - bounds.west)) * width;
    const cy = ((bounds.north - spot.lat) / (bounds.north - bounds.south)) * height;
    const sx = spot.radiusM / texelX;
    const sy = spot.radiusM / texelY;
    const reachX = Math.ceil(sx * 2.6);
    const reachY = Math.ceil(sy * 2.6);
    const x0 = Math.max(0, Math.floor(cx - reachX));
    const x1 = Math.min(width - 1, Math.ceil(cx + reachX));
    const y0 = Math.max(0, Math.floor(cy - reachY));
    const y1 = Math.min(height - 1, Math.ceil(cy + reachY));
    for (let y = y0; y <= y1; y += 1) {
      const vy = (y + 0.5 - cy) / sy;
      for (let x = x0; x <= x1; x += 1) {
        const vx = (x + 0.5 - cx) / sx;
        const d2 = vx * vx + vy * vy;
        if (d2 > 6.8) continue;
        sum[y * width + x] += spot.weight * Math.exp(-d2 * 0.5);
      }
    }
  }
  const out = new Uint8Array(width * height);
  for (let i = 0; i < sum.length; i += 1) out[i] = byte(1 - Math.exp(-(sum[i] ?? 0) * 1.6));
  return out;
}

/**
 * Percentile of each value among all of them, 0 for the quietest and 1 for the hottest.
 * Ties share a rank, so a uniform set does not paint half amber and half ember.
 */
export function rankWeights(values: number[]): number[] {
  if (values.length < 2) return values.map(() => 1);
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const out = new Array<number>(values.length).fill(0);
  let start = 0;
  while (start < order.length) {
    let end = start;
    while (end + 1 < order.length && order[end + 1]?.value === order[start]?.value) end += 1;
    const rank = (start + end) / 2 / (order.length - 1);
    for (let k = start; k <= end; k += 1) out[order[k]?.index ?? 0] = rank;
    start = end + 1;
  }
  return out;
}

function lightVector(azimuthDeg: number, altitudeDeg: number): [number, number, number] {
  const az = (azimuthDeg * Math.PI) / 180;
  const alt = (altitudeDeg * Math.PI) / 180;
  return [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];
}

function bilinear(grid: DemGrid, gx: number, gy: number): number {
  const c0 = Math.min(grid.width - 1, Math.floor(gx));
  const r0 = Math.min(grid.height - 1, Math.floor(gy));
  const c1 = Math.min(grid.width - 1, c0 + 1);
  const r1 = Math.min(grid.height - 1, r0 + 1);
  const tx = gx - c0;
  const ty = gy - r0;
  const at = (c: number, r: number) => Math.max(0, grid.meters[r * grid.width + c] ?? 0);
  const top = at(c0, r0) * (1 - tx) + at(c1, r0) * tx;
  const bottom = at(c0, r1) * (1 - tx) + at(c1, r1) * tx;
  return top * (1 - ty) + bottom * ty;
}

/** Separable running-sum box blur with clamped edges. */
function boxBlur(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius < 1) return src.slice();
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const span = radius * 2 + 1;
  for (let r = 0; r < height; r += 1) {
    const row = r * width;
    let acc = 0;
    for (let k = -radius; k <= radius; k += 1) acc += src[row + Math.min(width - 1, Math.max(0, k))] ?? 0;
    for (let c = 0; c < width; c += 1) {
      tmp[row + c] = acc / span;
      acc += (src[row + Math.min(width - 1, c + radius + 1)] ?? 0) - (src[row + Math.max(0, c - radius)] ?? 0);
    }
  }
  for (let c = 0; c < width; c += 1) {
    let acc = 0;
    for (let k = -radius; k <= radius; k += 1) acc += tmp[Math.min(height - 1, Math.max(0, k)) * width + c] ?? 0;
    for (let r = 0; r < height; r += 1) {
      out[r * width + c] = acc / span;
      acc += (tmp[Math.min(height - 1, r + radius + 1) * width + c] ?? 0) - (tmp[Math.max(0, r - radius) * width + c] ?? 0);
    }
  }
  return out;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function byte(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 255);
}
