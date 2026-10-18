/**
 * Build a same-origin elevation grid from public Terrarium tiles (SRTM).
 * Run by hand: `node scripts/bake-dem.mjs`. The site ships the binary.
 */
import { deflateSync, inflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const zoom = 7;
const minLon = 102;
const maxLon = 117.5;
const minLat = 6.5;
const maxLat = 23.5;
const step = 0.05;

function tileX(lon) {
  return Math.floor(((lon + 180) / 360) * 2 ** zoom);
}
function tileY(lat) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** zoom);
}
function lonOf(x) {
  return (x / 2 ** zoom) * 360 - 180;
}
function latOf(y) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function decodePng(buffer) {
  if (buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("not a png");
  let width = 0;
  let height = 0;
  const idat = [];
  let offset = 8;
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 2) throw new Error("expected 8-bit rgb");
    } else if (type === "IDAT") idat.push(data);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rgb = Buffer.alloc(width * height * 3);
  const stride = width * 3;
  let cursor = 0;
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[cursor];
    cursor += 1;
    const row = Buffer.from(raw.subarray(cursor, cursor + stride));
    cursor += stride;
    if (filter === 1) {
      for (let i = 3; i < stride; i += 1) row[i] = (row[i] + row[i - 3]) & 255;
    } else if (filter === 2) {
      for (let i = 0; i < stride; i += 1) row[i] = (row[i] + previous[i]) & 255;
    } else if (filter === 3) {
      for (let i = 0; i < stride; i += 1) {
        const left = i >= 3 ? row[i - 3] : 0;
        row[i] = (row[i] + Math.floor((left + previous[i]) / 2)) & 255;
      }
    } else if (filter === 4) {
      for (let i = 0; i < stride; i += 1) {
        const left = i >= 3 ? row[i - 3] : 0;
        const up = previous[i];
        const ul = i >= 3 ? previous[i - 3] : 0;
        const p = left + up - ul;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - ul);
        const pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : ul;
        row[i] = (row[i] + pr) & 255;
      }
    } else if (filter !== 0) throw new Error(`filter ${filter}`);
    row.copy(rgb, y * stride);
    previous = row;
  }
  return { width, height, rgb };
}

function elevation(rgb, index) {
  const r = rgb[index];
  const g = rgb[index + 1];
  const b = rgb[index + 2];
  return r * 256 + g + b / 256 - 32768;
}

const x0 = tileX(minLon);
const x1 = tileX(maxLon);
const y0 = tileY(maxLat);
const y1 = tileY(minLat);
const tiles = new Map();
for (let y = y0; y <= y1; y += 1) {
  for (let x = x0; x <= x1; x += 1) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${x}/${y}.png`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    const png = decodePng(Buffer.from(await response.arrayBuffer()));
    tiles.set(`${x}/${y}`, png);
    process.stdout.write(".");
  }
}
process.stdout.write("\n");

const width = Math.round((maxLon - minLon) / step) + 1;
const height = Math.round((maxLat - minLat) / step) + 1;
const meters = new Int16Array(width * height);
for (let row = 0; row < height; row += 1) {
  const lat = maxLat - (row / (height - 1)) * (maxLat - minLat);
  for (let col = 0; col < width; col += 1) {
    const lon = minLon + (col / (width - 1)) * (maxLon - minLon);
    const tx = tileX(lon);
    const ty = tileY(lat);
    const png = tiles.get(`${tx}/${ty}`);
    if (!png) {
      meters[row * width + col] = 0;
      continue;
    }
    const fx = ((lon - lonOf(tx)) / (lonOf(tx + 1) - lonOf(tx))) * png.width;
    const north = latOf(ty);
    const south = latOf(ty + 1);
    const fy = ((north - lat) / (north - south)) * png.height;
    const px = Math.min(png.width - 1, Math.max(0, Math.round(fx)));
    const py = Math.min(png.height - 1, Math.max(0, Math.round(fy)));
    const value = elevation(png.rgb, (py * png.width + px) * 3);
    meters[row * width + col] = Math.round(Math.max(-500, Math.min(9000, value)));
  }
}

const header = Buffer.alloc(4 + 2 + 2 + 2 + 8 * 4);
header.write("FTDM", 0, "ascii");
header.writeUInt16LE(1, 4);
header.writeUInt16LE(width, 6);
header.writeUInt16LE(height, 8);
header.writeDoubleLE(minLon, 10);
header.writeDoubleLE(minLat, 18);
header.writeDoubleLE(maxLon, 26);
header.writeDoubleLE(maxLat, 34);
const body = Buffer.from(meters.buffer);
const packed = Buffer.concat([header, body]);
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/dem");
mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, "vietnam.bin");
writeFileSync(out, packed);
const gz = deflateSync(packed).length;
let peak = 0;
for (const value of meters) peak = Math.max(peak, value);
console.log(`wrote ${out} ${packed.length} bytes, gzip ${gz}, peak ${peak} m, ${width}x${height}`);
