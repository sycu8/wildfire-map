/**
 * Data shapes for the Vietnam wildfire pipeline.
 *
 * Detection is one satellite active-fire pixel (one FIRMS row).
 * FireEvent is a space-time cluster of detections.
 * NoonWeather is the local-noon observation the Canadian FWI system consumes.
 * FwiDaily is that observation plus the six FWI codes and a 5-level class.
 */

export interface Detection {
  id: string;
  satellite: string;
  instrument: string;
  /** ISO-8601 UTC, minute resolution, from FIRMS acq_date + acq_time. */
  acq_datetime_utc: string;
  lat: number;
  lon: number;
  frp: number | null;
  /** VIIRS letters (n/h/l) or MODIS 0–100, stored as the source text. */
  confidence: string;
  brightness: number | null;
  daynight: "D" | "N";
  /** Dataset id, e.g. VIIRS_SNPP_SP or MODIS_NRT. Not a column in the CSV. */
  source: string;
  /**
   * FIRMS fire type. 0 vegetation, 1 volcano, 2 other static land, 3 offshore.
   * Null when the file has no type column.
   */
  type: number | null;
  scan: number | null;
  track: number | null;
  version: string | null;
  /** VIIRS bright_ti5 or MODIS bright_t31. */
  brightness_2: number | null;
  /**
   * ESA WorldCover 2021 class at this point. Null until ingest or the fill script samples it.
   * 40 is cropland. 10 and 95 are the public forest classes.
   */
  landcover_class?: number | null;
  /**
   * Decision 19/2025/QĐ-TTg province code (the 34 units of Resolution 202/2025/QH15).
   * Null when the point is outside every province polygon. Set by the backfill import.
   */
  province?: string | null;
  /**
   * Stored drop reason. Absent when the column was not loaded.
   * Null means the row passed the filter.
   */
  filter_reason?: string | null;
  /**
   * True when the urban mask found built-up land within the buffer.
   * The firms cron sets this before insert. The SQL batches set the column.
   */
  near_built_up?: boolean;
}

export interface BBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface FireEvent {
  id: string;
  /** ISO-8601 UTC of the earliest member detection. */
  start: string;
  /** ISO-8601 UTC of the latest member detection. */
  end: string;
  centroid: { lat: number; lon: number };
  bbox: BBox;
  detection_count: number;
  max_frp: number | null;
  sum_frp: number;
  /**
   * Active-fire pixel footprint in hectares, not a dNBR burned area.
   * See `estAreaHa` in cluster/stats.ts.
   */
  est_area_ha: number;
  /**
   * Decision 19/2025/QĐ-TTg code of the province that contains the most member
   * detections. Null in open water. District stays null; it is not on this object.
   */
  province: string | null;
  /** Share of sampled members in WorldCover forest classes 10 and 95. Null if unsampled. */
  forest_fraction?: number | null;
  /** Majority WorldCover class across sampled members. Ties take the lower class code. */
  dominant_landcover?: number | null;
  /** 1 when the event is a cropland (class 40) burn. Null if unsampled. */
  cropland_burn?: number | null;
  detection_ids: string[];
  cluster_eps_km: number;
  cluster_eps_hours: number;
}

export interface EventDailyStat {
  event_id: string;
  /** UTC calendar day (FIRMS acq_date). */
  day: string;
  detection_count: number;
  max_frp: number | null;
  sum_frp: number;
  est_area_ha: number;
  /**
   * Members that stay on the public map. Null when filter_reason was not loaded.
   * A reader must not substitute detection_count for a null here.
   */
  public_detection_count?: number | null;
  public_sum_frp?: number | null;
  public_max_frp?: number | null;
}

/** Noon local standard time inputs required by the Canadian FWI system. */
export interface NoonWeather {
  cell_id: string;
  lat: number;
  lon: number;
  /** Asia/Ho_Chi_Minh calendar day, YYYY-MM-DD. */
  date: string;
  temp_c: number;
  rh_pct: number;
  /** 10 m wind, kilometres per hour. */
  wind_kmh: number;
  /** Precipitation in the 24 hours ending at local noon, millimetres. */
  precip_mm: number;
}

export interface FwiCodes {
  ffmc: number;
  dmc: number;
  dc: number;
  isi: number;
  bui: number;
  fwi: number;
}

export type FwiLevel = "low" | "moderate" | "high" | "very_high" | "extreme";

export type FwiKind = "era5" | "forecast";

export interface FwiCellState extends FwiCodes {
  cell_id: string;
  lat: number;
  lon: number;
  /** Local day the codes apply to (the noon that produced them). */
  day: string;
  temp_c: number | null;
  rh_pct: number | null;
  wind_kmh: number | null;
  precip_mm: number | null;
  class: FwiLevel;
}

export interface FwiDailyRow extends FwiCellState {
  kind: FwiKind;
}

export interface SentinelScene {
  id: string;
  datetime: string;
  cloud_cover: number;
  bbox: [number, number, number, number];
  platform: string | null;
  visual_href: string | null;
  swir_href: string | null;
  thumbnail_href: string | null;
}

export interface BeforeAfterImagery {
  event_id: string;
  before: SentinelScene | null;
  after: SentinelScene | null;
  bbox: [number, number, number, number];
  before_window: [string, string];
  after_window: [string, string];
  cloud_cover_max: number;
}

export interface GridCell {
  id: string;
  lat: number;
  lon: number;
}
