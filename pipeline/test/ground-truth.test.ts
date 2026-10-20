import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { daysBetween, fireRecalled, nonForestShare, recallRate } from "../src/groundtruth/evaluate.ts";

interface FireFile {
  version: string;
  fires: {
    id: string;
    fire_date: string;
    province_code: string;
    lat: number | null;
    lon: number | null;
    radius_km: number;
    sources: { url: string }[];
  }[];
}

const file = JSON.parse(readFileSync(fileURLToPath(new URL("../data/ground-truth/fires-v1.json", import.meta.url)), "utf8")) as FireFile;

describe("documented fire dataset", () => {
  it("is versioned and every row has a date, province, and http source", () => {
    expect(file.version).toBe("1");
    expect(file.fires).toHaveLength(26);
    const ids = new Set<string>();
    for (const fire of file.fires) {
      expect(ids.has(fire.id)).toBe(false);
      ids.add(fire.id);
      expect(fire.fire_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(fire.province_code).toMatch(/^\d{2}$/);
      expect(fire.radius_km).toBeGreaterThan(0);
      expect(fire.sources.length).toBeGreaterThan(0);
      for (const source of fire.sources) expect(source.url).toMatch(/^https:\/\//);
      if (fire.lat != null) {
        expect(fire.lon).not.toBeNull();
        expect(fire.lat).toBeGreaterThan(8);
        expect(fire.lat).toBeLessThan(24);
        expect(fire.lon!).toBeGreaterThan(102);
        expect(fire.lon!).toBeLessThan(110);
      }
    }
  });

  it("counts a fire when one detection falls inside the window", () => {
    const fire = { id: "x", fire_date: "2025-03-21", lat: 21.76, lon: 105.18, radius_km: 15 };
    expect(daysBetween("2025-03-21", "20250323")).toBe(2);
    expect(fireRecalled(fire, [{ id: "far", lat: 22.2, lon: 105.2, day: "20250321" }], 2)).toBeNull();
    expect(fireRecalled(fire, [{ id: "near", lat: 21.77, lon: 105.19, day: "20250322" }], 2)?.id).toBe("near");
    expect(fireRecalled(fire, [{ id: "late", lat: 21.77, lon: 105.19, day: "20250328" }], 2)).toBeNull();
    const rate = recallRate([fire, { ...fire, id: "y", lat: null, lon: null }], [{ id: "near", lat: 21.77, lon: 105.19, day: "20250321" }], 2);
    expect(rate).toEqual({ located: 1, hit: 1, rate: 1 });
    expect(nonForestShare(["forest", "non_forest", "uncertain"])).toEqual({
      forest: 1,
      non_forest: 1,
      uncertain: 1,
      share: 0.5,
    });
  });
});

describe("news backfill", () => {
  const sql = readFileSync(fileURLToPath(new URL("../sql/ground-truth-news/01_news_matches_0001.sql", import.meta.url)), "utf8");

  it("inserts only https matches the 0.75 gate would show, and skips a row that already exists", () => {
    const inserts = sql.split("INSERT INTO news_matches").slice(1);
    expect(inserts.length).toBeGreaterThan(0);
    for (const statement of inserts) {
      expect(statement).toContain("WHERE NOT EXISTS");
      expect(statement).toContain("https://");
      expect(statement).not.toMatch(/http:\/\//);
      const score = statement.match(/,\s(0\.\d+|1),/)?.[1];
      expect(score).toBeTruthy();
      expect(Number(score)).toBeGreaterThanOrEqual(0.75);
    }
  });
});
