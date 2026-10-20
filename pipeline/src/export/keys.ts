/** R2 key layout inside the `vn-wildfire-assets` bucket. See pipeline/README.md. */

export const r2Keys = {
  manifest: (): string => "fires/manifest.json",
  yearEvents: (year: number): string => `fires/geojson/years/${year}.geojson`,
  /** Filtered province boundaries: units with at least one WorldCover class 10 or 95 detection. */
  provinces: (): string => "fires/geojson/provinces.geojson",
  provinceFireCounts: (): string => "fires/provinces_with_fires.json",
  event: (eventId: string): string => `fires/geojson/events/${eventId}.geojson`,
  detectionTile: (year: number, z: number, x: number, y: number): string =>
    `fires/tiles/${year}/${z}/${x}/${y}.json`,
  dailyDelta: (day: string): string => `fires/deltas/${day}.json`,
  fwiGrid: (day: string): string => `fwi/grids/${day}.json`,
  fwiForecast: (issued: string, valid: string): string => `fwi/forecast/${issued}/${valid}.json`,
  weatherNoon: (day: string): string => `weather/noon/${day}.json`,
  /**
   * Keys the offline FWI workflow may copy into the live bucket.
   * Anything else under out/r2, including SQL, is refused.
   */
  isFwiUploadKey: (key: string): boolean => isFwiUploadKey(key),
  /** One object. The spread cron rewrites it. GET /api/spread reads it and does not fetch. */
  spreadLatest: (): string => "weather/spread/latest.json",
  stac: (eventId: string): string => `imagery/stac/${eventId}.json`,
  /**
   * Not written by this pipeline. Later self-hosted Copernicus DEM GLO-30,
   * Terrarium RGB, on R2.
   */
  terrainTile: (z: number, x: number, y: number): string =>
    `terrain/copernicus-dem-glo30/terrarium/${z}/${x}/${y}.png`,
  /**
   * Not written by this pipeline. Later self-hosted Sentinel-2 mosaic from
   * Element84 Earth Search. Distinct from imagery/stac/{event_id}.json.
   */
  sentinelMosaic: (z: number, x: number, y: number): string => `imagery/sentinel2/mosaic/${z}/${x}/${y}.webp`,
  /**
   * Object read by GET /tiles/sentinel/{z}/{x}/{y}[.ext]. Not written by the
   * backfill. Distinct from sentinelMosaic.
   */
  servedSentinelTile: (z: number, x: number, y: number, extension = ""): string =>
    `tiles/sentinel/${z}/${x}/${y}${extension}`,
  /**
   * Object read by GET /tiles/terrain/{z}/{x}/{y}[.ext]. Terrarium when a DEM
   * has been built. Not written by the backfill. Distinct from terrainTile.
   */
  servedTerrainTile: (z: number, x: number, y: number, extension = ""): string =>
    `tiles/terrain/${z}/${x}/${y}${extension}`,
};

/** Detection tiles are written at these zooms. z0–z5 would be country-sized. */
export const DETECTION_TILE_ZOOMS = [6, 8, 10] as const;

const DAY = String.raw`\d{4}-\d{2}-\d{2}`;

function isFwiUploadKey(key: string): boolean {
  if (key.includes("..") || key.startsWith("/") || key.includes("\\")) return false;
  return (
    new RegExp(`^weather/noon/${DAY}\\.json$`).test(key) ||
    new RegExp(`^fwi/grids/${DAY}\\.json$`).test(key) ||
    new RegExp(`^fwi/forecast/${DAY}/${DAY}\\.json$`).test(key)
  );
}
