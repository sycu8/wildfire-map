import { describe, expect, it } from "vitest";
import { parseFwiGrid } from "../src/api/fwi.ts";
import { handleRequest } from "../src/api/http.ts";
import type { FireRead } from "../src/store/read.ts";
import type { ObjectStore } from "../src/store/types.ts";

/**
 * WM12R2-SOURCE-TEST-GAP. The QA harness file was not in this checkout
 * (`harness/qa12r2-source.test.ts`, report
 * `/workspace/qa/runs/run-2026-10-19-wildfire-pr12-r2.md`), so this test
 * records the same rule: serve a grid only when `source` is a string that is
 * exactly an ECMWF or ERA5 id (`ecmwf_ifs`, `ecmwf_aifs`, `era5`).
 */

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
const day = "2026-10-18";
const allowed = ["ecmwf_ifs", "ecmwf_aifs", "era5"] as const;

function grid(source: unknown, includeSource = true) {
  const file: Record<string, unknown> = {
    schema: "vn-wildfire-fwi-grid-v1",
    day,
    issued: day,
    kind: source === "era5" ? "era5" : "forecast",
    resolution_deg: 0.25,
    timezone: "Asia/Ho_Chi_Minh",
    attribution: "ECMWF IFS forecast, CC BY 4.0.",
    spin_up: false,
    fields: ["lon", "lat", "fwi", "class"],
    cells: [[108, 16, 18.24, "very_high"]],
  };
  if (includeSource) file.source = source;
  return file;
}

async function getFwi(files: Record<string, unknown>) {
  return handleRequest(new Request("https://chayrung.orangecloud.vn/api/fwi"), {
    api: new EmptyRead(),
    now,
    objects: new MemoryObjects(files),
  });
}

describe("WM12R2-UNSOURCED-GRID", () => {
  it("serves a grid only when source is exactly ECMWF or ERA5", async () => {
    for (const source of allowed) {
      expect(parseFwiGrid(grid(source))?.source).toBe(source);
      const response = await getFwi({ [`fwi/grids/${day}.json`]: grid(source) });
      expect(response.status, source).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=600");
      const body = (await response.json()) as {
        status: string;
        days: { day: string; available: boolean; source: string; cells: unknown[][] }[];
      };
      expect(body.status).toBe("ok");
      expect(body.days.find((entry) => entry.day === day)).toMatchObject({
        available: true,
        source,
        cells: [[108, 16, 18.2, "very_high"]],
      });
    }
  });

  it("treats a missing or other source as no grid and returns 503", async () => {
    const rejected: { label: string; file: unknown }[] = [
      { label: "omitted", file: grid(undefined, false) },
      { label: "null", file: grid(null) },
      { label: "number", file: grid(1) },
      { label: "object", file: grid({ id: "ecmwf_ifs" }) },
      { label: "empty", file: grid("") },
      { label: "other", file: grid("other") },
      { label: "open_meteo", file: grid("open_meteo") },
      { label: "ECMWF", file: grid("ECMWF") },
      { label: "ERA5", file: grid("ERA5") },
    ];
    for (const { label, file } of rejected) {
      expect(parseFwiGrid(file), label).toBeNull();
      const response = await getFwi({ [`fwi/grids/${day}.json`]: file });
      expect(response.status, label).toBe(503);
      expect(response.headers.get("Cache-Control"), label).toBe("no-store");
      const body = (await response.json()) as {
        status: string;
        reason: string;
        days: { day: string; available: boolean; source: null; cells: unknown[] }[];
      };
      expect(body.status, label).toBe("unavailable");
      expect(body.reason, label).toBe("weather_grids_missing");
      expect(body.days.find((entry) => entry.day === day)).toMatchObject({
        available: false,
        source: null,
        cells: [],
      });
    }
  });

  it("skips an unsourced forecast file and serves a later ERA5 grid", async () => {
    const response = await getFwi({
      [`fwi/forecast/${day}/${day}.json`]: grid(undefined, false),
      [`fwi/grids/${day}.json`]: grid("era5"),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { days: { day: string; available: boolean; source: string }[] };
    expect(body.days.find((entry) => entry.day === day)).toMatchObject({ available: true, source: "era5" });
  });
});
