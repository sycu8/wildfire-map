import { GRID_RESOLUTION_DEG } from "../config.ts";
import { cellId } from "../ids.ts";
import type { GridCell } from "../types.ts";

/**
 * Vietnam weather grid.
 *
 * Resolution: 0.25° (about 28 km). Cell values are stored at the cell center,
 * which sits on multiples of 0.25°. A center is a land cell when it falls
 * inside the coarse mainland polygon below, or when it is one of the island
 * cells for Phú Quốc, Côn Đảo, Hoàng Sa, and Trường Sa.
 *
 * The polygon is a cartographic mask for sampling weather, not an official
 * boundary and not a claim line. Province names are not assigned from it.
 * Island cells are representative samples so the forecast covers those
 * waters; they are not the full extent of the archipelagos.
 */
export const MAINLAND_POLYGON: readonly (readonly [number, number])[] = [
  [102.15, 22.35],
  [103.1, 22.7],
  [104.3, 23.05],
  [105.3, 23.39],
  [106.2, 22.85],
  [107.0, 22.55],
  [108.05, 21.62],
  [107.7, 21.2],
  [106.85, 20.75],
  [106.2, 20.15],
  [106.05, 19.55],
  [105.65, 19.25],
  [105.85, 18.65],
  [106.55, 17.55],
  [107.2, 16.85],
  [107.7, 16.45],
  [108.45, 16.05],
  [108.85, 15.4],
  [109.15, 14.8],
  [109.3, 13.9],
  [109.25, 12.9],
  [109.22, 12.2],
  [109.05, 11.4],
  [108.55, 10.85],
  [107.85, 10.55],
  [107.15, 10.35],
  [106.55, 10.15],
  [106.35, 9.55],
  [105.7, 8.58],
  [104.7, 8.6],
  [104.3, 9.3],
  [104.4, 10.05],
  [104.85, 10.75],
  [105.4, 11.05],
  [106.05, 11.55],
  [106.55, 11.95],
  [107.15, 12.7],
  [107.55, 13.8],
  [107.65, 14.7],
  [107.2, 15.4],
  [106.6, 16.2],
  [105.8, 17.2],
  [105.05, 18.2],
  [104.4, 19.2],
  [104.0, 20.0],
  [103.3, 20.8],
  [102.7, 21.4],
  [102.15, 22.0],
];

/** [lon, lat] centers added on top of the mainland mask. */
export const ISLAND_CELLS: readonly (readonly [number, number])[] = [
  [104.0, 10.25], // Phú Quốc
  [106.5, 8.75], // Côn Đảo
  [112.0, 16.5], // Hoàng Sa
  [111.75, 16.5],
  [112.25, 16.75],
  [114.0, 10.0], // Trường Sa representative cells
  [112.75, 9.0],
  [115.5, 8.75],
  [111.5, 8.5],
];

export function pointInPolygon(lon: number, lat: number, polygon: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const crosses = yi > lat !== yj > lat;
    if (crosses && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function snap(value: number): number {
  return Math.round(value / GRID_RESOLUTION_DEG) * GRID_RESOLUTION_DEG;
}

export function buildVietnamGrid(): GridCell[] {
  const cells: GridCell[] = [];
  const seen = new Set<string>();
  const push = (lon: number, lat: number): void => {
    const lonC = Number(snap(lon).toFixed(2));
    const latC = Number(snap(lat).toFixed(2));
    const id = cellId(latC, lonC);
    if (seen.has(id)) return;
    seen.add(id);
    cells.push({ id, lat: latC, lon: lonC });
  };
  for (let lat = 8.5; lat <= 23.5 + 1e-9; lat = Math.round((lat + GRID_RESOLUTION_DEG) * 100) / 100) {
    for (let lon = 102; lon <= 109.75 + 1e-9; lon = Math.round((lon + GRID_RESOLUTION_DEG) * 100) / 100) {
      if (pointInPolygon(lon, lat, MAINLAND_POLYGON)) push(lon, lat);
    }
  }
  for (const [lon, lat] of ISLAND_CELLS) push(lon, lat);
  cells.sort((a, b) => a.lat - b.lat || a.lon - b.lon);
  return cells;
}

export const VIETNAM_GRID: readonly GridCell[] = buildVietnamGrid();

const BY_ID = new Map(VIETNAM_GRID.map((cell) => [cell.id, cell]));

export function gridCellById(id: string): GridCell | undefined {
  return BY_ID.get(id);
}

/** The grid cell whose center is the 0.25° point nearest to this coordinate, if that cell is in the mask. */
export function cellContaining(lat: number, lon: number): GridCell | undefined {
  const latC = Number(snap(lat).toFixed(2));
  const lonC = Number(snap(lon).toFixed(2));
  return BY_ID.get(cellId(latC, lonC));
}
