import { describe, expect, it } from "vitest";
import { buildFwiBody, parseFwiGrid } from "../src/api/fwi.ts";
import { handleRequest } from "../src/api/http.ts";
import { FWI_DISCLAIMER } from "../src/fwi/levels.ts";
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
    issued: "2026-10-18",
    kind: "forecast",
    resolution_deg: 0.25,
    timezone: "Asia/Ho_Chi_Minh",
    attribution: "ECMWF IFS forecast, CC BY 4.0.",
    source,
    spin_up: true,
    fields: ["cell_id", "lon", "lat", "temp_c", "rh_pct", "wind_kmh", "precip_mm", "ffmc", "dmc", "dc", "isi", "bui", "fwi", "class"],
    cells: [["c16.00_108.00", 108, 16, 33, 40, 12, 0, 90, 20, 80, 8, 30, 18.24, "very_high"]],
  };
}

describe("FWI grid parse", () => {
  it("drops a grid from an unknown source and keeps an ECMWF grid", () => {
    expect(parseFwiGrid(grid("2026-10-18", "other"))).toBeNull();
    const parsed = parseFwiGrid(grid("2026-10-18"));
    expect(parsed?.cells).toEqual([{ lon: 108, lat: 16, fwi: 18.2, level: "very_high" }]);
    expect(parsed?.spinUp).toBe(true);
  });
});

describe("GET /api/fwi", () => {
  it("says the grids are missing and still carries the warning", async () => {
    const response = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/fwi"), {
      api: new EmptyRead(),
      now,
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as {
      status: string;
      reason: string;
      title: { vi: string; en: string };
      levels: { label_vi: string; label_en: string }[];
      disclaimer: { vi: string; en: string };
      days: { day: string; available: boolean }[];
      calibration: { extreme_cut: number; extreme_cut_status: string };
    };
    expect(body.title).toEqual({ vi: "Chỉ số mô hình FWI", en: "FWI model index" });
    expect(body.levels[0]).toMatchObject({ label_vi: "Nhóm 1", label_en: "Band 1" });
    expect(body.levels.some((level) => /cấp/i.test(level.label_vi))).toBe(false);
    expect(body.status).toBe("unavailable");
    expect(body.reason).toBe("weather_grids_missing");
    expect(body.disclaimer).toEqual(FWI_DISCLAIMER);
    expect(body.disclaimer.en.toLowerCase()).toContain("not an official warning");
    expect(body.days).toHaveLength(7);
    expect(body.days[0]).toMatchObject({ day: "2026-10-18", available: false });
    expect(body.days[6].day).toBe("2026-10-24");
    expect(body.calibration.extreme_cut).toBe(27);
    expect(body.calibration.extreme_cut_status).toBe("calibrated");
  });

  it("returns one cell from the R2 grid and rejects a day outside the week", async () => {
    const objects = new MemoryObjects({ "fwi/grids/2026-10-19.json": grid("2026-10-19") });
    const response = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/fwi"), {
      api: new EmptyRead(),
      now,
      objects,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=600");
    const body = (await response.json()) as {
      status: string;
      cell_cols: string[];
      attribution: string;
      days: { day: string; available: boolean; spin_up: boolean; cells: unknown[][] }[];
    };
    expect(body.status).toBe("ok");
    expect(body.cell_cols).toEqual(["lon", "lat", "fwi", "class"]);
    expect(body.attribution).toContain("CC BY 4.0");
    const tomorrow = body.days.find((day) => day.day === "2026-10-19");
    expect(tomorrow).toMatchObject({ available: true, spin_up: true, cells: [[108, 16, 18.2, "very_high"]] });
    expect(body.days.filter((day) => day.available)).toHaveLength(1);

    const built = await buildFwiBody(new URL("https://chayrung.orangecloud.vn/api/fwi?day=2026-11-01"), { now, objects });
    expect(built.status).toBe(400);
  });
});
