import type { Detection, FireEvent } from "../types.ts";

export interface GeoJsonFeature {
  type: "Feature";
  id: string;
  geometry: { type: "Point"; coordinates: [number, number] } | { type: "Polygon"; coordinates: [number, number][][] };
  properties: Record<string, string | number | null>;
}

export interface GeoJsonFeatureCollection {
  type: "FeatureCollection";
  features: GeoJsonFeature[];
}

export function eventsToGeoJson(events: readonly FireEvent[]): GeoJsonFeatureCollection {
  return {
    type: "FeatureCollection",
    features: events.map((event) => ({
      type: "Feature",
      id: event.id,
      geometry: { type: "Point", coordinates: [round6(event.centroid.lon), round6(event.centroid.lat)] },
      properties: {
        id: event.id,
        start: event.start,
        end: event.end,
        detection_count: event.detection_count,
        max_frp: event.max_frp,
        sum_frp: round4(event.sum_frp),
        est_area_ha: round4(event.est_area_ha),
        est_area_method: "active_fire_pixel_footprint_v1",
        province: event.province,
        forest_fraction: event.forest_fraction ?? null,
        dominant_landcover: event.dominant_landcover ?? null,
        cropland_burn: event.cropland_burn ?? null,
        bbox_west: event.bbox.west,
        bbox_south: event.bbox.south,
        bbox_east: event.bbox.east,
        bbox_north: event.bbox.north,
      },
    })),
  };
}

/** Detections as points, plus the event bbox as a polygon. */
export function eventDetailGeoJson(event: FireEvent, detections: readonly Detection[]): GeoJsonFeatureCollection {
  const ring: [number, number][] = [
    [event.bbox.west, event.bbox.south],
    [event.bbox.east, event.bbox.south],
    [event.bbox.east, event.bbox.north],
    [event.bbox.west, event.bbox.north],
    [event.bbox.west, event.bbox.south],
  ];
  const features: GeoJsonFeature[] = [
    {
      type: "Feature",
      id: `${event.id}-bbox`,
      geometry: { type: "Polygon", coordinates: [ring] },
      properties: { id: event.id, kind: "bbox", est_area_ha: round4(event.est_area_ha) },
    },
  ];
  for (const detection of detections) {
    features.push({
      type: "Feature",
      id: detection.id,
      geometry: { type: "Point", coordinates: [detection.lon, detection.lat] },
      properties: {
        id: detection.id,
        kind: "detection",
        event_id: event.id,
        satellite: detection.satellite,
        instrument: detection.instrument,
        acq_datetime_utc: detection.acq_datetime_utc,
        frp: detection.frp,
        confidence: detection.confidence,
        brightness: detection.brightness,
        daynight: detection.daynight,
        source: detection.source,
        landcover_class: detection.landcover_class ?? null,
        province: detection.province ?? null,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}
