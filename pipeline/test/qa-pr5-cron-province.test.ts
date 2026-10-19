import { describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { runFirmsIncremental } from "../src/jobs/firms.ts";
import { MemoryFireStore, MemoryObjectStore } from "../src/store/memory.ts";
import { EMPTY_FRESHNESS, type FireRead, type ProvinceCount } from "../src/store/read.ts";
import type { Detection } from "../src/types.ts";
import { readFixture } from "./helpers.ts";

class CronRead implements FireRead {
  constructor(private readonly rows: readonly Detection[]) {}

  async queryFires(): Promise<never[]> {
    return [];
  }

  async queryProvinceFires(): Promise<never[]> {
    return [];
  }

  async countFires(): Promise<number> {
    return this.rows.length;
  }

  async heat(): Promise<never[]> {
    return [];
  }

  async counts(start: string, end: string): Promise<ProvinceCount[]> {
    const groups = new Map<string, ProvinceCount>();
    for (const row of this.rows) {
      if (row.acq_datetime_utc < start || row.acq_datetime_utc >= end) continue;
      const key = row.province ?? "";
      const prev = groups.get(key);
      const frp = row.frp ?? 0;
      if (!prev) {
        groups.set(key, { province_code: row.province ?? null, count: 1, frp_sum: frp, frp_max: row.frp });
      } else {
        prev.count += 1;
        prev.frp_sum += frp;
        if (row.frp != null && (prev.frp_max == null || row.frp > prev.frp_max)) prev.frp_max = row.frp;
      }
    }
    return [...groups.values()];
  }

  async lastUpdated(): Promise<string | null> {
    return null;
  }

  async provincesSince(): Promise<string[]> {
    return ["48"];
  }

  async lastRuns(): Promise<never[]> {
    return [];
  }

  async freshness() {
    return EMPTY_FRESHNESS;
  }
}

/** Records the province written at insert. A later in-memory mutation must not count. */
class RecordingStore extends MemoryFireStore {
  readonly provincesAtInsert: (string | null)[] = [];

  override async upsertDetections(rows: readonly Detection[], ingestedAt: string): Promise<number> {
    this.provincesAtInsert.push(...rows.map((row) => row.province ?? null));
    return super.upsertDetections(rows, ingestedAt);
  }
}

describe("WM5-CRON-PROV-01 cron province", () => {
  it("assigns a province so cron detections are not unassigned in /api/stats", async () => {
    const csv = readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv");
    const stac = readFixture("fixtures/stac/search.json");
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("firms.modaps.eosdis.nasa.gov")) return new Response(csv, { status: 200 });
      if (url.includes("earth-search.aws.element84.com")) return new Response(stac, { status: 200 });
      throw new Error("unexpected host");
    };
    const store = new RecordingStore();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await runFirmsIncremental({
        store,
        objects: new MemoryObjectStore(),
        fetch: fetchImpl,
        mapKey: "test-map-key",
        now: new Date("2026-10-18T00:00:00.000Z"),
      });
      const detections = [...store.detections.values()];
      expect(detections).toHaveLength(3);
      expect(detections.every((row) => row.lat === 16 || Math.abs(row.lat - 16) < 0.3)).toBe(true);
      expect(detections.every((row) => row.lon === 108)).toBe(true);
      expect(detections.every((row) => row.province === "48")).toBe(true);
      expect(store.provincesAtInsert).toHaveLength(12);
      expect(store.provincesAtInsert.every((province) => province === "48")).toBe(true);
      expect([...store.events.values()].every((event) => event.province === "48")).toBe(true);

      const response = await handleRequest(new Request("https://firetrace.orangecloud.vn/api/stats?from=2024-03-01&to=2024-03-01"), {
        api: new CronRead(detections),
        now: new Date("2026-10-18T00:00:00.000Z"),
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        unassigned: number;
        provinces: { code: string; count: number }[];
      };
      expect(body.unassigned).toBe(0);
      expect(body.provinces.find((province) => province.code === "48")).toMatchObject({ count: 3 });
    } finally {
      log.mockRestore();
      warn.mockRestore();
      error.mockRestore();
    }
  });
});
