import { DEFAULT_SENTINEL_YEAR, GIBS_ACKNOWLEDGEMENT, sentinelAttribution } from "./attribution.ts";

export const ARTISTIC_STYLE = "https://tiles.openfreemap.org/styles/dark";

/** Blue Marble Next Generation, January 2004. Tile matrix native max zoom is 8. */
export const GIBS_TILES =
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/2004-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg";

export const GIBS_MAX_ZOOM = 8;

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
 * Real Terrarium tiles when configured. Synthetic tiles only on the Vite dev
 * server. A production build, including `?demo=1`, does not request them.
 */
export function reliefTiles(): ReliefView | null {
  const configured = readEnv("VITE_TERRAIN_TILES");
  if (configured) return { tiles: configured, maxZoom: 12, synthetic: false };
  if (devServer()) return { tiles: "/terrain/{z}/{x}/{y}.png", maxZoom: 6, synthetic: true };
  return null;
}

export function isDemoMode(): boolean {
  const query = new URLSearchParams(location.search);
  return query.get("demo") === "1" || devServer();
}
