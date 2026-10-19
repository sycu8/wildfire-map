import { describe, expect, it, vi } from "vitest";
import { CRON_FIRMS, CRON_FWI } from "../src/config.ts";
import { runFirmsIncremental } from "../src/jobs/firms.ts";
import { localDate, runFwiForecast } from "../src/jobs/fwi.ts";
import { ECMWF_IFS_ATTRIBUTION, noonGridFile } from "../src/weather/opendata.ts";
import { MemoryFireStore, MemoryObjectStore } from "../src/store/memory.ts";
import type { FireStore } from "../src/store/types.ts";
import { runScheduled } from "../src/worker.ts";
import worker from "../src/worker.ts";
import { readFixture } from "./helpers.ts";

describe("worker surface", () => {
  it("answers /health and ignores an unknown cron", async () => {
    const health = await worker.fetch(new Request("https://pipeline.test/health"));
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, service: "vn-wildfire" });
    const missing = await worker.fetch(new Request("https://pipeline.test/no-such-page"));
    expect(missing.status).toBe(404);
    const ignored = await runScheduled("1 2 3 4 5", {} as Env);
    expect(ignored).toEqual({ ignored: true, cron: "1 2 3 4 5" });
    const fwi = await runScheduled(CRON_FWI, {
      ASSETS: { get: async () => null, put: async () => {} },
      DB: {},
    } as unknown as Env);
    expect(fwi).toEqual({
      skipped: true,
      reason: "weather_grids_missing",
      cron: CRON_FWI,
      issued: expect.any(String),
      cells: 0,
      days: 0,
      skipped_gap: 0,
      spin_up_cells: 0,
    });
  });
});

describe("FIRMS incremental job", () => {
  it("does not call the network when FIRMS_MAP_KEY is missing", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const result = await runFirmsIncremental({
      store: new MemoryFireStore(),
      objects: new MemoryObjectStore(),
      fetch: fetchImpl,
      mapKey: undefined,
    });
    expect(result.skipped).toBe(true);
    expect(result.reason).toBe("missing_FIRMS_MAP_KEY");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("ingests the sample CSV, writes R2 objects, and looks up Sentinel-2", async () => {
    const csv = readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv");
    const stac = readFixture("fixtures/stac/search.json");
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      seen.push(url);
      if (url.includes("firms.modaps.eosdis.nasa.gov")) {
        return new Response(csv, { status: 200 });
      }
      if (url.includes("earth-search.aws.element84.com")) {
        return new Response(stac, { status: 200 });
      }
      throw new Error(`unexpected url ${url}`);
    };
    const store = new MemoryFireStore();
    const objects = new MemoryObjectStore();
    const logs: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      logs.push(String(line));
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = await runFirmsIncremental({
        store,
        objects,
        fetch: fetchImpl,
        mapKey: "test-map-key",
        now: new Date("2026-10-18T00:00:00.000Z"),
      });
      expect(result.inserted).toBe(3);
      expect(result.events).toBeGreaterThan(0);
      const stored = [...store.detections.values()];
      expect(stored).toHaveLength(3);
      expect(stored.every((row) => row.province === "48")).toBe(true);
      expect([...store.events.values()].every((event) => event.province === "48")).toBe(true);
      expect(result.imageryLookups).toBeGreaterThan(0);
      expect(objects.objects.has("fires/geojson/years/2024.geojson")).toBe(true);
      expect(objects.objects.has("fires/manifest.json")).toBe(true);
      expect([...objects.objects.keys()].some((key) => key.startsWith("imagery/stac/"))).toBe(true);
      expect(seen.every((url) => !url.includes("undefined"))).toBe(true);
      expect(logs.join("\n")).not.toContain("test-map-key");
      expect(result.cron).toBe(CRON_FIRMS);
    } finally {
      spy.mockRestore();
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("skips the filter recompute when nothing new is stored and still clusters if it throws", async () => {
    const csv = readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv");
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("firms.modaps.eosdis.nasa.gov")) return new Response(csv, { status: 200 });
      if (url.includes("earth-search.aws.element84.com")) return new Response("{}", { status: 200 });
      throw new Error(`unexpected url ${url}`);
    };
    const store = new MemoryFireStore();
    let calls = 0;
    const counting = store as MemoryFireStore & Pick<FireStore, "recomputeIngestedFilter">;
    counting.recomputeIngestedFilter = async () => {
      calls += 1;
      return 1;
    };
    const objects = new MemoryObjectStore();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const first = await runFirmsIncremental({
        store: counting,
        objects,
        fetch: fetchImpl,
        mapKey: "test-map-key",
        now: new Date("2026-10-18T00:00:00.000Z"),
      });
      expect(first.inserted).toBe(3);
      expect(calls).toBe(1);
      const second = await runFirmsIncremental({
        store: counting,
        objects,
        fetch: fetchImpl,
        mapKey: "test-map-key",
        now: new Date("2026-10-18T03:00:00.000Z"),
      });
      expect(second.inserted).toBe(0);
      expect(calls).toBe(1);
      expect(second.events).toBeGreaterThan(0);

      counting.recomputeIngestedFilter = async () => {
        throw new Error("filter down");
      };
      const fresh = new MemoryFireStore();
      const throwing = fresh as MemoryFireStore & Pick<FireStore, "recomputeIngestedFilter">;
      throwing.recomputeIngestedFilter = async () => {
        throw new Error("filter down");
      };
      const third = await runFirmsIncremental({
        store: throwing,
        objects: new MemoryObjectStore(),
        fetch: fetchImpl,
        mapKey: "test-map-key",
        now: new Date("2026-10-18T00:00:00.000Z"),
      });
      expect(third.inserted).toBe(3);
      expect(third.events).toBeGreaterThan(0);
      expect(errorSpy.mock.calls.some((call) => String(call[0]).includes("firms_filter_recompute_failed"))).toBe(true);
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});

describe("FWI forecast job", () => {
  it("steps seven local noons from startup codes and is safe to repeat", async () => {
    const issuedAt = new Date("2026-10-17T18:00:00.000Z");
    expect(localDate(issuedAt)).toBe("2026-10-18");
    const cell = { id: "c16.00_108.00", lat: 16, lon: 108 };
    const times: string[] = [];
    const start = Date.parse("2026-10-17T00:00:00Z");
    for (let i = 0; i < 8 * 24; i++) {
      const stamp = new Date(start + i * 3_600_000);
      const local = new Date(stamp.getTime() + 7 * 3_600_000).toISOString().slice(0, 16);
      times.push(local);
    }
    const zeros = times.map(() => 0);
    const body = {
      latitude: 16,
      longitude: 108,
      hourly: {
        time: times,
        temperature_2m: times.map(() => 32),
        relative_humidity_2m: times.map(() => 55),
        wind_speed_10m: times.map(() => 12),
        precipitation: zeros,
      },
    };
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      expect(url.startsWith("https://api.open-meteo.com/v1/forecast?")).toBe(true);
      return new Response(JSON.stringify(body), { status: 200 });
    };
    const store = new MemoryFireStore();
    const objects = new MemoryObjectStore();
    const skippedFetch = vi.fn<typeof fetch>();
    const skipped = await runFwiForecast({
      store: new MemoryFireStore(),
      objects: new MemoryObjectStore(),
      fetch: skippedFetch,
      now: issuedAt,
      cells: [cell],
    });
    expect(skipped.skipped).toBe(true);
    expect(skipped.reason).toBe("weather_grids_missing");
    expect(skippedFetch).not.toHaveBeenCalled();

    const result = await runFwiForecast({
      store,
      objects,
      fetch: fetchImpl,
      now: issuedAt,
      cells: [cell],
      enabled: true,
    });
    expect(result.cron).toBe(CRON_FWI);
    expect(result.days).toBe(7);
    expect(result.spin_up_cells).toBe(1);
    expect(result.skipped_gap).toBe(0);
    expect(objects.objects.has("fwi/grids/2026-10-18.json")).toBe(true);
    const grid = JSON.parse(objects.objects.get("fwi/grids/2026-10-18.json") ?? "{}") as { attribution?: string };
    expect(grid.attribution).toContain("Open-Meteo");
    expect(grid.attribution).toContain("CC BY 4.0");
    expect(objects.objects.has("fwi/forecast/2026-10-18/2026-10-24.json")).toBe(true);
    expect(objects.objects.has("weather/noon/2026-10-18.json")).toBe(true);
    expect(store.fwiState.has(cell.id)).toBe(false);
    expect(store.fwiDaily.get(`${cell.id}|2026-10-24|forecast`)?.class).toMatch(/low|moderate|high|very_high|extreme/);
    const firstDaily = [...store.fwiDaily.values()];

    const again = await runFwiForecast({
      store,
      objects,
      fetch: fetchImpl,
      now: issuedAt,
      cells: [cell],
      enabled: true,
    });
    expect(again.days).toBe(7);
    expect([...store.fwiDaily.values()]).toEqual(firstDaily);
    expect(store.fwiState.has(cell.id)).toBe(false);
  });

  it("steps stored ECMWF noon grids and does not call Open-Meteo", async () => {
    const issuedAt = new Date("2026-10-17T18:00:00.000Z");
    const cell = { cell_id: "c16.00_108.00", lat: 16, lon: 108, date: "2026-10-18", temp_c: 32, rh_pct: 55, wind_kmh: 12, precip_mm: 0 };
    const objects = new MemoryObjectStore();
    for (let i = 0; i < 7; i++) {
      const date = new Date(Date.parse("2026-10-18T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
      await objects.putJson(
        `weather/noon/${date}.json`,
        noonGridFile(date, "ecmwf_ifs", [{ ...cell, date }]),
      );
    }
    const fetchImpl = vi.fn<typeof fetch>();
    const store = new MemoryFireStore();
    const result = await runFwiForecast({
      store,
      objects,
      fetch: fetchImpl,
      now: issuedAt,
      cells: [{ id: cell.cell_id, lat: cell.lat, lon: cell.lon }],
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.skipped).toBe(false);
    expect(result.days).toBe(7);
    const grid = JSON.parse(objects.objects.get("fwi/grids/2026-10-18.json") ?? "{}") as {
      attribution?: string;
      source?: string;
    };
    expect(grid.attribution).toBe(ECMWF_IFS_ATTRIBUTION);
    expect(grid.source).toBe("ecmwf_ifs");
    expect(grid.attribution).not.toContain("Open-Meteo");
  });
});
