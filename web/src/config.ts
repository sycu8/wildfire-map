import { DEFAULT_SENTINEL_YEAR, GIBS_ACKNOWLEDGEMENT, sentinelAttribution } from "./attribution.ts";

/** Terrarium DEM. https://registry.opendata.aws/terrain-tiles/ */
export const AWS_TERRAIN_TILES =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export const TERRAIN_MAX_ZOOM = 12;

/** Pitched enough that the northern and central highlands read as relief. */
export const VIEW_PITCH = 58;

export const TERRAIN_EXAGGERATION = 2.2;

/** Above this many spots, keep the heatmap instead of meshing a column per spot. */
export const FIRE_COLUMN_CAP = 1200;

/** Artistic mode restyles the same cleared imagery. It does not load a third-party style. */
export const ARTISTIC_STYLE = "";

/** Blue Marble Next Generation, January 2004. Tile matrix native max zoom is 8. */
export const GIBS_TILES =
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/2004-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg";

export const GIBS_MAX_ZOOM = 8;

/**
 * Close-range 3D imagery when the basemap is GIBS: Landsat WELD true colour, 1999 annual
 * composite (30 m, cloud-cleared). 2000 has scan gaps over the Central Highlands.
 */
export const GIBS_CLOSE_TILES =
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual/default/1999-12-01/GoogleMapsCompatible_Level12/{z}/{y}/{x}.jpg";

export const GIBS_CLOSE_MAX_ZOOM = 12;

/** Stop satellite zoom before z12, where the native z8 image is only a blur. */
export const SATELLITE_VIEW_MAX_ZOOM = 10;

export const GIBS_LAYER_NOTE =
  "NASA GIBS Blue Marble Next Generation, January 2004. Web Mercator matrix GoogleMapsCompatible_Level8, native zoom 8.";

export const SENTINEL_MOSAIC_MAX_ZOOM = 11;

export type SatelliteKind = "gibs" | "sentinel" | "custom";

export type SatelliteView = {
  tiles: string;
  attribution: string;
  maxZoom: number;
  kind: SatelliteKind;
};

export type ReliefView = {
  tiles: string;
  maxZoom: number;
  synthetic: boolean;
};

function readEnv(name: string): string {
  const env = (import.meta as { env?: Record<string, string | boolean | undefined> }).env;
  const value = env?.[name];
  return typeof value === "string" ? value.trim() : "";
}

function devServer(): boolean {
  const env = (import.meta as { env?: { DEV?: boolean } }).env;
  return Boolean(env?.DEV);
}

export function resolveSatellite(configured: string, year = DEFAULT_SENTINEL_YEAR): SatelliteView {
  if (!configured) {
    return { tiles: GIBS_TILES, attribution: GIBS_ACKNOWLEDGEMENT, maxZoom: GIBS_MAX_ZOOM, kind: "gibs" };
  }
  if (/\/tiles\/sentinel\/|sentinel-2|sentinel2/i.test(configured)) {
    return {
      tiles: configured,
      attribution: sentinelAttribution(year),
      maxZoom: SENTINEL_MOSAIC_MAX_ZOOM,
      kind: "sentinel",
    };
  }
  if (configured.includes("gibs.earthdata.nasa.gov")) {
    return { tiles: configured, attribution: GIBS_ACKNOWLEDGEMENT, maxZoom: GIBS_MAX_ZOOM, kind: "gibs" };
  }
  return { tiles: configured, attribution: configured, maxZoom: 13, kind: "custom" };
}

export function satelliteView(): SatelliteView {
  const year = readEnv("VITE_SENTINEL_YEAR") || DEFAULT_SENTINEL_YEAR;
  return resolveSatellite(readEnv("VITE_SATELLITE_TILES"), year);
}

/**
 * Real Terrarium tiles in every build, including production. Set
 * `VITE_TERRAIN_TILES=off` to force a flat map, or point it at `/terrain/…`
 * for the dev-only synthetic rasters.
 */
export function resolveRelief(configured: string): ReliefView | null {
  if (configured === "off") return null;
  if (configured.startsWith("/terrain/")) return { tiles: configured, maxZoom: 6, synthetic: true };
  if (configured) return { tiles: configured, maxZoom: TERRAIN_MAX_ZOOM, synthetic: false };
  return { tiles: AWS_TERRAIN_TILES, maxZoom: TERRAIN_MAX_ZOOM, synthetic: false };
}

export function reliefTiles(): ReliefView | null {
  return resolveRelief(readEnv("VITE_TERRAIN_TILES"));
}

/** AWS Open Data Terrain Tiles, not Copernicus DEM GLO-30. */
export function isAwsTerrain(relief: ReliefView | null): boolean {
  return Boolean(relief && !relief.synthetic && relief.tiles.includes("elevation-tiles-prod"));
}

/** Same-origin /tiles/terrain is only ever filled by basemap/build_cop_dem_tiles.py. */
export function showsCopernicusDem(relief: ReliefView | null): boolean {
  if (!relief || relief.synthetic) return false;
  return relief.tiles.startsWith("/tiles/terrain/") || /copernicus|glo-30|cop-dem/i.test(relief.tiles);
}

export function isDemoMode(): boolean {
  const query = new URLSearchParams(location.search);
  return query.get("demo") === "1" || devServer();
}
