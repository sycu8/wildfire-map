import { describe, expect, it } from "vitest";
import { detectionToClassified, dropReason } from "../src/filter/public.ts";
import type { Detection } from "../src/types.ts";
import { isStaticCell, qualifyingStaticCells, staticCell } from "../src/filter/static-heat.ts";
import { buildMaskIndex, maskHit, nearestMaskFeature } from "../src/urban/geom.ts";
import { buildOsmIndex, nearestOsmMetres, osmPlacesFromOverpass } from "../src/urban/osm.ts";
import { maskStatements, urbanMaskStatements } from "../src/urban/sql.ts";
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
    const [industrial] = maskStatements(["kcn"], "industrial");
    expect(industrial).toContain("THEN 'industrial'");
    expect(industrial).toContain("near_built_up = 1");
    const [heat] = maskStatements(["kiln"], "static");
    expect(heat).toContain("THEN 'static'");
    expect(heat).not.toContain("near_built_up");
  });

  it("drops a point inside an industrial polygon and a residential buffer, and keeps a forest point", () => {
    const index = buildMaskIndex([
      {
        k: "zone",
        n: "KCN Hòa Khánh",
        rings: [[[105.0, 16.0], [105.02, 16.0], [105.02, 16.02], [105.0, 16.02], [105.0, 16.0]]],
      },
      {
        k: "residential",
        n: "Phường",
        rings: [[[108.0, 16.0], [108.01, 16.0], [108.01, 16.01], [108.0, 16.01], [108.0, 16.0]]],
      },
    ]);
    expect(maskHit(index, 16.01, 105.01)?.reason).toBe("industrial");
    expect(maskHit(index, 16.01, 105.01)?.name).toBe("KCN Hòa Khánh");
    expect(nearestMaskFeature(index, 16.01, 105.01)?.name).toBe("KCN Hòa Khánh");
    const edge = maskHit(index, 16.025, 105.01);
    expect(edge?.reason).toBe("industrial");
    expect(edge?.metres ?? 0).toBeGreaterThan(0);
    expect(edge?.metres ?? 9999).toBeLessThan(1000);
    expect(maskHit(index, 16.2, 105.2)).toBeNull();
    const residential = maskHit(index, 16.012, 108.005);
    expect(residential?.reason).toBe("urban");
    const forest = {
      id: "forest",
      lat: 16.2,
      lon: 105.2,
      frp: 4,
      confidence: "n",
      satellite: "N",
      acq_datetime_utc: "2024-03-01T00:00:00Z",
      province_code: "48",
      landcover_class: 10,
    };
    expect(dropReason({ ...forest, mask_reason: "industrial" }, new Set())).toBe("industrial");
    expect(dropReason({ ...forest, mask_reason: "urban" }, new Set())).toBe("urban");
    expect(dropReason(forest, new Set())).toBeNull();
    expect(dropReason({ ...forest, commune_kind: "phuong" }, new Set())).toBe("urban_unit");
    expect(dropReason({ ...forest, district_kind: "thi_tran" }, new Set())).toBe("urban_unit");
    expect(dropReason({ ...forest, commune_kind: "xa", district_kind: "huyen" }, new Set())).toBeNull();
    expect(dropReason({ ...forest, commune_kind: "phuong", news_verified: true }, new Set())).toBeNull();
    expect(dropReason({ ...forest, admin_urban: true }, new Set())).toBe("urban_unit");
    expect(dropReason({ ...forest, admin_urban: true, news_verified: true }, new Set())).toBeNull();
    const dungQuat = detectionToClassified({
      id: "dung-quat",
      satellite: "N",
      instrument: "VIIRS",
      acq_datetime_utc: "2024-06-01T00:00:00Z",
      lat: 15.37813,
      lon: 108.80082,
      frp: 12,
      confidence: "n",
      brightness: null,
      daynight: "D",
      source: "VIIRS_SNPP_NRT",
      type: 0,
      scan: null,
      track: null,
      version: null,
      brightness_2: null,
      landcover_class: 10,
      province: "48",
    } satisfies Detection);
    expect(dropReason(dungQuat, new Set())).toBe("industrial");
  });

  it("keeps a burn-season cell and drops a kiln that repeats across years", () => {
    const kiln = Array.from({ length: 12 }, (_, index) => ({
      lat: 15.37,
      lon: 108.8,
      day: `${2021 + (index % 4)}-06-${String(index + 1).padStart(2, "0")}`,
    }));
    const season = [2021, 2022, 2023, 2024].flatMap((year) =>
      [2, 3, 4].map((month) => ({ lat: 14.2, lon: 108.2, day: `${year}-${String(month).padStart(2, "0")}-10` })),
    );
    const cells = qualifyingStaticCells([...kiln, ...season]);
    expect(cells.has(staticCell(15.37, 108.8))).toBe(true);
    expect(cells.has(staticCell(14.2, 108.2))).toBe(false);
    expect(isStaticCell(16, 108)).toBe(false);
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
