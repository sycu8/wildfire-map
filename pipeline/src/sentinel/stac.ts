import { STAC_CLOUD_COVER_MAX, STAC_COLLECTION, STAC_SEARCH_URL, STAC_WINDOW_DAYS, USER_AGENT } from "../config.ts";
import type { BeforeAfterImagery, BBox, FireEvent, SentinelScene } from "../types.ts";
import { addDays } from "../fwi/series.ts";
import { withDeadline } from "../net/deadline.ts";

export interface StacWindows {
  before: [string, string];
  after: [string, string];
}

/** Before: [start-N, start). After: (end, end+N]. Dates are UTC calendar days. */
export function imageryWindows(event: Pick<FireEvent, "start" | "end">, days = STAC_WINDOW_DAYS): StacWindows {
  const startDay = event.start.slice(0, 10);
  const endDay = event.end.slice(0, 10);
  return {
    before: [addDays(startDay, -days), startDay],
    after: [addDays(endDay, 1), addDays(endDay, days)],
  };
}

export function eventSearchBbox(event: Pick<FireEvent, "bbox">, padDeg = 0.05): BBox {
  return {
    west: event.bbox.west - padDeg,
    south: event.bbox.south - padDeg,
    east: event.bbox.east + padDeg,
    north: event.bbox.north + padDeg,
  };
}

export function stacSearchBody(bbox: BBox, start: string, end: string, cloudCoverMax: number): Record<string, unknown> {
  return {
    collections: [STAC_COLLECTION],
    bbox: [bbox.west, bbox.south, bbox.east, bbox.north],
    datetime: `${start}T00:00:00Z/${end}T23:59:59Z`,
    query: { "eo:cloud_cover": { lte: cloudCoverMax } },
    limit: 20,
    sortby: [{ field: "properties.eo:cloud_cover", direction: "asc" }],
  };
}

interface StacAsset {
  href?: string;
}

interface StacFeature {
  id?: string;
  bbox?: number[];
  properties?: {
    datetime?: string | null;
    "eo:cloud_cover"?: number;
    platform?: string;
  };
  assets?: Record<string, StacAsset>;
}

export function scenesFromStac(body: unknown): SentinelScene[] {
  if (!body || typeof body !== "object") return [];
  const features = (body as { features?: StacFeature[] }).features;
  if (!Array.isArray(features)) return [];
  const scenes: SentinelScene[] = [];
  for (const feature of features) {
    const datetime = feature.properties?.datetime;
    const cloud = feature.properties?.["eo:cloud_cover"];
    const bbox = feature.bbox;
    if (!feature.id || !datetime || cloud == null || !bbox || bbox.length < 4) continue;
    const assets = feature.assets ?? {};
    scenes.push({
      id: feature.id,
      datetime,
      cloud_cover: cloud,
      bbox: [bbox[0], bbox[1], bbox[2], bbox[3]],
      platform: feature.properties?.platform ?? null,
      visual_href: assets.visual?.href ?? null,
      swir_href: assets.swir22?.href ?? assets.swir16?.href ?? null,
      thumbnail_href: assets.thumbnail?.href ?? null,
    });
  }
  return scenes;
}

/**
 * Lowest cloud cover wins. Ties go to the scene closest to the fire:
 * before-scenes prefer the latest datetime, after-scenes the earliest.
 */
export function pickScene(scenes: readonly SentinelScene[], side: "before" | "after"): SentinelScene | null {
  if (scenes.length === 0) return null;
  return scenes.slice().sort((a, b) => {
    if (a.cloud_cover !== b.cloud_cover) return a.cloud_cover - b.cloud_cover;
    const byTime = a.datetime.localeCompare(b.datetime);
    return side === "before" ? -byTime : byTime;
  })[0];
}

export async function lookupBeforeAfter(
  fetchImpl: typeof fetch,
  event: FireEvent,
  options: { cloudCoverMax?: number; windowDays?: number } = {},
): Promise<BeforeAfterImagery> {
  const cloudCoverMax = options.cloudCoverMax ?? STAC_CLOUD_COVER_MAX;
  const windows = imageryWindows(event, options.windowDays ?? STAC_WINDOW_DAYS);
  const bbox = eventSearchBbox(event);
  const beforeScenes = await search(fetchImpl, bbox, windows.before, cloudCoverMax);
  const afterScenes = await search(fetchImpl, bbox, windows.after, cloudCoverMax);
  return {
    event_id: event.id,
    before: pickScene(beforeScenes, "before"),
    after: pickScene(afterScenes, "after"),
    bbox: [bbox.west, bbox.south, bbox.east, bbox.north],
    before_window: windows.before,
    after_window: windows.after,
    cloud_cover_max: cloudCoverMax,
  };
}

async function search(
  fetchImpl: typeof fetch,
  bbox: BBox,
  window: [string, string],
  cloudCoverMax: number,
): Promise<SentinelScene[]> {
  const body = await withDeadline(async (signal) => {
    const response = await fetchImpl(STAC_SEARCH_URL, {
      signal,
      method: "POST",
      headers: {
        "user-agent": USER_AGENT,
        "content-type": "application/json",
        accept: "application/geo+json",
      },
      body: JSON.stringify(stacSearchBody(bbox, window[0], window[1], cloudCoverMax)),
    });
    if (!response.ok) throw new Error(`Sentinel-2 STAC search failed: HTTP ${response.status}`);
    return response.json();
  }, 20_000);
  return scenesFromStac(body).filter((scene) => {
    const day = scene.datetime.slice(0, 10);
    return scene.cloud_cover <= cloudCoverMax && day >= window[0] && day <= window[1];
  });
}
