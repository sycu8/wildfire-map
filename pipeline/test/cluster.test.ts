import { describe, expect, it } from "vitest";
import { clusterDetections } from "../src/cluster/cluster.ts";
import { haversineKm } from "../src/cluster/geo.ts";
import { estAreaHa } from "../src/cluster/stats.ts";
import { detection } from "./helpers.ts";

function offsetNorth(lat: number, lon: number, km: number): { lat: number; lon: number } {
  return { lat: lat + km / 110.574, lon };
}

describe("space-time clustering", () => {
  it("merges detections inside 1.5 km and 36 h, including a chain longer than the window", () => {
    const a = detection({ id: "a", lat: 16, lon: 108, acq_datetime_utc: "2024-03-01T00:00:00Z" });
    const near = offsetNorth(16, 108, 1.2);
    expect(haversineKm(16, 108, near.lat, near.lon)).toBeLessThan(1.5);
    const b = detection({ id: "b", ...near, acq_datetime_utc: "2024-03-01T20:00:00Z" });
    const cPos = offsetNorth(near.lat, near.lon, 1.2);
    expect(haversineKm(16, 108, cPos.lat, cPos.lon)).toBeGreaterThan(1.5);
    const c = detection({ id: "c", ...cPos, acq_datetime_utc: "2024-03-02T16:00:00Z" });
    const far = detection({
      id: "far",
      lat: 16.2,
      lon: 108,
      acq_datetime_utc: "2024-03-01T01:00:00Z",
      frp: 4,
    });
    const result = clusterDetections([c, far, a, b]);
    expect(result.events).toHaveLength(2);
    const chained = result.events.find((event) => event.detection_count === 3);
    expect(chained?.detection_ids).toEqual(["a", "b", "c"]);
    expect(chained?.max_frp).toBe(1);
    expect(chained?.province).toBeNull();
    expect(chained?.start).toBe("2024-03-01T00:00:00Z");
    expect(chained?.end).toBe("2024-03-02T16:00:00Z");
  });

  it("does not merge a pair just outside the distance or the time window", () => {
    const origin = detection({ id: "o", lat: 16, lon: 108, acq_datetime_utc: "2024-03-01T00:00:00Z" });
    const tooFarPos = offsetNorth(16, 108, 2);
    expect(haversineKm(16, 108, tooFarPos.lat, tooFarPos.lon)).toBeGreaterThan(1.5);
    const tooFar = detection({ id: "far", ...tooFarPos, acq_datetime_utc: "2024-03-01T01:00:00Z" });
    const tooLate = detection({ id: "late", lat: 16.001, lon: 108, acq_datetime_utc: "2024-03-02T12:01:00Z" });
    const result = clusterDetections([origin, tooFar, tooLate]);
    expect(result.events).toHaveLength(3);
  });

  it("keeps an existing event id when a new detection joins it", () => {
    const first = detection({ id: "a", lat: 16, lon: 108, acq_datetime_utc: "2024-03-01T00:00:00Z" });
    const initial = clusterDetections([first]);
    const previous = new Map<string, string>([[first.id, initial.events[0].id]]);
    const next = detection({ id: "b", lat: 16.005, lon: 108, acq_datetime_utc: "2024-03-01T06:00:00Z", frp: 9 });
    const again = clusterDetections([first, next], { previousEventId: (id) => previous.get(id) });
    expect(again.events).toHaveLength(1);
    expect(again.events[0].id).toBe(initial.events[0].id);
    expect(again.events[0].detection_count).toBe(2);
    expect(again.retiredEventIds).toEqual([]);
    expect(again.touchedEventIds).toEqual([initial.events[0].id]);
  });

  it("counts a VIIRS pixel once and a MODIS pixel as 100 ha", () => {
    const viirs = detection({ id: "v", lat: 16, lon: 108, acq_datetime_utc: "2024-03-01T00:00:00Z" });
    const sameCell = detection({
      id: "v2",
      lat: 16.0001,
      lon: 108,
      acq_datetime_utc: "2024-03-01T01:00:00Z",
    });
    expect(estAreaHa([viirs, sameCell])).toBeCloseTo(14.0625, 4);
    const modis = detection({
      id: "m",
      instrument: "MODIS",
      satellite: "Terra",
      lat: 16,
      lon: 108,
      acq_datetime_utc: "2024-03-01T02:00:00Z",
    });
    expect(estAreaHa([viirs, modis])).toBeCloseTo(114.0625, 4);
  });
});
