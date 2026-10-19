import { CLUSTER, PIXEL_SIZE_M } from "../config.ts";
import { eventIdFromMembers } from "../ids.ts";
import type { Detection, EventDailyStat, FireEvent } from "../types.ts";
import { haversineKm } from "./geo.ts";

/**
 * Union of instrument pixel footprints.
 * VIIRS I-band is 375 m (14.0625 ha). MODIS is 1 km (100 ha).
 * Overlapping detections of the same instrument share a cell and count once.
 * This is an active-fire footprint, not a burned-area estimate (dNBR / MCD64A1
 * are a later step). Label it as an estimate in the UI.
 */
export function estAreaHa(detections: readonly Detection[]): number {
  const seen = new Set<string>();
  let hectares = 0;
  for (const detection of detections) {
    const sizeM = detection.instrument.toUpperCase() === "MODIS" ? PIXEL_SIZE_M.MODIS : PIXEL_SIZE_M.VIIRS;
    const dLat = sizeM / 111_320;
    const cos = Math.cos((detection.lat * Math.PI) / 180);
    const dLon = sizeM / (111_320 * Math.max(0.2, cos));
    const key = `${detection.instrument.toUpperCase()}:${Math.round(detection.lat / dLat)}:${Math.round(detection.lon / dLon)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hectares += (sizeM * sizeM) / 10_000;
  }
  return hectares;
}

export function buildEvent(
  members: readonly Detection[],
  id: string,
  epsKm: number = CLUSTER.epsKm,
  epsHours: number = CLUSTER.epsHours,
): FireEvent {
  if (members.length === 0) throw new Error("cannot build an event with no detections");
  let start = members[0].acq_datetime_utc;
  let end = start;
  let sumLat = 0;
  let sumLon = 0;
  let west = members[0].lon;
  let east = west;
  let south = members[0].lat;
  let north = south;
  let maxFrp: number | null = null;
  let sumFrp = 0;
  for (const detection of members) {
    if (detection.acq_datetime_utc < start) start = detection.acq_datetime_utc;
    if (detection.acq_datetime_utc > end) end = detection.acq_datetime_utc;
    sumLat += detection.lat;
    sumLon += detection.lon;
    if (detection.lon < west) west = detection.lon;
    if (detection.lon > east) east = detection.lon;
    if (detection.lat < south) south = detection.lat;
    if (detection.lat > north) north = detection.lat;
    if (detection.frp != null && Number.isFinite(detection.frp)) {
      sumFrp += detection.frp;
      if (maxFrp == null || detection.frp > maxFrp) maxFrp = detection.frp;
    }
  }
  return {
    id,
    start,
    end,
    centroid: { lat: sumLat / members.length, lon: sumLon / members.length },
    bbox: { west, south, east, north },
    detection_count: members.length,
    max_frp: maxFrp,
    sum_frp: sumFrp,
    est_area_ha: estAreaHa(members),
    province: null,
    detection_ids: members.map((detection) => detection.id).sort(),
    cluster_eps_km: epsKm,
    cluster_eps_hours: epsHours,
  };
}

export function dailyStats(event: FireEvent, members: readonly Detection[]): EventDailyStat[] {
  const byDay = new Map<string, Detection[]>();
  for (const detection of members) {
    const day = detection.acq_datetime_utc.slice(0, 10);
    const list = byDay.get(day);
    if (list) list.push(detection);
    else byDay.set(day, [detection]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, group]) => {
      let maxFrp: number | null = null;
      let sumFrp = 0;
      for (const detection of group) {
        if (detection.frp != null && Number.isFinite(detection.frp)) {
          sumFrp += detection.frp;
          if (maxFrp == null || detection.frp > maxFrp) maxFrp = detection.frp;
        }
      }
      const shown = group.every((row) => "filter_reason" in row) ? group.filter(isPublicDetection) : null;
      let publicMax: number | null = null;
      let publicSum = 0;
      if (shown) {
        for (const detection of shown) {
          if (detection.frp != null && Number.isFinite(detection.frp)) {
            publicSum += detection.frp;
            if (publicMax == null || detection.frp > publicMax) publicMax = detection.frp;
          }
        }
      }
      return {
        event_id: event.id,
        day,
        detection_count: group.length,
        max_frp: maxFrp,
        sum_frp: sumFrp,
        est_area_ha: estAreaHa(group),
        public_detection_count: shown ? shown.length : null,
        public_sum_frp: shown ? publicSum : null,
        public_max_frp: shown ? (publicMax ?? 0) : null,
      };
    });
}

function isPublicDetection(detection: Detection): boolean {
  // Same predicate as the public read and the rebuild SQL: a stored province, no filter reason,
  // and WorldCover tree cover or mangrove when the class is present.
  // Undefined means the column was not loaded. Null is not public.
  if (detection.province == null) return false;
  if (detection.filter_reason != null && detection.filter_reason !== "") return false;
  if (detection.landcover_class === undefined) return true;
  return detection.landcover_class === 10 || detection.landcover_class === 95;
}

export function defaultEventId(members: readonly Detection[]): string {
  return eventIdFromMembers(members.map((detection) => detection.id));
}

/** Exported for tests that want a distance without importing geo directly. */
export { haversineKm };
