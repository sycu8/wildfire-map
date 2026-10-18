import { describe, expect, it, vi } from "vitest";
import { CRON_FIRMS, CRON_FWI } from "../src/config.ts";
import { runFirmsIncremental } from "../src/jobs/firms.ts";
import { localDate, runFwiForecast } from "../src/jobs/fwi.ts";
import { ECMWF_IFS_ATTRIBUTION, noonGridFile } from "../src/weather/opendata.ts";
import { MemoryFireStore, MemoryObjectStore } from "../src/store/memory.ts";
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
});

describe("FWI forecast job", () => {
  it("steps seven stored ECMWF noons and is safe to repeat", async () => {
    const issuedAt = new Date("2026-10-17T18:00:00.000Z");
    expect(localDate(issuedAt)).toBe("2026-10-18");
    const cell = { cell_id: "c16.00_108.00", lat: 16, lon: 108, date: "2026-10-18", temp_c: 32, rh_pct: 55, wind_kmh: 12, precip_mm: 0 };
    const place = { id: cell.cell_id, lat: cell.lat, lon: cell.lon };
    const skipped = await runFwiForecast({
      store: new MemoryFireStore(),
      objects: new MemoryObjectStore(),
      now: issuedAt,
      cells: [place],
    });
    expect(skipped.skipped).toBe(true);
    expect(skipped.reason).toBe("weather_grids_missing");

    const objects = new MemoryObjectStore();
    await objects.putJson("weather/noon/2026-10-18.json", {
      date: "2026-10-18",
      timezone: "Asia/Ho_Chi_Minh",
      source: "other",
      cells: [{ ...cell }],
    });
    const rejected = await runFwiForecast({
      store: new MemoryFireStore(),
      objects,
      now: issuedAt,
      cells: [place],
    });
    expect(rejected.skipped).toBe(true);

    for (let i = 0; i < 7; i++) {
      const date = new Date(Date.parse("2026-10-18T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
      await objects.putJson(`weather/noon/${date}.json`, noonGridFile(date, "ecmwf_ifs", [{ ...cell, date }]));
    }
    const store = new MemoryFireStore();
    const result = await runFwiForecast({ store, objects, now: issuedAt, cells: [place] });
    expect(result.cron).toBe(CRON_FWI);
    expect(result.days).toBe(7);
    expect(result.spin_up_cells).toBe(1);
    expect(result.skipped_gap).toBe(0);
    const grid = JSON.parse(objects.objects.get("fwi/grids/2026-10-18.json") ?? "{}") as { attribution?: string; source?: string };
    expect(grid.attribution).toBe(ECMWF_IFS_ATTRIBUTION);
    expect(grid.source).toBe("ecmwf_ifs");
    expect(objects.objects.has("fwi/forecast/2026-10-18/2026-10-24.json")).toBe(true);
    expect(store.fwiState.get(cell.cell_id)?.day).toBe("2026-10-24");

    const again = await runFwiForecast({ store, objects, now: issuedAt, cells: [place] });
    expect(again.days).toBe(0);
    expect(store.fwiState.get(cell.cell_id)?.day).toBe("2026-10-24");
  });
});
