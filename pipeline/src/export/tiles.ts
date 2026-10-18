import { DETECTION_TILE_ZOOMS, r2Keys } from "./keys.ts";
import type { Detection } from "../types.ts";

export interface PointTile {
  format: "vn-wildfire-points-v1";
  year: number;
  z: number;
  x: number;
  y: number;
  fields: ["lon", "lat", "frp", "t", "event_id"];
  points: [number, number, number | null, number, string][];
}

export interface TileObject {
  key: string;
  body: PointTile;
}

export function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

export function latToTileY(lat: number, z: number): number {
  const radians = (lat * Math.PI) / 180;
  const mercator = Math.log(Math.tan(radians) + 1 / Math.cos(radians));
  return Math.floor(((1 - mercator / Math.PI) / 2) * 2 ** z);
}

/**
 * Compact XYZ JSON tiles of detection points for one year.
 * Empty tiles are omitted. This is not MVT/PMTiles; it is the file the map
 * can fetch directly, and the GeoJSON year file is the input for a later
 * tippecanoe conversion to `fires/pmtiles/years/{year}.pmtiles`.
 */
export function detectionTiles(
  year: number,
  detections: readonly Detection[],
  eventIdByDetection: ReadonlyMap<string, string>,
  zooms: readonly number[] = DETECTION_TILE_ZOOMS,
): TileObject[] {
  const buckets = new Map<string, PointTile>();
  for (const detection of detections) {
    const yearOf = Number(detection.acq_datetime_utc.slice(0, 4));
    if (yearOf !== year) continue;
    const eventId = eventIdByDetection.get(detection.id);
    if (!eventId) continue;
    const epoch = Math.floor(Date.parse(detection.acq_datetime_utc) / 1000);
    for (const z of zooms) {
      const x = lonToTileX(detection.lon, z);
      const y = latToTileY(detection.lat, z);
      const key = r2Keys.detectionTile(year, z, x, y);
      let tile = buckets.get(key);
      if (!tile) {
        tile = { format: "vn-wildfire-points-v1", year, z, x, y, fields: ["lon", "lat", "frp", "t", "event_id"], points: [] };
        buckets.set(key, tile);
      }
      tile.points.push([detection.lon, detection.lat, detection.frp, epoch, eventId]);
    }
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, body]) => ({ key, body }));
}
