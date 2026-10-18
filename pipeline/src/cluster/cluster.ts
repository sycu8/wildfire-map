import { CLUSTER } from "../config.ts";
import type { Detection, FireEvent } from "../types.ts";
import { haversineKm } from "./geo.ts";
import { buildEvent, defaultEventId } from "./stats.ts";

export interface ClusterOptions {
  epsKm?: number;
  epsHours?: number;
  /**
   * When set, a cluster that overlaps existing events keeps one of those ids
   * (the id shared by the most member detections; ties break lexicographically).
   * Clusters with no previous id get a deterministic hash id.
   */
  previousEventId?: (detectionId: string) => string | undefined;
}

export interface ClusterResult {
  events: FireEvent[];
  /** Previous event ids that appeared on the input and were not reused. */
  retiredEventIds: string[];
  /** Previous event ids that appeared on the input, including ones that were reused. */
  touchedEventIds: string[];
}

/**
 * Single-linkage clustering inside a space-time window.
 * Points are sorted by time. A grid index holds only the points still inside
 * the time window, so a multi-year backfill stays near-linear in the number
 * of detections. Transitive links are kept in a union-find that outlives the
 * time window, so a fire that burns for several days stays one event.
 */
export function clusterDetections(
  input: readonly Detection[],
  options: ClusterOptions = {},
): ClusterResult {
  const epsKm = options.epsKm ?? CLUSTER.epsKm;
  const epsHours = options.epsHours ?? CLUSTER.epsHours;
  const epsMs = epsHours * 3_600_000;
  const detections = input.slice().sort((a, b) => {
    const byTime = a.acq_datetime_utc.localeCompare(b.acq_datetime_utc);
    return byTime !== 0 ? byTime : a.id.localeCompare(b.id);
  });
  const n = detections.length;
  if (n === 0) return { events: [], retiredEventIds: [], touchedEventIds: [] };

  const parent = new Uint32Array(n);
  const rank = new Uint8Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;

  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== root) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    let ra = find(a);
    let rb = find(b);
    if (ra === rb) return;
    if (rank[ra] < rank[rb]) [ra, rb] = [rb, ra];
    parent[rb] = ra;
    if (rank[ra] === rank[rb]) rank[ra]++;
  };

  // Cell ~0.02° is about 2.2 km, larger than epsKm, so a 3×3 neighbourhood
  // covers every pair that can be within 1.5 km.
  const cell = 0.02;
  const index = new Map<string, number[]>();
  const cellOf = (lat: number, lon: number): string =>
    `${Math.floor(lat / cell)}:${Math.floor(lon / cell)}`;
  const times = detections.map((detection) => Date.parse(detection.acq_datetime_utc));

  const remove = (point: number): void => {
    const key = cellOf(detections[point].lat, detections[point].lon);
    const bucket = index.get(key);
    if (!bucket) return;
    const at = bucket.indexOf(point);
    if (at >= 0) bucket.splice(at, 1);
  };

  let left = 0;
  for (let i = 0; i < n; i++) {
    const time = times[i];
    while (left < i && time - times[left] > epsMs) {
      remove(left);
      left++;
    }
    const ix = Math.floor(detections[i].lat / cell);
    const iy = Math.floor(detections[i].lon / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = index.get(`${ix + dx}:${iy + dy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (time - times[j] > epsMs) continue;
          if (
            haversineKm(detections[i].lat, detections[i].lon, detections[j].lat, detections[j].lon) <=
            epsKm
          ) {
            union(i, j);
          }
        }
      }
    }
    const key = cellOf(detections[i].lat, detections[i].lon);
    const bucket = index.get(key);
    if (bucket) bucket.push(i);
    else index.set(key, [i]);
  }

  const groups = new Map<number, Detection[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(detections[i]);
    else groups.set(root, [detections[i]]);
  }

  const touched = new Set<string>();
  const events: FireEvent[] = [];
  for (const members of groups.values()) {
    const counts = new Map<string, number>();
    if (options.previousEventId) {
      for (const detection of members) {
        const previous = options.previousEventId(detection.id);
        if (!previous) continue;
        touched.add(previous);
        counts.set(previous, (counts.get(previous) ?? 0) + 1);
      }
    }
    let id = defaultEventId(members);
    if (counts.size > 0) {
      let best = "";
      let bestCount = -1;
      for (const [eventId, count] of counts) {
        if (count > bestCount || (count === bestCount && eventId < best)) {
          best = eventId;
          bestCount = count;
        }
      }
      id = best;
    }
    events.push(buildEvent(members, id, epsKm, epsHours));
  }
  events.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  const reused = new Set(events.map((event) => event.id));
  const retiredEventIds = [...touched].filter((id) => !reused.has(id)).sort();
  return { events, retiredEventIds, touchedEventIds: [...touched].sort() };
}
