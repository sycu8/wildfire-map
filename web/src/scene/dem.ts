import { DEM_EAST, DEM_NORTH, DEM_SOUTH, DEM_WEST } from "./geo.ts";

export type DemGrid = {
  width: number;
  height: number;
  west: number;
  south: number;
  east: number;
  north: number;
  meters: Int16Array;
};

const HEADER = 42;

export function decodeDem(input: ArrayBuffer | Uint8Array): DemGrid {
  const buffer = input instanceof Uint8Array ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) : input;
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== "FTDM") throw new Error("elevation grid");
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  const meters = new Int16Array(width * height);
  for (let i = 0; i < meters.length; i += 1) meters[i] = view.getInt16(HEADER + i * 2, true);
  return {
    width,
    height,
    west: view.getFloat64(10, true),
    south: view.getFloat64(18, true),
    east: view.getFloat64(26, true),
    north: view.getFloat64(34, true),
    meters,
  };
}

/**
 * Drop lone low cells in the open sea east of the mainland.
 * Those cells are SRTM speckle. Drawn at relief scale they become grey shards around Trường Sa.
 */
export function suppressSeaSpecks(grid: DemGrid): void {
  const { width, height, meters, west, east } = grid;
  const drop = new Uint8Array(meters.length);
  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      const index = row * width + col;
      const metres = meters[index] ?? 0;
      if (metres <= 0 || metres > 80) continue;
      const lon = west + (col / (width - 1)) * (east - west);
      if (lon < 110.2) continue;
      let neighbors = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const nextRow = row + dr;
          const nextCol = col + dc;
          if (nextRow < 0 || nextCol < 0 || nextRow >= height || nextCol >= width) continue;
          if ((meters[nextRow * width + nextCol] ?? 0) > 0) neighbors += 1;
        }
      }
      if (neighbors < 3) drop[index] = 1;
    }
  }
  for (let index = 0; index < meters.length; index += 1) {
    if (drop[index]) meters[index] = 0;
  }
}

/** Bilinear sample. Row 0 of the grid is north. Sea floor comes back as 0. */
export function sampleDem(grid: DemGrid, lon: number, lat: number): number {
  if (lon < grid.west || lon > grid.east || lat < grid.south || lat > grid.north) return 0;
  const col = ((lon - grid.west) / (grid.east - grid.west)) * (grid.width - 1);
  const row = ((grid.north - lat) / (grid.north - grid.south)) * (grid.height - 1);
  const c0 = Math.floor(col);
  const r0 = Math.floor(row);
  const c1 = Math.min(grid.width - 1, c0 + 1);
  const r1 = Math.min(grid.height - 1, r0 + 1);
  const tx = col - c0;
  const ty = row - r0;
  const at = (c: number, r: number) => grid.meters[r * grid.width + c] ?? 0;
  const top = at(c0, r0) * (1 - tx) + at(c1, r0) * tx;
  const bottom = at(c0, r1) * (1 - tx) + at(c1, r1) * tx;
  return Math.max(0, top * (1 - ty) + bottom * ty);
}

let pending: Promise<DemGrid> | null = null;

export function loadDem(): Promise<DemGrid> {
  if (!pending) {
    pending = fetch("/dem/vietnam.bin")
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.arrayBuffer();
      })
      .then(decodeDem)
      .catch((error: unknown) => {
        pending = null;
        throw error;
      });
  }
  return pending;
}

export function emptyDem(): DemGrid {
  return {
    width: 2,
    height: 2,
    west: DEM_WEST,
    south: DEM_SOUTH,
    east: DEM_EAST,
    north: DEM_NORTH,
    meters: new Int16Array(4),
  };
}
