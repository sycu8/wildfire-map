import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { scoreGrid } from "../src/api/risk.ts";
import { RISK_MODEL } from "../src/risk/model.ts";
import { RISK_LAYER_TITLE, RISK_NOTE } from "../src/risk/score.ts";
import type { FireRead } from "../src/store/read.ts";
import type { ObjectStore } from "../src/store/types.ts";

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

class MemoryObjects implements ObjectStore {
  constructor(private readonly files: Record<string, unknown>) {}
  async putJson(key: string, value: unknown): Promise<void> {
    this.files[key] = value;
  }
  async getJson(key: string): Promise<unknown> {
    return this.files[key] ?? null;
  }
}

const now = new Date("2026-10-18T00:00:00.000Z");

function grid(day: string, source = "ecmwf_ifs") {
  return {
    schema: "vn-wildfire-fwi-grid-v1",
    day,
    source,
    spin_up: false,
    fields: ["cell_id", "lon", "lat", "temp_c", "rh_pct", "wind_kmh", "precip_mm", "ffmc", "dmc", "dc", "isi", "bui", "fwi", "class"],
    cells: [["c16.00_108.00", 108, 16, 33, 40, 12, 0, 90, 20, 80, 8, 30, 18.24, "very_high"]],
  };
}

describe("GET /api/risk", () => {
  it("keeps the experimental name and the 2025 holdout numbers", async () => {
    const response = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/risk"), {
      api: new EmptyRead(),
      now,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=600");
    const body = (await response.json()) as {
      title: { vi: string; en: string };
      experimental: boolean;
      status: string;
      reason: string;
      note: { vi: string; en: string };
      metrics: { holdout_year: string; auc: number; ahp_auc: number };
      levels: { label_vi: string }[];
      disclaimer: { en: string };
    };
    expect(body.title).toEqual(RISK_LAYER_TITLE);
    expect(body.experimental).toBe(true);
    expect(body.status).toBe("unavailable");
    expect(body.reason).toBe("weather_grids_missing");
    expect(body.note).toEqual(RISK_NOTE);
    expect(body.note.vi).toContain("không phải dự báo cháy rừng chính thức");
    expect(body.note.en).toContain("not the official forest-fire forecast");
    expect(body.levels.some((level) => /cấp/i.test(level.label_vi))).toBe(false);
    expect(body.metrics).toEqual(RISK_MODEL.metrics);
    expect(body.metrics.holdout_year).toBe("2025");
    expect(body.metrics.auc).toBeGreaterThan(0.5);
    expect(body.metrics.ahp_auc).toBeGreaterThan(0);
    expect(body.metrics.ahp_auc).toBeLessThan(1);
    expect(body.note.en).toContain(String(body.metrics.auc));
    expect(body.note.en).not.toContain(String(body.metrics.ahp_auc));
    expect(body.disclaimer.en.toLowerCase()).toContain("not an official warning");
  });

  it("scores a stored noon grid and ignores Open-Meteo", async () => {
    expect(scoreGrid(grid("2026-10-19", "open_meteo"))).toBeNull();
    const objects = new MemoryObjects({ "fwi/grids/2026-10-19.json": grid("2026-10-19") });
    const response = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/risk"), {
      api: new EmptyRead(),
      now,
      objects,
    });
    const body = (await response.json()) as {
      status: string;
      days: { day: string; available: boolean; cells: [number, number, number, number][] }[];
    };
    expect(body.status).toBe("ok");
    const tomorrow = body.days.find((day) => day.day === "2026-10-19");
    expect(tomorrow?.available).toBe(true);
    expect(tomorrow?.cells).toHaveLength(1);
    expect(tomorrow?.cells[0][0]).toBe(108);
    expect(tomorrow?.cells[0][1]).toBe(16);
    expect(tomorrow?.cells[0][2]).toBeGreaterThan(0);
    expect(tomorrow?.cells[0][2]).toBeLessThanOrEqual(1);
    expect(tomorrow?.cells[0][3]).toBeGreaterThanOrEqual(1);
    expect(tomorrow?.cells[0][3]).toBeLessThanOrEqual(5);
    const outside = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/risk?day=2026-11-01"), {
      api: new EmptyRead(),
      now,
      objects,
    });
    expect(outside.status).toBe(400);
  });
});
