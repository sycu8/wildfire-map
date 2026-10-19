import assert from "node:assert/strict";
import test from "node:test";
import { edgeWeight, type OpenEdges } from "./edges.ts";
import { DEM_TILE, decodeTerrarium, demHeight, demPixel, type DemData } from "./tiles.ts";

const CLOSED: OpenEdges = {
  west: false,
  east: false,
  north: false,
  south: false,
  northWest: false,
  northEast: false,
  southWest: false,
  southEast: false,
};

function terrarium(metres: number): [number, number, number, number] {
  const v = metres + 32768;
  const r = Math.floor(v / 256);
  const g = Math.floor(v - r * 256);
  const b = Math.round((v - r * 256 - g) * 256);
  return [r, g, b, 255];
}

/** A tile whose height is `base + column`, so the east–west gradient is one metre per pixel. */
function rampTile(base: number): Float32Array {
  const out = new Float32Array(DEM_TILE * DEM_TILE);
  for (let r = 0; r < DEM_TILE; r += 1) for (let c = 0; c < DEM_TILE; c += 1) out[r * DEM_TILE + c] = base + c;
  return out;
}

function lonLatOf(px: number, py: number, z: number): { lon: number; lat: number } {
  const n = 2 ** z * DEM_TILE;
  return {
    lon: ((px + 0.5) / n) * 360 - 180,
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (py + 0.5)) / n))) * 180) / Math.PI,
  };
}

test("terrarium decoding round-trips metres", () => {
  const rgba = [...terrarium(0), ...terrarium(1234.5), ...terrarium(3143)];
  const out = decodeTerrarium(rgba, 3);
  assert.equal(out[0], 0);
  assert.ok(Math.abs((out[1] ?? 0) - 1234.5) < 0.01);
  assert.equal(out[2], 3143);
});

test("demPixel puts pixel centres on integers", () => {
  const { lon, lat } = lonLatOf(1000, 2000, 4);
  const { px, py } = demPixel(lon, lat, 4);
  assert.ok(Math.abs(px - 1000) < 1e-6);
  assert.ok(Math.abs(py - 2000) < 1e-6);
});

test("demHeight interpolates across a tile edge when the neighbour has settled", () => {
  const z = 10;
  const tiles = new Map<string, DemData>([
    ["5/5", rampTile(100)],
    ["6/5", rampTile(100 + DEM_TILE)],
  ]);
  const lookup = (x: number, y: number) => tiles.get(`${x}/${y}`);
  // Halfway between the last pixel of tile 5 and the first of tile 6.
  const { lon, lat } = lonLatOf(6 * DEM_TILE - 0.5, 5 * DEM_TILE + 10, z);
  const fromWest = demHeight(lookup, z, 5, 5, lon, lat);
  const fromEast = demHeight(lookup, z, 6, 5, lon, lat);
  assert.ok(fromWest != null && Math.abs(fromWest - (100 + DEM_TILE - 0.5)) < 0.01);
  assert.equal(fromWest, fromEast, "both patches agree on the shared edge");
});

test("demHeight clamps into the home tile while a neighbour is missing, and has no answer without home data", () => {
  const z = 10;
  const tiles = new Map<string, DemData>([
    ["5/5", rampTile(100)],
    ["6/5", null],
  ]);
  const lookup = (x: number, y: number) => tiles.get(`${x}/${y}`);
  const { lon, lat } = lonLatOf(6 * DEM_TILE - 0.5, 5 * DEM_TILE + 10, z);
  assert.equal(demHeight(lookup, z, 5, 5, lon, lat), 100 + DEM_TILE - 1);
  assert.equal(demHeight(lookup, z, 6, 5, lon, lat), null, "a 404 tile keeps the base surface");
  assert.equal(demHeight(lookup, z, 7, 5, lon, lat), null, "an unsettled tile keeps the base surface");
});

test("edgeWeight is zero on open sides and corners, one inside", () => {
  const open = { ...CLOSED, west: true, northEast: true };
  assert.equal(edgeWeight(0, 0.5, open), 0);
  assert.equal(edgeWeight(0.5, 0.5, open), 1);
  assert.equal(edgeWeight(1, 0, open), 0, "open north-east corner");
  assert.equal(edgeWeight(1, 0.5, open), 1, "closed east side away from the corner");
  assert.equal(edgeWeight(0.5, 0, CLOSED), 1);
  // A shared edge gets the same weight from both sides when each sees the same open corner.
  const west = { ...CLOSED, north: true, northEast: false };
  const east = { ...CLOSED, northWest: true };
  for (const v of [0, 0.03, 0.08, 0.2]) assert.equal(edgeWeight(1, v, west), edgeWeight(0, v, east));
});
