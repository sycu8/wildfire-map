import { deflateSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = 1;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public", "terrain");
const stampPath = path.join(outDir, "stamp.json");

if (existsSync(stampPath)) {
  const stamp = JSON.parse(readFileSync(stampPath, "utf8"));
  if (stamp.version === VERSION) {
    console.log("terrain tiles already built");
    process.exit(0);
  }
}

const coast = JSON.parse(readFileSync(path.join(root, "scripts", "coast.json"), "utf8"));
const ring = coast.ring;
let minLon = 180;
let maxLon = -180;
let minLat = 90;
let maxLat = -90;
for (const [lon, lat] of ring) {
  minLon = Math.min(minLon, lon);
  maxLon = Math.max(maxLon, lon);
  minLat = Math.min(minLat, lat);
  maxLat = Math.max(maxLat, lat);
}

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length, 0);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head, body, tail]);
}

function png(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    rgb.copy(raw, row + 1, y * width * 3, (y + 1) * width * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function lonToGlobalX(lon, zoom) {
  return ((lon + 180) / 360) * 2 ** zoom * 256;
}

function latToGlobalY(lat, zoom) {
  const sine = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * 2 ** zoom * 256;
}

function pixelRing(zoom, tileX, tileY) {
  return ring.map(([lon, lat]) => [
    lonToGlobalX(lon, zoom) - tileX * 256,
    latToGlobalY(lat, zoom) - tileY * 256,
  ]);
}

function maskFor(polygon) {
  const mask = new Uint8Array(256 * 256);
  for (let y = 0; y < 256; y += 1) {
    const hits = [];
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
      const y0 = polygon[j][1];
      const y1 = polygon[i][1];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        hits.push(polygon[j][0] + ((y - y0) * (polygon[i][0] - polygon[j][0])) / (y1 - y0));
      }
    }
    hits.sort((a, b) => a - b);
    for (let k = 0; k + 1 < hits.length; k += 2) {
      const start = Math.max(0, Math.ceil(hits[k]));
      const end = Math.min(255, Math.floor(hits[k + 1]));
      for (let x = start; x <= end; x += 1) mask[y * 256 + x] = 1;
    }
  }
  return mask;
}

function tileRange(zoom, min, max, project) {
  const a = Math.floor(project(min, zoom) / 256);
  const b = Math.floor(project(max, zoom) / 256);
  return [Math.max(0, Math.min(a, b)), Math.min(2 ** zoom - 1, Math.max(a, b))];
}

mkdirSync(outDir, { recursive: true });
let count = 0;
for (let zoom = 0; zoom <= 6; zoom += 1) {
  const [x0, x1] = tileRange(zoom, minLon, maxLon, lonToGlobalX);
  const yNorth = latToGlobalY(maxLat, zoom) / 256;
  const ySouth = latToGlobalY(minLat, zoom) / 256;
  const y0 = Math.max(0, Math.floor(Math.min(yNorth, ySouth)));
  const y1 = Math.min(2 ** zoom - 1, Math.floor(Math.max(yNorth, ySouth)));
  for (let x = x0; x <= x1; x += 1) {
    for (let y = y0; y <= y1; y += 1) {
      const mask = maskFor(pixelRing(zoom, x, y));
      const rgb = Buffer.alloc(256 * 256 * 3);
      for (let py = 0; py < 256; py += 1) {
        const lat = maxLat - ((y + py / 256) / 2 ** zoom) * (maxLat - minLat);
        for (let px = 0; px < 256; px += 1) {
          const lon = minLon + ((x + px / 256) / 2 ** zoom) * (maxLon - minLon);
          const land = mask[py * 256 + px];
          const height = land
            ? 40 + 220 * (0.5 + 0.5 * Math.sin(lon * 0.85) * Math.cos(lat * 1.15))
            : 0;
          const value = Math.max(0, Math.min(65535, Math.round(height + 32768)));
          const index = (py * 256 + px) * 3;
          rgb[index] = (value >> 8) & 255;
          rgb[index + 1] = value & 255;
        }
      }
      const dir = path.join(outDir, String(zoom), String(x));
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, `${y}.png`), png(256, 256, rgb));
      count += 1;
    }
  }
}
writeFileSync(stampPath, JSON.stringify({ version: VERSION, tiles: count }));
console.log(`wrote ${count} terrain tiles`);
