import { describe, expect, it } from "vitest";
import { communeAt, communeCandidateCount } from "../src/admin/commune-polygons.ts";

/**
 * Đặc khu Vân Đồn is 608 islands inside one unit box. A unit-level ring test
 * walks every island for each point in that box and was the ingest CPU spike.
 * The per-polygon index must keep the candidate set small.
 */
describe("commune lookup CPU", () => {
  it("keeps the known xã, phường, and thị xã labels", () => {
    expect(communeAt(18.8993, 105.5344)?.vi).toBe("Xã Tân Châu");
    expect(communeAt(16.07, 108.22)?.kind).toBe("phuong");
    expect(communeAt(22.3493, 103.8482)?.district?.kind).toBe("thi_xa");
    expect(communeAt(16.2, 105.2)).toBeNull();
    expect(communeAt(20.8, 107.41)?.vi).toBe("Đặc khu Vân Đồn");
  });

  it("bbox-filters islands so a Vân Đồn lookup does not scan the whole unit", () => {
    let points = 0;
    let candidates = 0;
    let max = 0;
    const started = performance.now();
    for (let lat = 20.72; lat <= 21.27; lat += 0.02) {
      for (let lon = 107.29; lon <= 107.69; lon += 0.02) {
        const count = communeCandidateCount(lat, lon);
        points += 1;
        candidates += count;
        if (count > max) max = count;
        communeAt(lat, lon);
      }
    }
    const elapsed = performance.now() - started;
    expect(points).toBeGreaterThan(400);
    expect(max).toBeLessThanOrEqual(16);
    expect(candidates).toBeLessThan(2_000);
    expect(elapsed).toBeLessThan(200);
  });
});
