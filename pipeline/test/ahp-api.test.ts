import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { AHP_CITATION, AHP_LAYER_TITLE, AHP_WEIGHTS } from "../src/risk/ahp.ts";
import { AHP_ROWS } from "../src/risk/ahp-grid.ts";
import type { FireRead } from "../src/store/read.ts";

class EmptyRead implements FireRead {
  async queryFires() {
    return [];
  }
  async queryProvinceFires() {
    return [];
  }
  async countFires() {
    return 0;
  }
  async heat() {
    return [];
  }
  async counts() {
    return [];
  }
  async lastUpdated() {
    return null;
  }
  async provincesSince() {
    return [];
  }
  async lastRuns() {
    return [];
  }
  async freshness() {
    return { latest_detection_utc: null, backfill: null, crons: [] };
  }
}

describe("GET /api/ahp", () => {
  it("stays hidden unless debug=1", async () => {
    const hidden = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/ahp"), {
      api: new EmptyRead(),
    });
    expect(hidden.status).toBe(404);
    expect(hidden.headers.get("Cache-Control")).toBe("no-store");
  });

  it("serves the experimental Thạch 2017 index for debug=1", async () => {
    const response = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/ahp?debug=1"), {
      api: new EmptyRead(),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=0");
    const body = (await response.json()) as {
      schema: string;
      title: { vi: string; en: string };
      experimental: boolean;
      status: string;
      note: { vi: string; en: string };
      citation: { doi: string; consistency_ratio: number; r2: number };
      weights: { forest: number };
      levels: { label_vi: string; label_en: string }[];
      cell_cols: string[];
      cells: number[][];
      disclaimer: { en: string };
    };
    expect(body.schema).toBe("vn-wildfire-ahp-v1");
    expect(body.title).toEqual(AHP_LAYER_TITLE);
    expect(body.experimental).toBe(true);
    expect(body.status).toBe("ok");
    expect(body.citation.doi).toBe(AHP_CITATION.doi);
    expect(body.citation.consistency_ratio).toBe(0.065);
    expect(body.citation.r2).toBe(0.711);
    expect(body.weights.forest).toBe(AHP_WEIGHTS.forest);
    expect(body.cell_cols).toEqual(["lon", "lat", "score", "band"]);
    expect(body.cells.length).toBe(AHP_ROWS.length);
    expect(body.cells.length).toBeGreaterThan(400);
    expect(body.levels).toHaveLength(5);
    expect(body.levels.some((level) => /cấp/i.test(level.label_vi))).toBe(false);
    expect(body.levels.some((level) => /nguy hiểm/i.test(level.label_vi))).toBe(false);
    expect(body.note.vi).toContain("0.065");
    expect(body.note.vi).toContain("0.711");
    expect(body.note.en).toContain("not the map in the paper");
    expect(body.note.en).toContain("not the official forest-fire forecast");
    expect(body.note.en).toContain("AUC 0.461");
    expect(body.note.en).toContain("worse than chance");
    expect(body.note.vi).toContain("AUC 0.825");
    expect(body.disclaimer.en.toLowerCase()).toContain("not an official warning");
    for (const cell of body.cells) {
      expect(cell[2]).toBeGreaterThanOrEqual(1);
      expect(cell[2]).toBeLessThanOrEqual(5);
      expect(cell[3]).toBeGreaterThanOrEqual(1);
      expect(cell[3]).toBeLessThanOrEqual(5);
    }
  });
});
