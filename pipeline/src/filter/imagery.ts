import { addDays } from "../fwi/series.ts";
import type { BeforeAfterImagery, SentinelScene } from "../types.ts";

/**
 * Before/after pictures.
 * Sentinel-2 picks already stored by the cron win.
 * Otherwise NASA GIBS true-color (public domain). No Google, Esri, or Bing tiles.
 */
export interface ImageryThumb {
  source: "sentinel-2" | "gibs";
  date: string;
  url: string;
  thumbnail_url: string;
}

export interface ImageryPair {
  before: ImageryThumb;
  after: ImageryThumb;
}

const GIBS_WMS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
const GIBS_LAYER = "VIIRS_SNPP_CorrectedReflectance_TrueColor";
const GIBS_ACK =
  "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).";

export function gibsAttribution(): string {
  return GIBS_ACK;
}

/** Small JPEG around the point. EPSG:4326 bbox order is south,west,north,east. */
export function gibsThumbnail(lat: number, lon: number, day: string, padDeg = 0.15): string {
  const south = trim(lat - padDeg);
  const north = trim(lat + padDeg);
  const west = trim(lon - padDeg);
  const east = trim(lon + padDeg);
  const params = new URLSearchParams({
    SERVICE: "WMS",
    REQUEST: "GetMap",
    VERSION: "1.3.0",
    LAYERS: GIBS_LAYER,
    FORMAT: "image/jpeg",
    TRANSPARENT: "FALSE",
    WIDTH: "256",
    HEIGHT: "256",
    CRS: "EPSG:4326",
    BBOX: `${south},${west},${north},${east}`,
    TIME: day,
  });
  return `${GIBS_WMS}?${params.toString()}`;
}

/** Yesterday UTC. A GIBS tile for today or later is black. */
export function latestGibsDay(now = new Date()): string {
  return addDays(now.toISOString().slice(0, 10), -1);
}

export function clampGibsDay(day: string, now = new Date()): string {
  const latest = latestGibsDay(now);
  return day > latest ? latest : day;
}

export function gibsPair(lat: number, lon: number, acqUtc: string, now = new Date()): ImageryPair {
  const day = acqUtc.slice(0, 10);
  const before = clampGibsDay(addDays(day, -1), now);
  const after = clampGibsDay(addDays(day, 1), now);
  return {
    before: gibsThumb(before, lat, lon),
    after: gibsThumb(after, lat, lon),
  };
}

function gibsThumb(day: string, lat: number, lon: number): ImageryThumb {
  const url = gibsThumbnail(lat, lon, day);
  return { source: "gibs", date: day, url, thumbnail_url: url };
}

export function chooseImagery(
  stored: BeforeAfterImagery | null,
  lat: number,
  lon: number,
  acqUtc: string,
  now = new Date(),
): ImageryPair {
  const fallback = gibsPair(lat, lon, acqUtc, now);
  if (!stored) return fallback;
  return {
    before: sceneThumb(stored.before) ?? fallback.before,
    after: sceneThumb(stored.after) ?? fallback.after,
  };
}

export function parseStoredImagery(value: unknown): BeforeAfterImagery | null {
  const body = typeof value === "string" ? parseJson(value) : value;
  if (!body || typeof body !== "object") return null;
  const record = body as Partial<BeforeAfterImagery>;
  if (!("before" in record) && !("after" in record)) return null;
  return {
    event_id: typeof record.event_id === "string" ? record.event_id : "",
    before: sceneOrNull(record.before),
    after: sceneOrNull(record.after),
    bbox: Array.isArray(record.bbox) ? (record.bbox as BeforeAfterImagery["bbox"]) : [0, 0, 0, 0],
    before_window: Array.isArray(record.before_window) ? (record.before_window as [string, string]) : ["", ""],
    after_window: Array.isArray(record.after_window) ? (record.after_window as [string, string]) : ["", ""],
    cloud_cover_max: typeof record.cloud_cover_max === "number" ? record.cloud_cover_max : 0,
  };
}

function sceneThumb(scene: SentinelScene | null): ImageryThumb | null {
  if (!scene) return null;
  const url = httpsUrl(scene.thumbnail_href) ?? httpsUrl(scene.visual_href);
  if (!url) return null;
  const date = scene.datetime.slice(0, 10);
  return { source: "sentinel-2", date, url, thumbnail_url: httpsUrl(scene.thumbnail_href) ?? url };
}

function sceneOrNull(value: unknown): SentinelScene | null {
  if (!value || typeof value !== "object") return null;
  const scene = value as Partial<SentinelScene>;
  if (typeof scene.datetime !== "string") return null;
  return {
    id: typeof scene.id === "string" ? scene.id : "",
    datetime: scene.datetime,
    cloud_cover: typeof scene.cloud_cover === "number" ? scene.cloud_cover : 0,
    bbox: Array.isArray(scene.bbox) ? (scene.bbox as SentinelScene["bbox"]) : [0, 0, 0, 0],
    platform: typeof scene.platform === "string" ? scene.platform : null,
    visual_href: typeof scene.visual_href === "string" ? scene.visual_href : null,
    swir_href: typeof scene.swir_href === "string" ? scene.swir_href : null,
    thumbnail_href: typeof scene.thumbnail_href === "string" ? scene.thumbnail_href : null,
  };
}

function httpsUrl(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("https://")) return null;
  return value;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function trim(value: number): string {
  return (Math.round(value * 1e4) / 1e4).toFixed(4);
}
