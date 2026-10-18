import { describe, expect, it } from "vitest";
import { imageryWindows, lookupBeforeAfter, pickScene, scenesFromStac, stacSearchBody } from "../src/sentinel/stac.ts";
import type { FireEvent } from "../src/types.ts";
import { readFixture } from "./helpers.ts";

const event: FireEvent = {
  id: "evt_test",
  start: "2024-03-01T00:00:00Z",
  end: "2024-03-02T12:00:00Z",
  centroid: { lat: 16, lon: 108 },
  bbox: { west: 107.98, south: 15.98, east: 108.02, north: 16.02 },
  detection_count: 2,
  max_frp: 10,
  sum_frp: 15,
  est_area_ha: 14,
  province: null,
  detection_ids: ["a", "b"],
  cluster_eps_km: 1.5,
  cluster_eps_hours: 36,
};

describe("Sentinel-2 STAC", () => {
  it("builds a before/after search and picks the clearer scenes from the fixture", () => {
    const windows = imageryWindows(event, 30);
    expect(windows.before).toEqual(["2024-01-31", "2024-03-01"]);
    expect(windows.after).toEqual(["2024-03-03", "2024-04-01"]);
    const body = stacSearchBody(event.bbox, windows.before[0], windows.before[1], 30);
    expect(body.collections).toEqual(["sentinel-2-l2a"]);
    expect(body.bbox).toEqual([107.98, 15.98, 108.02, 16.02]);

    const scenes = scenesFromStac(JSON.parse(readFixture("fixtures/stac/search.json")));
    const before = pickScene(
      scenes.filter((scene) => scene.datetime < "2024-03-01" && scene.cloud_cover <= 30),
      "before",
    );
    const after = pickScene(
      scenes.filter((scene) => scene.datetime > "2024-03-02" && scene.cloud_cover <= 30),
      "after",
    );
    expect(before?.id).toBe("S2A_before_clear");
    expect(before?.visual_href).toBe("https://example.invalid/visual-before.tif");
    expect(before?.swir_href).toContain("swir-before");
    expect(after?.id).toBe("S2A_after_clearer_later");
    expect(after?.cloud_cover).toBe(3);
  });

  it("returns a typed before/after result from a stubbed search", async () => {
    const payload = readFixture("fixtures/stac/search.json");
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      expect(url).toBe("https://earth-search.aws.element84.com/v1/search");
      expect(init?.method).toBe("POST");
      return new Response(payload, { status: 200, headers: { "content-type": "application/json" } });
    };
    const result = await lookupBeforeAfter(fetchImpl, event);
    expect(result.event_id).toBe("evt_test");
    expect(result.before?.id).toBe("S2A_before_clear");
    expect(result.after?.id).toBe("S2A_after_clearer_later");
    expect(result.cloud_cover_max).toBe(30);
  });
});
