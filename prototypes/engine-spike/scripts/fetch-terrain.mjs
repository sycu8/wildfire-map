import { access, mkdir, writeFile } from "node:fs/promises";
import { TERRAIN_BBOX, TERRAIN_MAX_Z } from "../src/constants.js";

const BASE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
const OUT = "public/terrain";

function tileX(lon, z) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

function tileY(lat, z) {
  const rad = (lat * Math.PI) / 180;
  const merc = Math.log(Math.tan(rad) + 1 / Math.cos(rad));
  return Math.floor(((1 - merc / Math.PI) / 2) * 2 ** z);
}

const jobs = [];
for (let z = 0; z <= TERRAIN_MAX_Z; z += 1) {
  const x0 = tileX(TERRAIN_BBOX.west, z);
  const x1 = tileX(TERRAIN_BBOX.east, z);
  const yNorth = tileY(TERRAIN_BBOX.north, z);
  const ySouth = tileY(TERRAIN_BBOX.south, z);
  for (let x = x0; x <= x1; x += 1) {
    for (let y = yNorth; y <= ySouth; y += 1) jobs.push([z, x, y]);
  }
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function fetchTile(z, x, y) {
  const dir = `${OUT}/${z}/${x}`;
  const file = `${dir}/${y}.png`;
  if (await exists(file)) return "cached";
  const url = `${BASE}/${z}/${x}/${y}.png`;
  let last = "missing";
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(url);
    if (response.status === 404 || response.status === 403) return "missing";
    if (response.ok) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length < 50) return "missing";
      await mkdir(dir, { recursive: true });
      await writeFile(file, bytes);
      return "ok";
    }
    last = String(response.status);
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
  }
  throw new Error(`${url} failed (${last})`);
}

let cursor = 0;
const tally = { ok: 0, cached: 0, missing: 0 };
async function worker() {
  while (cursor < jobs.length) {
    const index = cursor;
    cursor += 1;
    const [z, x, y] = jobs[index];
    const result = await fetchTile(z, x, y);
    tally[result] += 1;
    if ((index + 1) % 40 === 0 || index + 1 === jobs.length) {
      console.log(`terrain ${index + 1}/${jobs.length}`, tally);
    }
  }
}

console.log(`fetching ${jobs.length} terrarium tiles, z0–z${TERRAIN_MAX_Z}`);
await Promise.all(Array.from({ length: 12 }, () => worker()));
await writeFile(
  `${OUT}/SOURCE.txt`,
  [
    "Self-hosted copies of AWS Terrain Tiles (Terrarium encoding).",
    "Bucket: s3://elevation-tiles-prod/terrarium (no CORS on the public bucket).",
    "Vietnam land heights in this bbox come from SRTM and GMTED2010, courtesy of the U.S. Geological Survey.",
    "Ocean cells include ETOPO1 from NOAA. See SPIKE.md for the full attribution.",
    `Tiles: ${tally.ok + tally.cached}. Missing: ${tally.missing}.`,
    "",
  ].join("\n"),
);

const got = tally.ok + tally.cached;
if (got < jobs.length * 0.9) {
  throw new Error(`only ${got} of ${jobs.length} terrain tiles downloaded`);
}
console.log("terrain ready", tally);
