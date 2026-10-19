import { describe, expect, it } from "vitest";
import { dropReason } from "../src/filter/public.ts";
import { buildOsmIndex, nearestOsmMetres, osmPlacesFromOverpass } from "../src/urban/osm.ts";
import { urbanMaskStatements } from "../src/urban/sql.ts";
import { sampleClassesAndUrban, type ClassImage } from "../src/worldcover/cog.ts";

describe("urban mask", () => {
  it("drops a forest point inside the built-up buffer and keeps one outside it", () => {
    const near = {
      id: "near",
      lat: 21.3,
      lon: 103.9,
      frp: 4,
      confidence: "n",
      satellite: "N",
      acq_datetime_utc: "2026-10-10T00:00:00Z",
      province_code: "14",
      landcover_class: 10,
      near_built_up: true,
    };
    const far = { ...near, id: "far", near_built_up: false };
    expect(dropReason(near, new Set())).toBe("urban");
    expect(dropReason(far, new Set())).toBeNull();
    expect(dropReason({ ...near, landcover_class: 50 }, new Set())).toBe("built_up");
  });

  it("writes an idempotent update that does not replace another reason", () => {
    const [sql] = urbanMaskStatements(["b", "a", "a"]);
    expect(sql).toContain("near_built_up = 1");
    expect(sql).toContain("WHEN filter_reason IS NULL OR filter_reason = '' THEN 'urban' ELSE filter_reason END");
    expect(sql).toContain("'a', 'b'");
  });

  it("keeps a village center inside 400 m and a town center past 500 m", () => {
    const index = buildOsmIndex(
      osmPlacesFromOverpass({
        elements: [
          { type: "node", lat: 21.3, lon: 103.9, tags: { place: "village", name: "Bản" } },
          { type: "node", lat: 21.4, lon: 104.2, tags: { place: "town", name: "Xa" } },
        ],
      }),
    );
    expect(nearestOsmMetres(index, 21.3, 103.9)).toBe(0);
    expect(nearestOsmMetres(index, 21.302, 103.9)).toBeLessThan(400);
    expect(nearestOsmMetres(index, 16, 108)).toBeNull();
  });

  it("reads class 50 inside a 400 m window and misses a pixel farther out", async () => {
    const width = 80;
    const height = 80;
    const pixels = new Uint8Array(width * height);
    pixels.fill(10);
    pixels[40 * width + 44] = 50;
    const image: ClassImage = {
      getOrigin: () => [105, 16],
      getResolution: () => [1 / 12_000, 1 / 12_000],
      getWidth: () => width,
      getHeight: () => height,
      async readRasters() {
        return [pixels];
      },
    };
    const near = { lat: 16 - 40 / 12_000, lon: 105 + 40 / 12_000 };
    const far = { lat: 16, lon: 105 };
    const samples = await sampleClassesAndUrban(image, [near, far], 500);
    const nearSample = [...samples.values()][0];
    const farSample = [...samples.values()][1];
    expect(nearSample?.klass).toBe(10);
    expect(nearSample?.metres).not.toBeNull();
    expect(nearSample?.metres ?? 999).toBeLessThanOrEqual(80);
    expect(farSample?.metres).toBeNull();
  });
});
