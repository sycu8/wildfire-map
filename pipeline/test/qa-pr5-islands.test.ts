import { describe, expect, it } from "vitest";
import { provinceCodeAt, provinceIndexFromGeoJson, type ProvinceIndex } from "../src/admin/provinces.ts";
import { readFixture } from "./helpers.ts";

interface IslandSample {
  name: string;
  lon: number;
  lat: number;
  province: string;
}

const BOUNDARIES = ["boundaries/vietnam_provinces_34.geojson", "boundaries/provinces_with_fires.geojson"] as const;

function indexOf(path: string): ProvinceIndex {
  return provinceIndexFromGeoJson(JSON.parse(readFixture(path)));
}

describe("WM5-ISLAND-01 coastal clip", () => {
  it("keeps the 16 sampled islands in their provinces", () => {
    const islands = (JSON.parse(readFixture("test/fixtures/islands/coastal-islands.json")) as { islands: IslandSample[] }).islands;
    expect(islands).toHaveLength(16);
    const misses: string[] = [];
    for (const path of BOUNDARIES) {
      const index = indexOf(path);
      for (const island of islands) {
        const got = provinceCodeAt(index, island.lon, island.lat);
        if (got !== island.province) misses.push(`${path} ${island.name} expected ${island.province} got ${got ?? "null"}`);
      }
      const daNang = provinceCodeAt(index, 108.202, 16.067);
      const nhaTrang = provinceCodeAt(index, 109.196, 12.238);
      const openWater = provinceCodeAt(index, 113, 10);
      if (daNang !== "48") misses.push(`${path} Đà Nẵng expected 48 got ${daNang ?? "null"}`);
      if (nhaTrang !== "56") misses.push(`${path} Nha Trang expected 56 got ${nhaTrang ?? "null"}`);
      if (openWater !== null) misses.push(`${path} open water expected null got ${openWater}`);
    }
    expect(misses).toEqual([]);
  });
});
