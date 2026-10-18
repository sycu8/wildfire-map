import { TERRAIN_MAX_Z } from "./constants.js";

const GRID = 64;
const cache = new Map();

export function tileX(lon, z) {
  const n = 2 ** z;
  return Math.floor(((lon + 180) / 360) * n);
}

export function tileY(lat, z) {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  const merc = Math.log(Math.tan(rad) + 1 / Math.cos(rad));
  return Math.floor(((1 - merc / Math.PI) / 2) * n);
}

function tileYFloat(lat, z) {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  const merc = Math.log(Math.tan(rad) + 1 / Math.cos(rad));
  return ((1 - merc / Math.PI) / 2) * n;
}

function decodeHeight(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

function loadImageData(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (cache.has(key)) return cache.get(key);
  const pending = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      resolve(ctx.getImageData(0, 0, img.width, img.height));
    };
    img.onerror = () => resolve(null);
    img.src = `/terrain/${z}/${x}/${y}.png`;
  });
  cache.set(key, pending);
  return pending;
}

function sampleGrid(image, columns, rows, u0, v0, u1, v1) {
  const heights = new Float32Array(columns * rows);
  if (!image) return heights;
  const w = image.width;
  const h = image.height;
  for (let row = 0; row < rows; row++) {
    const v = rows === 1 ? 0 : row / (rows - 1);
    const py = Math.min(h - 1, Math.max(0, Math.round((v0 + v * (v1 - v0)) * (h - 1))));
    for (let col = 0; col < columns; col++) {
      const u = columns === 1 ? 0 : col / (columns - 1);
      const px = Math.min(w - 1, Math.max(0, Math.round((u0 + u * (u1 - u0)) * (w - 1))));
      const i = (py * w + px) * 4;
      heights[row * columns + col] = decodeHeight(
        image.data[i],
        image.data[i + 1],
        image.data[i + 2],
      );
    }
  }
  return heights;
}

/** Cesium CustomHeightmapTerrainProvider callback. Row 0 is north. */
export async function cesiumHeightmap(x, y, level) {
  let z = level;
  let tx = x;
  let ty = y;
  let u0 = 0;
  let v0 = 0;
  let u1 = 1;
  let v1 = 1;
  if (level > TERRAIN_MAX_Z) {
    const scale = 2 ** (level - TERRAIN_MAX_Z);
    z = TERRAIN_MAX_Z;
    tx = Math.floor(x / scale);
    ty = Math.floor(y / scale);
    const sx = x % scale;
    const sy = y % scale;
    u0 = sx / scale;
    v0 = sy / scale;
    u1 = (sx + 1) / scale;
    v1 = (sy + 1) / scale;
  }
  const image = await loadImageData(z, tx, ty);
  return sampleGrid(image, GRID, GRID, u0, v0, u1, v1);
}

export const CESIUM_GRID = GRID;

export async function sampleLonLat(lon, lat) {
  const z = TERRAIN_MAX_Z;
  const tx = tileX(lon, z);
  const ty = tileY(lat, z);
  const image = await loadImageData(z, tx, ty);
  if (!image) return 0;
  const fx = (((lon + 180) / 360) * 2 ** z - tx) * (image.width - 1);
  const fy = (tileYFloat(lat, z) - ty) * (image.height - 1);
  const px = Math.min(image.width - 1, Math.max(0, Math.round(fx)));
  const py = Math.min(image.height - 1, Math.max(0, Math.round(fy)));
  const i = (py * image.width + px) * 4;
  return decodeHeight(image.data[i], image.data[i + 1], image.data[i + 2]);
}

export async function elevationAlong(path) {
  const heights = [];
  for (const point of path) {
    heights.push(await sampleLonLat(point[0], point[1]));
  }
  return heights;
}
