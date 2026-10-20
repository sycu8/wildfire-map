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

/** FIRMS area API allows DAY_RANGE 1..5. Two UTC days so each run re-reads yesterday. Inserts dedupe. */
export const FIRMS_DAY_RANGE = 2;

/**
 * New rows labelled on one firms cron. DAY_RANGE=2 also returns yesterday's
 * points; those are already stored and are not labelled again. The 2026-10-20
 * 09:00Z cron hit the 32s CPU limit while labelling the whole window.
 * Rows past this cap stay in the FIRMS window for the next cron.
 */
export const FIRMS_MAX_NEW_ROWS = 400;

/**
 * Stop a firms cron and return before the platform kills it. A killed isolate
 * writes no pipeline_runs row and can still be inside the 15 minute wall limit
 * when the next tick is due. Eight minutes leaves that tick free to start.
 */
export const FIRMS_BUDGET_MS = 8 * 60 * 1000;

/** Always pulled. NOAA-20/21 are added when FIRMS_INCLUDE_NOAA is on (the default). */
export const NRT_SOURCES_CORE = ["VIIRS_SNPP_NRT", "MODIS_NRT"] as const;

export const NRT_SOURCES_NOAA = ["VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT"] as const;

export const NRT_SOURCES = [...NRT_SOURCES_CORE, ...NRT_SOURCES_NOAA] as const;

export type NrtSource = (typeof NRT_SOURCES)[number];

export function nrtSources(includeNoaa: boolean): readonly NrtSource[] {
  return includeNoaa ? NRT_SOURCES : NRT_SOURCES_CORE;
}

/** Every 3 hours. With NOAA on: 8 runs × 4 sources = 32 FIRMS transactions/day. */
export const CRON_FIRMS = "0 */3 * * *";

/** 18:00 UTC = 01:00 Asia/Ho_Chi_Minh, after the previous local noon. */
export const CRON_FWI = "0 18 * * *";

/**
 * Every 6 hours, 30 minutes past, so it does not share an invocation with the
 * FIRMS cron at minute 0. Reads cells near active fires and writes one R2 object.
 */
export const CRON_SPREAD = "30 */6 * * *";

/**
 * 02:00, 08:00, 14:00, and 20:00 ICT. One hour off 01:00, 04:00, and 07:00 ICT,
 * and off the FIRMS hours and the spread run at minute 30.
 */
export const CRON_NEWS = "0 1,7,13,19 * * *";

/**
 * OpenStreetMap residential, commercial, and retail land within this many metres
 * drops a point as urban. 500 m is one VIIRS pixel (375 m) plus the geolocation margin.
 * WorldCover class 50 uses BUILT_UP_BUFFER_M, not this radius.
 */
export const URBAN_BUFFER_M = 500;

/**
 * WorldCover class 50 within this many metres drops a point as urban.
 * The 2026-10-20 ground-truth set loses one documented fire (Tràm Chim, 11 June 2024)
 * when this radius is 500 m: the only forest detection is 432 m from class 50 and
 * more than 3 km from any OSM urban polygon. That 400–500 m band is 6,386 public
 * forest pixels. 400 m keeps that fire and matches the earlier built-up mask.
 */
export const BUILT_UP_BUFFER_M = 400;

/**
 * OpenStreetMap industrial land, factories, power plants, and named
 * KCN/KCX/CCN polygons. 1 km is the top of the 500 m–1 km industrial range:
 * a VIIRS pixel beside a plant fence still lands inside it.
 */
export const INDUSTRIAL_BUFFER_M = 1000;

/**
 * Static heat (kilns, mills, power plants) repeats on one VIIRS pixel.
 * `111320 / 375` matches the SQL cell key. Thresholds are the gap in the
 * 2021–2026 D1 histogram: public forest cells almost never reach 12 distinct
 * days across 3 years unless the days are the February–April burn season.
 */
export const STATIC_CELL_SCALE = 111_320 / 375;
export const STATIC_MIN_DAYS = 12;
export const STATIC_MIN_YEARS = 3;
export const STATIC_BURN_MAX_SHARE = 0.5;

/** A news match at or above this score is public. Province plus a weak date is not enough. */
export const NEWS_MATCH_THRESHOLD = 0.75;

/**
 * The current map is 24 hours, 7 days, and 30 days. Those windows span at most
 * 31 UTC midnights (the 30-day preset includes today). A longer read is history.
 */
export const CURRENT_MAP_DAYS = 31;

/** Article date against the cluster's first and last detection, inclusive. */
export const NEWS_DATE_WINDOW_DAYS = 3;

/**
 * A named town is close to a cluster inside this radius.
 * Commune centers sit a few kilometres from a fire on their edge.
 * 25 km stays inside one district. It does not cover a whole province.
 */
export const NEWS_PLACE_RADIUS_KM = 25;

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

/** CSV of product id and the dates FIRMS actually has. The key is a path segment. */
export const FIRMS_AVAILABILITY_ENDPOINT = "https://firms.modaps.eosdis.nasa.gov/api/data_availability/csv";

export const SQL_ROWS_PER_STATEMENT = 40;
export const SQL_STATEMENTS_PER_FILE = 200;
/**
 * D1 platform limits (Enterprise included): a statement is at most 100 KB and
 * one `wrangler d1 execute --file` import is at most 5 GB. Stay under both.
 */
export const SQL_MAX_STATEMENT_BYTES = 90_000;
export const SQL_MAX_FILE_BYTES = 8_000_000;

/** Written on every FWI grid that was computed from Open-Meteo weather. */
export const OPEN_METEO_ATTRIBUTION =
  "Weather data by Open-Meteo.com (https://open-meteo.com/), CC BY 4.0";

/** ESA WorldCover 2021 v200, 10 m, EPSG:4326. One pixel is 1/12000 degree. */
export const WORLDCOVER_PIXEL_DEG = 1 / 12_000;
export const WORLDCOVER_TILE_DEG = 3;
export const WORLDCOVER_MAP_VERSION = "v200/2021";
/** Tree cover and mangroves count as forest. Cropland is class 40. */
export const WORLDCOVER_FOREST_CLASSES = [10, 95] as const;
export const WORLDCOVER_CROPLAND_CLASS = 40;

/** Active-fire pixel footprint used for est_area_ha. Not a burned-area product. */
export const PIXEL_SIZE_M = {
  VIIRS: 375,
  MODIS: 1000,
} as const;

/** Inclusive date span allowed on detection and heat queries. */
export const API_MAX_RANGE_DAYS = 366;

/**
 * Inclusive span for `/api/stats`. The map asks for five years ending today,
 * about 1,800 days. 2,200 is the safety cap, including a fixed start in 2021
 * that the map no longer requests. A long window reads `province_daily_stats`
 * only when `province_daily_coverage` covers that window.
 */
export const API_MAX_STATS_RANGE_DAYS = 2_200;

export const API_DEFAULT_LIMIT = 5_000;

/** Hard cap so a 30-day window can take the newest rows without a 20k dump. */
export const API_MAX_LIMIT = 10_000;

/** Grid size in degrees for GET /api/heat. */
export const HEAT_CELLS = [0.1, 0.25, 0.5] as const;

export const HEAT_DEFAULT_CELL = 0.25;

/** Provinces with at least one detection in this window are in_scope. */
export const PROVINCE_SCOPE_YEARS = 5;

/** Same sentence as docs/LICENSES.md. Do not shorten it. */
export const FIRMS_ATTRIBUTION =
  "We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) (https://earthdata.nasa.gov/firms), part of NASA's Land, Atmosphere Near real-time Capability for Earth observations (LANCE) (https://earthdata.nasa.gov/lance) and NASA's Earth Science Data and Information System (ESDIS).";

/** Same sentence as docs/LICENSES.md. */
export const WORLDCOVER_ATTRIBUTION =
  "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium";

/** Same sentence as docs/LICENSES.md. The map adds the mosaic year when it knows it. */
export const SENTINEL_ATTRIBUTION = "Contains modified Copernicus Sentinel data";

/** Same sentence as docs/LICENSES.md. Shown when terrain tiles are served. */
export const DEM_ATTRIBUTION =
  "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The Copernicus DEM is provided without warranty of any kind, either express or implied, including fitness for a particular purpose. Neither the European Union nor ESA nor the data providers are liable for any use of the Copernicus DEM.";
