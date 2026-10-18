/**
 * Pipeline constants. Secrets are not here: FIRMS_MAP_KEY comes from the
 * Worker secret / process env of that name.
 */

/** Western edge of mainland Vietnam, with a small margin. */
export const VIETNAM_BBOX = {
  west: 102.0,
  /** Trường Sa extends to about 7°N. */
  south: 6.5,
  /** Trường Sa extends east of 115°E. */
  east: 117.5,
  north: 23.5,
} as const;

/**
 * Space-time window for clustering detections into fire events.
 * Midpoint of the requested 1–2 km and 24–48 h ranges.
 * minPts is 1: a lone VIIRS pixel is still an event. Most fires in Vietnam
 * are one to three detections, so a classic density threshold would drop them.
 * Linkage is single-linkage (DBSCAN reachability with minPts = 1): a chain of
 * pairs inside the window becomes one event, which can last longer than 36 h.
 */
export const CLUSTER = {
  epsKm: 1.5,
  epsHours: 36,
  minPoints: 1,
} as const;

/** Dedup key rounds coordinates to 1e-4 degrees, about 11 m. */
export const COORD_DECIMALS = 4;

export const BACKFILL_START_YEAR = 2021;

/** FIRMS area API allows DAY_RANGE 1..5. One UTC day matches the 3-hour cron. */
export const FIRMS_DAY_RANGE = 1;

export const NRT_SOURCES = [
  "VIIRS_SNPP_NRT",
  "VIIRS_NOAA20_NRT",
  "VIIRS_NOAA21_NRT",
  "MODIS_NRT",
] as const;

export type NrtSource = (typeof NRT_SOURCES)[number];

/** Every 3 hours. 8 runs × 4 sources = 32 FIRMS transactions/day. */
export const CRON_FIRMS = "0 */3 * * *";

/** 18:00 UTC = 01:00 Asia/Ho_Chi_Minh, after the previous local noon. */
export const CRON_FWI = "0 18 * * *";

export const LOCAL_UTC_OFFSET_HOURS = 7;

/** 0.25° cell centers. Plan estimate was ~600 land cells; see weather/grid.ts. */
export const GRID_RESOLUTION_DEG = 0.25;

export const FWI_FORECAST_DAYS = 7;

/**
 * Drought Code time constant is about 52 days. Days at the start of a run
 * that began from the Canadian spring startup codes are flagged spin_up.
 */
export const FWI_SPIN_UP_DAYS = 90;

/** Van Wagner startup codes when no previous day exists. */
export const FWI_STARTUP = { ffmc: 85, dmc: 6, dc: 15 } as const;

export const STAC_SEARCH_URL = "https://earth-search.aws.element84.com/v1/search";
export const STAC_COLLECTION = "sentinel-2-l2a";
export const STAC_CLOUD_COVER_MAX = 30;
export const STAC_WINDOW_DAYS = 30;
/** Cap STAC searches per cron so the invocation stays inside subrequest limits. */
export const STAC_EVENTS_PER_RUN = 8;

export const OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
export const OPEN_METEO_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
export const OPEN_METEO_TIMEZONE = "Asia/Ho_Chi_Minh";
/** Locations per Open-Meteo request. 544 cells → 14 requests. */
export const OPEN_METEO_BATCH_SIZE = 40;

export const USER_AGENT = "vn-wildfire-pipeline/0.1 (+https://github.com/sycu8/wildfire-map)";

export const FIRMS_AREA_ENDPOINT = "https://firms.modaps.eosdis.nasa.gov/api/area/csv";

export const SQL_ROWS_PER_STATEMENT = 40;
export const SQL_STATEMENTS_PER_FILE = 200;

/** Active-fire pixel footprint used for est_area_ha. Not a burned-area product. */
export const PIXEL_SIZE_M = {
  VIIRS: 375,
  MODIS: 1000,
} as const;
